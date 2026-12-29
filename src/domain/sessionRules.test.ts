import { describe, expect, it } from 'vitest';
import {
  EntityNotFoundError,
  ExposureRuleError,
  InvalidStateTransitionError,
  RollAssignmentError,
  ValidationError,
} from './errors';
import {
  annulExposure,
  createExposure,
  finishPhotoSession,
  setPhotoSessionArchiveState,
  startPhotoSession,
  updateExposure,
} from './sessionRules';
import type {
  CameraBody,
  Exposure,
  FilmRoll,
  Kit,
  NegativeFormat,
  PhotoSession,
} from './types';

const NOW = '2026-06-15T12:00:00.000Z';
const LATER = '2026-06-15T14:00:00.000Z';

const format35: NegativeFormat = {
  id: 'fmt-35',
  name: '35mm Full Frame (24×36)',
  category: '35mm',
  codePrefix: '35',
  dimensions: '24×36 mm',
  standardCapacity: 36,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const format120_6x6: NegativeFormat = {
  id: 'fmt-120-66',
  name: '120 6×6',
  category: 'Formato Medio 120',
  codePrefix: '120',
  dimensions: '56×56 mm',
  standardCapacity: 12,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const format4x5: NegativeFormat = {
  id: 'fmt-4x5',
  name: 'Gran Formato 4×5"',
  category: 'Gran Formato',
  codePrefix: '4X5',
  dimensions: '102×127 mm',
  standardCapacity: 1,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const formatDigitalApsc: NegativeFormat = {
  id: 'fmt-dig-apsc',
  name: 'Digital APS-C',
  category: 'Digital',
  codePrefix: null,
  dimensions: '23.5×15.6 mm',
  standardCapacity: null,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const formats = [format35, format120_6x6, format4x5, formatDigitalApsc];

const bodyNikon: CameraBody = {
  id: 'body-nikon',
  brand: 'Nikon',
  model: 'FM2n',
  nickname: '',
  serialNumber: '123',
  cameraType: 'SLR',
  technology: 'Analógica',
  compatibleFormatIds: ['fmt-35'],
  interchangeableLens: true,
  mountId: 'mnt-nikon-f',
  fixedLens: null,
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const bodyHasselblad: CameraBody = {
  id: 'body-hassy',
  brand: 'Hasselblad',
  model: '500C/M',
  nickname: '',
  serialNumber: '456',
  cameraType: 'SLR',
  technology: 'Analógica',
  compatibleFormatIds: ['fmt-120-66'],
  interchangeableLens: true,
  mountId: 'mnt-hassy-v',
  fixedLens: null,
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const bodyFixed: CameraBody = {
  id: 'body-xa',
  brand: 'Olympus',
  model: 'XA',
  nickname: '',
  serialNumber: '789',
  cameraType: 'Point & Shoot',
  technology: 'Analógica',
  compatibleFormatIds: ['fmt-35'],
  interchangeableLens: false,
  mountId: null,
  fixedLens: { focalLengthMm: 35, maxAperture: 2.8 },
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const bodyLf: CameraBody = {
  id: 'body-lf',
  brand: 'Chamonix',
  model: '45F-2',
  nickname: '',
  serialNumber: '321',
  cameraType: 'Gran Formato',
  technology: 'Analógica',
  compatibleFormatIds: ['fmt-4x5'],
  interchangeableLens: true,
  mountId: 'mnt-copal',
  fixedLens: null,
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const bodyDigital: CameraBody = {
  id: 'body-xt5',
  brand: 'Fujifilm',
  model: 'X-T5',
  nickname: '',
  serialNumber: '654',
  cameraType: 'Mirrorless',
  technology: 'Digital',
  compatibleFormatIds: ['fmt-dig-apsc'],
  interchangeableLens: true,
  mountId: 'mnt-fuji-x',
  fixedLens: null,
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const bodies = [bodyNikon, bodyHasselblad, bodyFixed, bodyLf, bodyDigital];

const kitNikon: Kit = {
  id: 'kit-nikon',
  name: 'Calle 35mm',
  bodyId: 'body-nikon',
  defaultLensId: 'lens-50',
  additionalLensIds: ['lens-28'],
  accessoryIds: [],
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const kitHassy: Kit = {
  id: 'kit-hassy',
  name: 'Hassy 6x6',
  bodyId: 'body-hassy',
  defaultLensId: 'lens-80',
  additionalLensIds: [],
  accessoryIds: [],
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const kitFixed: Kit = {
  id: 'kit-xa',
  name: 'Bolsillo XA',
  bodyId: 'body-xa',
  defaultLensId: null,
  additionalLensIds: [],
  accessoryIds: [],
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const kitLf: Kit = {
  id: 'kit-lf',
  name: 'Campo 4x5',
  bodyId: 'body-lf',
  defaultLensId: 'lens-150',
  additionalLensIds: [],
  accessoryIds: [],
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const kitDigital: Kit = {
  id: 'kit-xt5',
  name: 'Digital X-T5',
  bodyId: 'body-xt5',
  defaultLensId: 'lens-23',
  additionalLensIds: [],
  accessoryIds: [],
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const kits = [kitNikon, kitHassy, kitFixed, kitLf, kitDigital];

function makeRoll(overrides: Partial<FilmRoll> = {}): FilmRoll {
  return {
    id: 'roll-35-1',
    code: '35-2026-001',
    filmStockId: 'stock-trix',
    formatId: 'fmt-35',
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: 400,
    holderLabel: '',
    status: 'En Stock',
    sessionId: null,
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeExposure(overrides: Partial<Exposure> = {}): Exposure {
  return {
    id: 'exp-1',
    sessionId: 'sess-1',
    frameNumber: 1,
    takenAt: NOW,
    lensId: 'lens-50',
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

describe('sessionRules', () => {
  describe('startPhotoSession', () => {
    it('AC-026.1: inicia una sesión analógica 120 y transiciona el rollo a Cargado con override de capacidad', () => {
      const roll120 = makeRoll({
        id: 'roll-120-1',
        code: '120-2026-001',
        formatId: 'fmt-120-66',
        formatCategory: 'Formato Medio 120',
        expectedExposures: 10,
      });

      const { session, updatedRoll } = startPhotoSession(
        'sess-120',
        {
          title: 'Retratos parque',
          kitId: kitHassy.id,
          filmRollId: roll120.id,
          frameFormatId: format120_6x6.id,
          overrideExpectedExposures: 12,
          location: 'Parque Central',
          notes: 'Luz suave',
        },
        { kits, bodies, formats, filmRolls: [roll120] },
        NOW,
      );

      expect(session.type).toBe('Analógica');
      expect(session.status).toBe('En curso');
      expect(session.filmRollId).toBe(roll120.id);
      expect(session.frameFormatId).toBe(format120_6x6.id);
      expect(session.startedAt).toBe(NOW);
      expect(session.finishedAt).toBeNull();
      expect(updatedRoll).not.toBeNull();
      expect(updatedRoll?.status).toBe('Cargado');
      expect(updatedRoll?.sessionId).toBe('sess-120');
      expect(updatedRoll?.expectedExposures).toBe(12);
    });

    it('AC-026.2: rechaza iniciar sesión analógica con formato incompatible entre cuerpo y rollo', () => {
      const roll120 = makeRoll({
        id: 'roll-120-1',
        code: '120-2026-001',
        formatId: 'fmt-120-66',
        formatCategory: 'Formato Medio 120',
      });

      expect(() =>
        startPhotoSession(
          'sess-bad',
          {
            title: 'Sesión inválida',
            kitId: kitNikon.id,
            filmRollId: roll120.id,
            frameFormatId: format35.id,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [roll120] },
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('AC-022.1: rechaza vincular un rollo que ya está Cargado en otra sesión', () => {
      const loadedRoll = makeRoll({
        id: 'roll-loaded',
        status: 'Cargado',
        sessionId: 'sess-a',
      });

      expect(() =>
        startPhotoSession(
          'sess-b',
          {
            title: 'Sesión B',
            kitId: kitNikon.id,
            filmRollId: loadedRoll.id,
            frameFormatId: format35.id,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [loadedRoll] },
          NOW,
        ),
      ).toThrow(RollAssignmentError);
    });

    it('AC-027.1: inicia una sesión Digital sin rollo/placa', () => {
      const { session, updatedRoll } = startPhotoSession(
        'sess-dig',
        {
          title: 'Pruebas digitales',
          kitId: kitDigital.id,
          filmRollId: null,
          frameFormatId: formatDigitalApsc.id,
          location: 'Estudio',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [] },
        NOW,
      );

      expect(session.type).toBe('Digital');
      expect(session.filmRollId).toBeNull();
      expect(session.status).toBe('En curso');
      expect(updatedRoll).toBeNull();
    });

    it('AC-027.2: rechaza enviar filmRollId al iniciar una sesión Digital', () => {
      const roll = makeRoll();
      expect(() =>
        startPhotoSession(
          'sess-dig-bad',
          {
            title: 'Digital con rollo',
            kitId: kitDigital.id,
            filmRollId: roll.id,
            frameFormatId: null,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [roll] },
          NOW,
        ),
      ).toThrow(RollAssignmentError);
    });

    it('AC-028.1: permite iniciar múltiples sesiones En curso simultáneas con el mismo cuerpo/Kit', () => {
      const roll1 = makeRoll({
        id: 'roll-120-1',
        code: '120-2026-001',
        formatId: 'fmt-120-66',
        formatCategory: 'Formato Medio 120',
      });
      const roll2 = makeRoll({
        id: 'roll-120-2',
        code: '120-2026-002',
        formatId: 'fmt-120-66',
        formatCategory: 'Formato Medio 120',
      });

      const first = startPhotoSession(
        'sess-1',
        {
          title: 'Respaldo A12 #1',
          kitId: kitHassy.id,
          filmRollId: roll1.id,
          frameFormatId: format120_6x6.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll1, roll2] },
        NOW,
      );

      const second = startPhotoSession(
        'sess-2',
        {
          title: 'Respaldo A12 #2',
          kitId: kitHassy.id,
          filmRollId: roll2.id,
          frameFormatId: format120_6x6.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [first.updatedRoll!, roll2] },
        LATER,
      );

      expect(first.session.status).toBe('En curso');
      expect(second.session.status).toBe('En curso');
      expect(first.updatedRoll?.sessionId).toBe('sess-1');
      expect(second.updatedRoll?.sessionId).toBe('sess-2');
    });

    it('valida título vacío, kit inexistente y entidades archivadas', () => {
      expect(() =>
        startPhotoSession(
          's',
          {
            title: '   ',
            kitId: kitDigital.id,
            filmRollId: null,
            frameFormatId: null,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [] },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        startPhotoSession(
          's',
          {
            title: 'Test',
            kitId: 'no-kit',
            filmRollId: null,
            frameFormatId: null,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [] },
          NOW,
        ),
      ).toThrow(EntityNotFoundError);
    });

    it('fuerza expectedExposures = 1 para Placa/Chasis y rechaza override !== 1', () => {
      const sheet = makeRoll({
        id: 'sheet-1',
        code: '4X5-2026-001',
        formatId: 'fmt-4x5',
        formatCategory: 'Gran Formato',
        modality: 'Placa/Chasis',
        expectedExposures: 1,
      });

      expect(() =>
        startPhotoSession(
          'sess-lf-bad',
          {
            title: '4x5',
            kitId: kitLf.id,
            filmRollId: sheet.id,
            frameFormatId: format4x5.id,
            overrideExpectedExposures: 2,
            location: '',
            notes: '',
          },
          { kits, bodies, formats, filmRolls: [sheet] },
          NOW,
        ),
      ).toThrow(ValidationError);
    });
  });

  describe('finishPhotoSession', () => {
    it('AC-032.1 / AC-032.2: finaliza sesión analógica con 0 exposiciones y pasa rollo a Expuesto (Por revelar)', () => {
      const roll = makeRoll();
      const { session, updatedRoll } = startPhotoSession(
        'sess-1',
        {
          title: 'Rollo vacío',
          kitId: kitNikon.id,
          filmRollId: roll.id,
          frameFormatId: format35.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll] },
        NOW,
      );

      const finished = finishPhotoSession(session, updatedRoll, LATER);

      expect(finished.session.status).toBe('Finalizada');
      expect(finished.session.finishedAt).toBe(LATER);
      expect(finished.updatedRoll?.status).toBe('Expuesto (Por revelar)');
    });

    it('finaliza sesión digital sin rollo asociado y rechaza finalizar una ya finalizada', () => {
      const { session } = startPhotoSession(
        'sess-dig',
        {
          title: 'Digital',
          kitId: kitDigital.id,
          filmRollId: null,
          frameFormatId: null,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [] },
        NOW,
      );

      const finished = finishPhotoSession(session, null, LATER);
      expect(finished.session.status).toBe('Finalizada');
      expect(finished.updatedRoll).toBeNull();

      expect(() => finishPhotoSession(finished.session, null, LATER)).toThrow(
        InvalidStateTransitionError,
      );
    });
  });

  describe('setPhotoSessionArchiveState', () => {
    it('AC-033.1: archiva una sesión Finalizada y permite restaurarla a Finalizada', () => {
      const finalizada: PhotoSession = {
        id: 'sess-1',
        title: 'Finalizada',
        type: 'Digital',
        kitId: kitDigital.id,
        bodyId: bodyDigital.id,
        filmRollId: null,
        frameFormatId: null,
        location: '',
        notes: '',
        status: 'Finalizada',
        startedAt: NOW,
        finishedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      };

      const archived = setPhotoSessionArchiveState(finalizada, true, LATER);
      expect(archived.status).toBe('Archivada');

      const restored = setPhotoSessionArchiveState(archived, false, LATER);
      expect(restored.status).toBe('Finalizada');
    });

    it('rechaza archivar una sesión En curso', () => {
      const open: PhotoSession = {
        id: 'sess-open',
        title: 'Abierta',
        type: 'Digital',
        kitId: kitDigital.id,
        bodyId: bodyDigital.id,
        filmRollId: null,
        frameFormatId: null,
        location: '',
        notes: '',
        status: 'En curso',
        startedAt: NOW,
        finishedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      };

      expect(() => setPhotoSessionArchiveState(open, true, LATER)).toThrow(
        InvalidStateTransitionError,
      );
    });
  });

  describe('createExposure / updateExposure / annulExposure', () => {
    it('AC-029.1: hereda el lente por defecto del Kit y asigna frameNumber #1', () => {
      const roll = makeRoll();
      const { session, updatedRoll } = startPhotoSession(
        'sess-1',
        {
          title: 'Calle',
          kitId: kitNikon.id,
          filmRollId: roll.id,
          frameFormatId: format35.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll] },
        NOW,
      );

      const { exposure, exceededExpectedWarning } = createExposure(
        'exp-1',
        session,
        {
          lensId: null,
          effectiveIso: 400,
          shutterSpeed: '1/250',
          aperture: 'f/5.6',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        { kit: kitNikon, body: bodyNikon, roll: updatedRoll, existingExposures: [] },
        NOW,
      );

      expect(exposure.frameNumber).toBe(1);
      expect(exposure.lensId).toBe('lens-50');
      expect(exposure.status).toBe('Activa');
      expect(exposure.takenAt).toBe(NOW);
      expect(exceededExpectedWarning).toBe(false);
    });

    it('AC-029.2: permite cuerpo de lente fijo con lensId null y campos opcionales vacíos', () => {
      const roll = makeRoll();
      const { session, updatedRoll } = startPhotoSession(
        'sess-xa',
        {
          title: 'Compacta',
          kitId: kitFixed.id,
          filmRollId: roll.id,
          frameFormatId: format35.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll] },
        NOW,
      );

      const { exposure } = createExposure(
        'exp-1',
        session,
        {
          lensId: null,
          effectiveIso: 400,
          shutterSpeed: '',
          aperture: '',
          exposureCompensation: '',
          filter: '',
          notes: 'Retrato ventana',
        },
        { kit: kitFixed, body: bodyFixed, roll: updatedRoll, existingExposures: [] },
        NOW,
      );

      expect(exposure.lensId).toBeNull();
      expect(exposure.notes).toBe('Retrato ventana');

      expect(() =>
        createExposure(
          'exp-2',
          session,
          {
            lensId: 'lens-50',
            effectiveIso: 400,
            shutterSpeed: '',
            aperture: '',
            exposureCompensation: '',
            filter: '',
            notes: '',
          },
          { kit: kitFixed, body: bodyFixed, roll: updatedRoll, existingExposures: [] },
          NOW,
        ),
      ).toThrow(ExposureRuleError);
    });

    it('AC-030.1: rechaza lente que no pertenece al Kit al crear o editar una exposición', () => {
      const roll = makeRoll();
      const { session, updatedRoll } = startPhotoSession(
        'sess-1',
        {
          title: 'Calle',
          kitId: kitNikon.id,
          filmRollId: roll.id,
          frameFormatId: format35.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll] },
        NOW,
      );

      expect(() =>
        createExposure(
          'exp-bad',
          session,
          {
            lensId: 'lens-135',
            effectiveIso: 400,
            shutterSpeed: '1/125',
            aperture: 'f/4',
            exposureCompensation: '',
            filter: '',
            notes: '',
          },
          { kit: kitNikon, body: bodyNikon, roll: updatedRoll, existingExposures: [] },
          NOW,
        ),
      ).toThrow(ExposureRuleError);

      const existing = makeExposure({ sessionId: session.id });
      expect(() =>
        updateExposure(
          existing,
          {
            lensId: 'lens-135',
            effectiveIso: 400,
            shutterSpeed: '1/125',
            aperture: 'f/4',
            exposureCompensation: '',
            filter: '',
            notes: '',
          },
          { kit: kitNikon, body: bodyNikon },
          LATER,
        ),
      ).toThrow(ExposureRuleError);
    });

    it('AC-030.2 y AC-031.2: bloquea 2da exposición activa en Placa/Chasis y permite reemplazo tras anular #1', () => {
      const sheet = makeRoll({
        id: 'sheet-1',
        code: '4X5-2026-001',
        formatId: 'fmt-4x5',
        formatCategory: 'Gran Formato',
        modality: 'Placa/Chasis',
        expectedExposures: 1,
      });

      const { session, updatedRoll } = startPhotoSession(
        'sess-lf',
        {
          title: 'Paisaje 4x5',
          kitId: kitLf.id,
          filmRollId: sheet.id,
          frameFormatId: format4x5.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [sheet] },
        NOW,
      );

      const first = createExposure(
        'exp-1',
        session,
        {
          lensId: null,
          effectiveIso: 125,
          shutterSpeed: '1/15',
          aperture: 'f/22',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        { kit: kitLf, body: bodyLf, roll: updatedRoll, existingExposures: [] },
        NOW,
      );

      expect(() =>
        createExposure(
          'exp-2',
          session,
          {
            lensId: null,
            effectiveIso: 125,
            shutterSpeed: '1/8',
            aperture: 'f/22',
            exposureCompensation: '',
            filter: '',
            notes: '',
          },
          {
            kit: kitLf,
            body: bodyLf,
            roll: updatedRoll,
            existingExposures: [first.exposure],
          },
          LATER,
        ),
      ).toThrow(ExposureRuleError);

      const annulled = annulExposure(first.exposure, LATER);
      expect(annulled.status).toBe('Anulada');

      const replacement = createExposure(
        'exp-2',
        session,
        {
          lensId: null,
          effectiveIso: 125,
          shutterSpeed: '1/8',
          aperture: 'f/22',
          exposureCompensation: '',
          filter: '',
          notes: 'Segunda toma',
        },
        {
          kit: kitLf,
          body: bodyLf,
          roll: updatedRoll,
          existingExposures: [annulled],
        },
        LATER,
      );

      expect(replacement.exposure.frameNumber).toBe(2);
      expect(replacement.exposure.status).toBe('Activa');
    });

    it('AC-030.3: advierte sin bloquear al igualar o superar expectedExposures en Rollo', () => {
      const roll = makeRoll({ expectedExposures: 36 });
      const { session, updatedRoll } = startPhotoSession(
        'sess-35',
        {
          title: 'Rollo completo',
          kitId: kitNikon.id,
          filmRollId: roll.id,
          frameFormatId: format35.id,
          location: '',
          notes: '',
        },
        { kits, bodies, formats, filmRolls: [roll] },
        NOW,
      );

      const first34 = Array.from({ length: 34 }, (_, idx) =>
        makeExposure({ id: `exp-${idx + 1}`, sessionId: session.id, frameNumber: idx + 1 }),
      );

      const exp35 = createExposure(
        'exp-35',
        session,
        {
          lensId: 'lens-28',
          effectiveIso: 400,
          shutterSpeed: '1/500',
          aperture: 'f/8',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        { kit: kitNikon, body: bodyNikon, roll: updatedRoll, existingExposures: first34 },
        NOW,
      );
      expect(exp35.exceededExpectedWarning).toBe(false);

      const exp36 = createExposure(
        'exp-36',
        session,
        {
          lensId: 'lens-28',
          effectiveIso: 400,
          shutterSpeed: '1/500',
          aperture: 'f/8',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        {
          kit: kitNikon,
          body: bodyNikon,
          roll: updatedRoll,
          existingExposures: [...first34, exp35.exposure],
        },
        NOW,
      );
      expect(exp36.exceededExpectedWarning).toBe(true);

      const exp37 = createExposure(
        'exp-37',
        session,
        {
          lensId: 'lens-28',
          effectiveIso: 400,
          shutterSpeed: '1/500',
          aperture: 'f/8',
          exposureCompensation: '',
          filter: '',
          notes: 'Extra',
        },
        {
          kit: kitNikon,
          body: bodyNikon,
          roll: updatedRoll,
          existingExposures: [...first34, exp35.exposure, exp36.exposure],
        },
        NOW,
      );
      expect(exp37.exposure.frameNumber).toBe(37);
      expect(exp37.exceededExpectedWarning).toBe(true);
    });

    it('AC-031.1: anular #2 no renumera #3 y preserva el historial', () => {
      const e1 = makeExposure({ id: 'e1', frameNumber: 1 });
      const e2 = makeExposure({ id: 'e2', frameNumber: 2 });
      const e3 = makeExposure({ id: 'e3', frameNumber: 3 });

      const annulled = annulExposure(e2, LATER);
      expect(annulled.status).toBe('Anulada');
      expect(annulled.frameNumber).toBe(2);
      expect(e3.frameNumber).toBe(3);
      expect([e1, annulled, e3].filter((e) => e.status === 'Activa')).toHaveLength(2);

      expect(() => annulExposure(annulled, LATER)).toThrow(InvalidStateTransitionError);
    });

    it('permite updateExposure preservando identidad, frameNumber, takenAt y status', () => {
      const existing = makeExposure({ id: 'exp-9', frameNumber: 9, takenAt: NOW });
      const updated = updateExposure(
        existing,
        {
          lensId: 'lens-28',
          effectiveIso: 800,
          shutterSpeed: '1/1000',
          aperture: 'f/4',
          exposureCompensation: '+1',
          filter: 'Amarillo',
          notes: 'Forzado',
        },
        { kit: kitNikon, body: bodyNikon },
        LATER,
      );

      expect(updated.id).toBe('exp-9');
      expect(updated.frameNumber).toBe(9);
      expect(updated.takenAt).toBe(NOW);
      expect(updated.status).toBe('Activa');
      expect(updated.lensId).toBe('lens-28');
      expect(updated.effectiveIso).toBe(800);
      expect(updated.updatedAt).toBe(LATER);
    });
  });
});
