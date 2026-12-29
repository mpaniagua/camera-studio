import { describe, expect, it } from 'vitest';
import {
  EntityNotFoundError,
  KitCompatibilityError,
  StructuralEditLockedError,
  ValidationError,
} from './errors';
import { createKit, getKitLensIds, updateKit, validateKitComposition } from './kitRules';
import type { Accessory, CameraBody, Exposure, Kit, Lens, PhotoSession } from './types';

const NOW = '2026-12-29T10:00:00.000Z';
const LATER = '2026-12-29T12:00:00.000Z';

function makeBody(overrides: Partial<CameraBody> = {}): CameraBody {
  return {
    id: 'body-fm2n',
    brand: 'Nikon',
    model: 'FM2n',
    nickname: 'FM2',
    serialNumber: 'SN001',
    cameraType: 'SLR',
    technology: 'Analógica',
    compatibleFormatIds: ['fmt-35'],
    interchangeableLens: true,
    mountId: 'mount-nikon-f',
    fixedLens: null,
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeLens(overrides: Partial<Lens> = {}): Lens {
  return {
    id: 'lens-50',
    brand: 'Nikkor',
    model: '50mm f/1.4',
    focalLengthMinMm: 50,
    focalLengthMaxMm: 50,
    maxAperture: 1.4,
    minAperture: 16,
    mountId: 'mount-nikon-f',
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeAccessory(overrides: Partial<Accessory> = {}): Accessory {
  return {
    id: 'acc-sb15',
    name: 'Flash SB-15',
    accessoryTypeId: 'type-flash',
    compatibleBodyIds: ['body-fm2n'],
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PhotoSession> = {}): PhotoSession {
  return {
    id: 'session-1',
    title: 'Centro histórico',
    type: 'Analógica',
    kitId: 'kit-1',
    bodyId: 'body-fm2n',
    filmRollId: 'roll-1',
    frameFormatId: 'fmt-35',
    location: 'Centro',
    notes: '',
    status: 'En curso',
    startedAt: NOW,
    finishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeExposure(overrides: Partial<Exposure> = {}): Exposure {
  return {
    id: 'exp-1',
    sessionId: 'session-1',
    frameNumber: 1,
    takenAt: NOW,
    lensId: 'lens-28',
    effectiveIso: 400,
    shutterSpeed: '1/250',
    aperture: 'f/5.6',
    exposureCompensation: '',
    filter: '',
    notes: '',
    status: 'Activa',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const nikonFm2n = makeBody();
const olympusXa = makeBody({
  id: 'body-xa',
  brand: 'Olympus',
  model: 'XA',
  nickname: '',
  cameraType: 'Point & Shoot',
  interchangeableLens: false,
  mountId: null,
  fixedLens: { focalLengthMm: 35, maxAperture: 2.8 },
});
const hasselblad = makeBody({
  id: 'body-500cm',
  brand: 'Hasselblad',
  model: '500C/M',
  nickname: '',
  cameraType: 'SLR',
  compatibleFormatIds: ['fmt-120-6x6'],
  mountId: 'mount-hasselblad-v',
});

const nikkor50 = makeLens();
const nikkor28 = makeLens({
  id: 'lens-28',
  model: '28mm f/2.8',
  focalLengthMinMm: 28,
  focalLengthMaxMm: 28,
  maxAperture: 2.8,
});
const nikkor105 = makeLens({
  id: 'lens-105',
  model: '105mm f/2.5',
  focalLengthMinMm: 105,
  focalLengthMaxMm: 105,
  maxAperture: 2.5,
});
const canonFd50 = makeLens({
  id: 'lens-fd50',
  brand: 'Canon',
  model: 'FD 50mm f/1.8',
  mountId: 'mount-canon-fd',
});

const flashSb15 = makeAccessory();
const magA12 = makeAccessory({
  id: 'acc-a12',
  name: 'Magazine A12',
  accessoryTypeId: 'type-back',
  compatibleBodyIds: ['body-500cm'],
});
const orphanAccessory = makeAccessory({
  id: 'acc-orphan',
  name: 'Empuñadura sin cuerpos',
  compatibleBodyIds: [],
});

const baseBodies = [nikonFm2n, olympusXa, hasselblad];
const baseLenses = [nikkor50, nikkor28, nikkor105, canonFd50];
const baseAccessories = [flashSb15, magA12, orphanAccessory];

describe('kitRules', () => {
  describe('getKitLensIds', () => {
    it('returns default lens followed by additional lenses without duplicates', () => {
      const kit: Kit = {
        id: 'kit-1',
        name: 'Calle 35mm',
        bodyId: nikonFm2n.id,
        defaultLensId: nikkor50.id,
        additionalLensIds: [nikkor28.id, nikkor50.id, nikkor28.id],
        accessoryIds: [],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      };
      expect(getKitLensIds(kit)).toEqual([nikkor50.id, nikkor28.id]);
    });

    it('returns only default lens when there are no additional lenses', () => {
      const kit: Kit = {
        id: 'kit-1',
        name: 'Ligero',
        bodyId: nikonFm2n.id,
        defaultLensId: nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      };
      expect(getKitLensIds(kit)).toEqual([nikkor50.id]);
    });

    it('returns empty list for a fixed-lens body kit', () => {
      const kit: Kit = {
        id: 'kit-xa',
        name: 'Bolsillo',
        bodyId: olympusXa.id,
        defaultLensId: null,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      };
      expect(getKitLensIds(kit)).toEqual([]);
    });
  });

  describe('createKit & validateKitComposition', () => {
    it('AC-014.1: creates an active kit with matching mount lenses and compatible accessory', () => {
      const kit = createKit(
        'kit-1',
        {
          name: '  Calle 35mm  ',
          bodyId: nikonFm2n.id,
          defaultLensId: nikkor50.id,
          additionalLensIds: [nikkor28.id, nikkor50.id, nikkor28.id],
          accessoryIds: [flashSb15.id, flashSb15.id],
          notes: '  Para reportaje  ',
        },
        { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
        NOW,
      );

      expect(kit).toEqual({
        id: 'kit-1',
        name: 'Calle 35mm',
        bodyId: nikonFm2n.id,
        defaultLensId: nikkor50.id,
        additionalLensIds: [nikkor28.id],
        accessoryIds: [flashSb15.id],
        notes: 'Para reportaje',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      });
    });

    it('AC-018.1: supports creating a valid kit on the fly with minimum required fields', () => {
      const kit = createKit(
        'kit-fly',
        {
          name: 'Kit al vuelo',
          bodyId: nikonFm2n.id,
          defaultLensId: nikkor50.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
        NOW,
      );

      expect(kit.status).toBe('Activo');
      expect(kit.id).toBe('kit-fly');
      expect(kit.defaultLensId).toBe(nikkor50.id);
    });

    it('rejects empty kit name with ValidationError', () => {
      expect(() =>
        validateKitComposition(
          {
            name: '   ',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          {
            bodies: baseBodies,
            lenses: baseLenses,
            accessories: baseAccessories,
            requireActiveEntities: true,
          },
        ),
      ).toThrow(ValidationError);
    });

    it('AC-015.1: rejects default or additional lens with incompatible mount', () => {
      expect(() =>
        createKit(
          'kit-bad-default',
          {
            name: 'Inválido default',
            bodyId: nikonFm2n.id,
            defaultLensId: canonFd50.id,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);

      expect(() =>
        createKit(
          'kit-bad-add',
          {
            name: 'Inválido adicional',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [canonFd50.id],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);
    });

    it('AC-015.2: rejects external lenses on a fixed-lens body and allows empty lens list', () => {
      expect(() =>
        createKit(
          'kit-xa-bad',
          {
            name: 'XA con lente',
            bodyId: olympusXa.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);

      expect(() =>
        createKit(
          'kit-xa-bad-add',
          {
            name: 'XA con adicional',
            bodyId: olympusXa.id,
            defaultLensId: null,
            additionalLensIds: [nikkor28.id],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);

      const validXa = createKit(
        'kit-xa',
        {
          name: 'XA bolsillo',
          bodyId: olympusXa.id,
          defaultLensId: null,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
        NOW,
      );
      expect(validXa.defaultLensId).toBeNull();
      expect(validXa.additionalLensIds).toEqual([]);
    });

    it('AC-015.3: rejects interchangeable-lens body kit without a default lens', () => {
      expect(() =>
        createKit(
          'kit-no-lens',
          {
            name: 'Sin lente',
            bodyId: nikonFm2n.id,
            defaultLensId: null,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);
    });

    it('AC-016.1: rejects incompatible accessory and accessory with empty compatibleBodyIds', () => {
      expect(() =>
        createKit(
          'kit-bad-acc',
          {
            name: 'Con Magazine A12',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [magA12.id],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);

      expect(() =>
        createKit(
          'kit-orphan-acc',
          {
            name: 'Con accesorio sin compatibilidad',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [orphanAccessory.id],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(KitCompatibilityError);
    });

    it('rejects missing entities with EntityNotFoundError', () => {
      expect(() =>
        createKit(
          'kit-missing-body',
          {
            name: 'Sin cuerpo',
            bodyId: 'missing',
            defaultLensId: null,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          { bodies: baseBodies, lenses: baseLenses, accessories: baseAccessories },
          NOW,
        ),
      ).toThrow(EntityNotFoundError);
    });

    it('rejects archived body, lens, or accessory when creating a new kit', () => {
      const archivedBody = makeBody({ id: 'body-arch', status: 'Archivado' });
      const archivedLens = makeLens({ id: 'lens-arch', status: 'Archivado' });
      const archivedAcc = makeAccessory({
        id: 'acc-arch',
        compatibleBodyIds: [nikonFm2n.id],
        status: 'Archivado',
      });

      expect(() =>
        createKit(
          'kit-arch-body',
          {
            name: 'Cuerpo archivado',
            bodyId: archivedBody.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          {
            bodies: [...baseBodies, archivedBody],
            lenses: baseLenses,
            accessories: baseAccessories,
          },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createKit(
          'kit-arch-lens',
          {
            name: 'Lente archivado',
            bodyId: nikonFm2n.id,
            defaultLensId: archivedLens.id,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          {
            bodies: baseBodies,
            lenses: [...baseLenses, archivedLens],
            accessories: baseAccessories,
          },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createKit(
          'kit-arch-acc',
          {
            name: 'Accesorio archivado',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [archivedAcc.id],
            notes: '',
          },
          {
            bodies: baseBodies,
            lenses: baseLenses,
            accessories: [...baseAccessories, archivedAcc],
          },
          NOW,
        ),
      ).toThrow(ValidationError);
    });
  });

  describe('updateKit', () => {
    const existingKit: Kit = {
      id: 'kit-1',
      name: 'Calle 35mm',
      bodyId: nikonFm2n.id,
      defaultLensId: nikkor50.id,
      additionalLensIds: [nikkor28.id],
      accessoryIds: [flashSb15.id],
      notes: 'Original',
      status: 'Activo',
      createdAt: NOW,
      updatedAt: NOW,
    };

    it('AC-017.1: blocks changing body when kit has any session', () => {
      const finishedSession = makeSession({ status: 'Finalizada', finishedAt: LATER });
      expect(() =>
        updateKit(
          existingKit,
          {
            name: 'Calle 35mm',
            bodyId: olympusXa.id,
            defaultLensId: null,
            additionalLensIds: [],
            accessoryIds: [],
            notes: '',
          },
          {
            bodies: baseBodies,
            lenses: baseLenses,
            accessories: baseAccessories,
            sessions: [finishedSession],
            exposures: [],
          },
          LATER,
        ),
      ).toThrow(StructuralEditLockedError);
    });

    it('AC-017.1: blocks removing a lens used in an active exposure of an open session', () => {
      const openSession = makeSession({ status: 'En curso' });
      const activeExposure = makeExposure({ lensId: nikkor28.id, status: 'Activa' });

      expect(() =>
        updateKit(
          existingKit,
          {
            name: 'Calle 35mm',
            bodyId: nikonFm2n.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [],
            accessoryIds: [flashSb15.id],
            notes: '',
          },
          {
            bodies: baseBodies,
            lenses: baseLenses,
            accessories: baseAccessories,
            sessions: [openSession],
            exposures: [activeExposure],
          },
          LATER,
        ),
      ).toThrow(StructuralEditLockedError);
    });

    it('allows removing a lens whose only exposure in an open session was Anulada', () => {
      const openSession = makeSession({ status: 'En curso' });
      const voidedExposure = makeExposure({ lensId: nikkor28.id, status: 'Anulada' });

      const updated = updateKit(
        existingKit,
        {
          name: 'Calle 35mm',
          bodyId: nikonFm2n.id,
          defaultLensId: nikkor50.id,
          additionalLensIds: [],
          accessoryIds: [flashSb15.id],
          notes: 'Sin 28mm',
        },
        {
          bodies: baseBodies,
          lenses: baseLenses,
          accessories: baseAccessories,
          sessions: [openSession],
          exposures: [voidedExposure],
        },
        LATER,
      );

      expect(updated.additionalLensIds).toEqual([]);
      expect(updated.updatedAt).toBe(LATER);
    });

    it('AC-017.2: allows adding a new compatible active lens when kit only has Finalizada sessions', () => {
      const finishedSession = makeSession({ status: 'Finalizada', finishedAt: LATER });

      const updated = updateKit(
        existingKit,
        {
          name: 'Calle 35mm',
          bodyId: nikonFm2n.id,
          defaultLensId: nikkor50.id,
          additionalLensIds: [nikkor28.id, nikkor105.id],
          accessoryIds: [flashSb15.id],
          notes: 'Con 105mm',
        },
        {
          bodies: baseBodies,
          lenses: baseLenses,
          accessories: baseAccessories,
          sessions: [finishedSession],
          exposures: [makeExposure({ lensId: nikkor28.id, status: 'Activa' })],
        },
        LATER,
      );

      expect(updated.additionalLensIds).toEqual([nikkor28.id, nikkor105.id]);
      expect(updated.createdAt).toBe(NOW);
      expect(updated.updatedAt).toBe(LATER);
    });

    it('retains already-assigned archived entities while rejecting newly added archived entities', () => {
      const archivedBody = makeBody({ id: nikonFm2n.id, status: 'Archivado' });
      const archivedLens = makeLens({ id: nikkor28.id, status: 'Archivado' });
      const archivedNewLens = makeLens({
        id: 'lens-new-arch',
        model: '85mm f/1.8',
        status: 'Archivado',
      });
      const archivedAcc = makeAccessory({ id: flashSb15.id, status: 'Archivado' });

      const retained = updateKit(
        existingKit,
        {
          name: 'Calle 35mm actualizado',
          bodyId: archivedBody.id,
          defaultLensId: nikkor50.id,
          additionalLensIds: [archivedLens.id],
          accessoryIds: [archivedAcc.id],
          notes: 'Mantiene archivados',
        },
        {
          bodies: [archivedBody, olympusXa],
          lenses: [nikkor50, archivedLens, archivedNewLens],
          accessories: [archivedAcc],
          sessions: [],
          exposures: [],
        },
        LATER,
      );

      expect(retained.name).toBe('Calle 35mm actualizado');
      expect(retained.additionalLensIds).toEqual([archivedLens.id]);
      expect(retained.accessoryIds).toEqual([archivedAcc.id]);

      expect(() =>
        updateKit(
          existingKit,
          {
            name: 'Calle 35mm',
            bodyId: archivedBody.id,
            defaultLensId: nikkor50.id,
            additionalLensIds: [archivedLens.id, archivedNewLens.id],
            accessoryIds: [archivedAcc.id],
            notes: '',
          },
          {
            bodies: [archivedBody, olympusXa],
            lenses: [nikkor50, archivedLens, archivedNewLens],
            accessories: [archivedAcc],
            sessions: [],
            exposures: [],
          },
          LATER,
        ),
      ).toThrow(ValidationError);
    });
  });
});
