import { describe, expect, it } from 'vitest';
import {
  EntityNotFoundError,
  StructuralEditLockedError,
  ValidationError,
} from './errors';
import {
  createAccessory,
  createCameraBody,
  createLens,
  isBodyStructurallyLocked,
  isLensStructurallyLocked,
  updateAccessory,
  updateCameraBody,
  updateLens,
} from './gearRules';
import type {
  AccessoryType,
  CameraBody,
  Exposure,
  Kit,
  LensMount,
  NegativeFormat,
  PhotoSession,
} from './types';

const NOW = '2026-12-28T10:00:00.000Z';
const LATER = '2026-12-29T12:00:00.000Z';

const format35mm: NegativeFormat = {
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

const format120: NegativeFormat = {
  id: 'fmt-120',
  name: '120 6×6',
  category: 'Formato Medio 120',
  codePrefix: '120',
  dimensions: '56×56 mm',
  standardCapacity: 12,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const formatDigitalApsc: NegativeFormat = {
  id: 'fmt-apsc',
  name: 'Digital APS-C',
  category: 'Digital',
  codePrefix: null,
  dimensions: '23.5×15.6 mm',
  standardCapacity: null,
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const formatArchived: NegativeFormat = {
  id: 'fmt-arch',
  name: '35mm Half-Frame (18×24)',
  category: '35mm',
  codePrefix: '35',
  dimensions: '18×24 mm',
  standardCapacity: 72,
  status: 'Archivado',
  createdAt: NOW,
  updatedAt: NOW,
};

const mountNikonF: LensMount = {
  id: 'mnt-nikon-f',
  name: 'Nikon F',
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const mountCanonFD: LensMount = {
  id: 'mnt-canon-fd',
  name: 'Canon FD',
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const mountCanonEF: LensMount = {
  id: 'mnt-canon-ef',
  name: 'Canon EF',
  notes: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const mountArchived: LensMount = {
  id: 'mnt-m42',
  name: 'M42',
  notes: '',
  status: 'Archivado',
  createdAt: NOW,
  updatedAt: NOW,
};

const accTypeMagazine: AccessoryType = {
  id: 'acc-type-mag',
  name: 'Respaldos/Magazines',
  description: '',
  status: 'Activo',
  createdAt: NOW,
  updatedAt: NOW,
};

const accTypeArchived: AccessoryType = {
  id: 'acc-type-arch',
  name: 'Adaptador Antiguo',
  description: '',
  status: 'Archivado',
  createdAt: NOW,
  updatedAt: NOW,
};

const formats = [format35mm, format120, formatDigitalApsc, formatArchived];
const mounts = [mountNikonF, mountCanonFD, mountCanonEF, mountArchived];
const accessoryTypes = [accTypeMagazine, accTypeArchived];

function makeKit(overrides: Partial<Kit> = {}): Kit {
  return {
    id: 'kit-1',
    name: 'Kit Calle',
    bodyId: 'body-1',
    defaultLensId: 'lens-1',
    additionalLensIds: [],
    accessoryIds: [],
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PhotoSession> = {}): PhotoSession {
  return {
    id: 'sess-1',
    title: 'Sesión Centro',
    type: 'Analógica',
    kitId: 'kit-1',
    bodyId: 'body-1',
    filmRollId: 'roll-1',
    frameFormatId: 'fmt-35',
    location: '',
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
    sessionId: 'sess-1',
    frameNumber: 1,
    takenAt: NOW,
    lensId: 'lens-1',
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

describe('gearRules — Cuerpos / Cámaras', () => {
  it('AC-008.1: crea un cuerpo analógico con lentes intercambiables y deduce formatos duplicados', () => {
    const body = createCameraBody(
      'body-1',
      {
        brand: '  Nikon  ',
        model: ' FM2n ',
        nickname: ' Negra ',
        serialNumber: ' 123456 ',
        cameraType: 'SLR',
        technology: 'Analógica',
        compatibleFormatIds: ['fmt-35', 'fmt-35'],
        interchangeableLens: true,
        mountId: 'mnt-nikon-f',
        fixedLens: null,
        notes: ' Estado impecable ',
      },
      { formats, mounts },
      NOW,
    );

    expect(body).toEqual({
      id: 'body-1',
      brand: 'Nikon',
      model: 'FM2n',
      nickname: 'Negra',
      serialNumber: '123456',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['fmt-35'],
      interchangeableLens: true,
      mountId: 'mnt-nikon-f',
      fixedLens: null,
      notes: 'Estado impecable',
      status: 'Activo',
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('AC-008.2: rechaza incoherencia entre tecnología del cuerpo y categoría del formato', () => {
    expect(() =>
      createCameraBody(
        'body-bad-1',
        {
          brand: 'Nikon',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-apsc'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createCameraBody(
        'body-bad-2',
        {
          brand: 'Sony',
          model: 'A6700',
          nickname: '',
          serialNumber: '',
          cameraType: 'Mirrorless',
          technology: 'Digital',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-009.1: crea un cuerpo de lente fijo sin montura externa', () => {
    const body = createCameraBody(
      'body-xa',
      {
        brand: 'Olympus',
        model: 'XA',
        nickname: '',
        serialNumber: '',
        cameraType: 'Point & Shoot',
        technology: 'Analógica',
        compatibleFormatIds: ['fmt-35'],
        interchangeableLens: false,
        mountId: null,
        fixedLens: { focalLengthMm: 35, maxAperture: 2.8 },
        notes: '',
      },
      { formats, mounts },
      NOW,
    );

    expect(body.interchangeableLens).toBe(false);
    expect(body.mountId).toBeNull();
    expect(body.fixedLens).toEqual({ focalLengthMm: 35, maxAperture: 2.8 });
  });

  it('AC-009.2: valida condicionalmente mountId y fixedLens', () => {
    // Intercambiable sin montura
    expect(() =>
      createCameraBody(
        'body-no-mnt',
        {
          brand: 'Nikon',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: true,
          mountId: null,
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    // Intercambiable con fixedLens prohibido
    expect(() =>
      createCameraBody(
        'body-both',
        {
          brand: 'Nikon',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: { focalLengthMm: 50, maxAperture: 1.8 },
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    // Lente fijo con mountId prohibido
    expect(() =>
      createCameraBody(
        'body-fixed-mnt',
        {
          brand: 'Olympus',
          model: 'XA',
          nickname: '',
          serialNumber: '',
          cameraType: 'Point & Shoot',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: false,
          mountId: 'mnt-nikon-f',
          fixedLens: { focalLengthMm: 35, maxAperture: 2.8 },
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    // Lente fijo con focal inválida
    expect(() =>
      createCameraBody(
        'body-fixed-bad',
        {
          brand: 'Olympus',
          model: 'XA',
          nickname: '',
          serialNumber: '',
          cameraType: 'Point & Shoot',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: false,
          mountId: null,
          fixedLens: { focalLengthMm: 0, maxAperture: 2.8 },
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-013.1: rechaza formato o montura archivada en creación nueva, pero permite conservarla en actualización', () => {
    expect(() =>
      createCameraBody(
        'body-arch-fmt',
        {
          brand: 'Pentax',
          model: 'Spotmatic',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-arch'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createCameraBody(
        'body-arch-mnt',
        {
          brand: 'Pentax',
          model: 'Spotmatic',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: true,
          mountId: 'mnt-m42',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    const existingWithArchived: CameraBody = {
      id: 'body-old',
      brand: 'Pentax',
      model: 'Spotmatic',
      nickname: '',
      serialNumber: '',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['fmt-arch'],
      interchangeableLens: true,
      mountId: 'mnt-m42',
      fixedLens: null,
      notes: '',
      status: 'Activo',
      createdAt: NOW,
      updatedAt: NOW,
    };

    const updated = updateCameraBody(
      existingWithArchived,
      {
        brand: 'Pentax',
        model: 'Spotmatic F',
        nickname: 'Clásica',
        serialNumber: '',
        cameraType: 'SLR',
        technology: 'Analógica',
        compatibleFormatIds: ['fmt-arch', 'fmt-35'],
        interchangeableLens: true,
        mountId: 'mnt-m42',
        fixedLens: null,
        notes: 'Actualizada',
      },
      { formats, mounts, kits: [], sessions: [] },
      LATER,
    );

    expect(updated.compatibleFormatIds).toEqual(['fmt-arch', 'fmt-35']);
    expect(updated.mountId).toBe('mnt-m42');
    expect(updated.createdAt).toBe(NOW);
    expect(updated.updatedAt).toBe(LATER);
  });

  it('AC-010.1 y AC-010.2: bloquea cambios estructurales en cuerpo en uso pero permite editar campos descriptivos', () => {
    const body = createCameraBody(
      'body-1',
      {
        brand: 'Nikon',
        model: 'FM2n',
        nickname: 'Calle',
        serialNumber: '',
        cameraType: 'SLR',
        technology: 'Analógica',
        compatibleFormatIds: ['fmt-35'],
        interchangeableLens: true,
        mountId: 'mnt-nikon-f',
        fixedLens: null,
        notes: '',
      },
      { formats, mounts },
      NOW,
    );
    const kits = [makeKit({ bodyId: 'body-1' })];

    expect(isBodyStructurallyLocked('body-1', kits, [])).toBe(true);
    expect(isBodyStructurallyLocked('body-1', [], [makeSession({ bodyId: 'body-1' })])).toBe(
      true,
    );
    expect(isBodyStructurallyLocked('body-other', kits, [])).toBe(false);

    // Cambiar montura
    expect(() =>
      updateCameraBody(
        body,
        {
          ...body,
          mountId: 'mnt-canon-fd',
        },
        { formats, mounts, kits, sessions: [] },
        LATER,
      ),
    ).toThrow(StructuralEditLockedError);

    // Cambiar tecnología
    expect(() =>
      updateCameraBody(
        body,
        {
          ...body,
          technology: 'Digital',
          compatibleFormatIds: ['fmt-apsc'],
        },
        { formats, mounts, kits, sessions: [] },
        LATER,
      ),
    ).toThrow(StructuralEditLockedError);

    // Cambiar interchangeableLens
    expect(() =>
      updateCameraBody(
        body,
        {
          ...body,
          interchangeableLens: false,
          mountId: null,
          fixedLens: { focalLengthMm: 50, maxAperture: 1.4 },
        },
        { formats, mounts, kits, sessions: [] },
        LATER,
      ),
    ).toThrow(StructuralEditLockedError);

    // Edición descriptiva permitida
    const updated = updateCameraBody(
      body,
      {
        ...body,
        nickname: 'Titular',
        notes: 'Servicio 2026',
        serialNumber: 'N-999',
      },
      { formats, mounts, kits, sessions: [makeSession({ bodyId: 'body-1' })] },
      LATER,
    );

    expect(updated.nickname).toBe('Titular');
    expect(updated.notes).toBe('Servicio 2026');
    expect(updated.serialNumber).toBe('N-999');
    expect(updated.createdAt).toBe(NOW);
    expect(updated.updatedAt).toBe(LATER);
    // Inmutabilidad
    expect(body.nickname).toBe('Calle');
    expect(body.updatedAt).toBe(NOW);
  });

  it('valida marca/modelo vacíos, lista de formatos vacía y referencias inexistentes', () => {
    expect(() =>
      createCameraBody(
        'b-1',
        {
          brand: '   ',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-35'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createCameraBody(
        'b-2',
        {
          brand: 'Nikon',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: [],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createCameraBody(
        'b-3',
        {
          brand: 'Nikon',
          model: 'FM2n',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['fmt-missing'],
          interchangeableLens: true,
          mountId: 'mnt-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats, mounts },
        NOW,
      ),
    ).toThrow(EntityNotFoundError);
  });
});

describe('gearRules — Lentes', () => {
  it('AC-011.1: crea un lente zoom con montura activa', () => {
    const lens = createLens(
      'lens-1',
      {
        brand: ' Canon ',
        model: ' 24-70mm f/2.8 ',
        focalLengthMinMm: 24,
        focalLengthMaxMm: 70,
        maxAperture: 2.8,
        minAperture: 22,
        mountId: 'mnt-canon-ef',
        focusType: 'AF',
        filterDiameterMm: 82,
        notes: ' Zoom estándar ',
      },
      { mounts },
      NOW,
    );

    expect(lens).toEqual({
      id: 'lens-1',
      brand: 'Canon',
      model: '24-70mm f/2.8',
      focalLengthMinMm: 24,
      focalLengthMaxMm: 70,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: 'mnt-canon-ef',
      focusType: 'AF',
      filterDiameterMm: 82,
      notes: 'Zoom estándar',
      status: 'Activo',
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('AC-011.2: rechaza rangos focales, aperturas y diámetro de filtro inválidos', () => {
    const base = {
      brand: 'Canon',
      model: '24-70mm',
      focalLengthMinMm: 24,
      focalLengthMaxMm: 70,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: 'mnt-canon-ef',
      focusType: 'AF' as const,
      filterDiameterMm: 77,
      notes: '',
    };

    expect(() =>
      createLens('l-1', { ...base, focalLengthMinMm: 70, focalLengthMaxMm: 24 }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-2', { ...base, focalLengthMinMm: 0 }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-3', { ...base, maxAperture: 0 }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-4', { ...base, maxAperture: 2.8, minAperture: 1.4 }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-5', { ...base, filterDiameterMm: -10 }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-6', { ...base, mountId: 'mnt-m42' }, { mounts }, NOW),
    ).toThrow(ValidationError);

    expect(() =>
      createLens('l-7', { ...base, mountId: 'mnt-missing' }, { mounts }, NOW),
    ).toThrow(EntityNotFoundError);
  });

  it('AC-010.3: bloquea cambio de montura en lente en uso y permite conservar montura archivada', () => {
    const lens = createLens(
      'lens-1',
      {
        brand: 'Nikon',
        model: 'Nikkor 50mm f/1.4',
        focalLengthMinMm: 50,
        focalLengthMaxMm: 50,
        maxAperture: 1.4,
        minAperture: 16,
        mountId: 'mnt-nikon-f',
        focusType: 'MF',
        filterDiameterMm: 52,
        notes: '',
      },
      { mounts },
      NOW,
    );

    const kits = [makeKit({ defaultLensId: 'lens-1' })];
    expect(isLensStructurallyLocked('lens-1', kits, [])).toBe(true);
    expect(
      isLensStructurallyLocked(
        'lens-2',
        [makeKit({ additionalLensIds: ['lens-2'] })],
        [],
      ),
    ).toBe(true);
    expect(isLensStructurallyLocked('lens-3', [], [makeExposure({ lensId: 'lens-3' })])).toBe(
      true,
    );
    expect(isLensStructurallyLocked('lens-free', kits, [])).toBe(false);

    expect(() =>
      updateLens(
        lens,
        { ...lens, mountId: 'mnt-canon-fd' },
        { mounts, kits, exposures: [] },
        LATER,
      ),
    ).toThrow(StructuralEditLockedError);

    // Mantener montura archivada en actualización
    const archivedMountLens = { ...lens, mountId: 'mnt-m42' };
    const updated = updateLens(
      archivedMountLens,
      { ...archivedMountLens, notes: 'Conserva M42' },
      { mounts, kits: [], exposures: [] },
      LATER,
    );
    expect(updated.mountId).toBe('mnt-m42');
    expect(updated.notes).toBe('Conserva M42');
    expect(updated.createdAt).toBe(NOW);
    expect(updated.updatedAt).toBe(LATER);
  });
});

describe('gearRules — Accesorios', () => {
  const bodyHasselblad = createCameraBody(
    'body-hassel',
    {
      brand: 'Hasselblad',
      model: '500C/M',
      nickname: '',
      serialNumber: '',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['fmt-120'],
      interchangeableLens: true,
      mountId: 'mnt-nikon-f',
      fixedLens: null,
      notes: '',
    },
    { formats, mounts },
    NOW,
  );

  const bodyArchived: CameraBody = {
    ...bodyHasselblad,
    id: 'body-arch',
    status: 'Archivado',
  };

  it('AC-012.1: crea accesorio con compatibilidad explícita y permite lista vacía', () => {
    const mag = createAccessory(
      'acc-1',
      {
        name: ' Magazine A12 ',
        accessoryTypeId: 'acc-type-mag',
        compatibleBodyIds: ['body-hassel', 'body-hassel'],
        notes: ' Chasis 6×6 ',
      },
      { accessoryTypes, bodies: [bodyHasselblad, bodyArchived] },
      NOW,
    );

    expect(mag).toEqual({
      id: 'acc-1',
      name: 'Magazine A12',
      accessoryTypeId: 'acc-type-mag',
      compatibleBodyIds: ['body-hassel'],
      notes: 'Chasis 6×6',
      status: 'Activo',
      createdAt: NOW,
      updatedAt: NOW,
    });

    const universalNone = createAccessory(
      'acc-2',
      {
        name: 'Correa',
        accessoryTypeId: 'acc-type-mag',
        compatibleBodyIds: [],
        notes: '',
      },
      { accessoryTypes, bodies: [bodyHasselblad] },
      NOW,
    );
    expect(universalNone.compatibleBodyIds).toEqual([]);
  });

  it('rechaza tipo de accesorio o cuerpo archivado en alta y permite conservarlos en actualización', () => {
    expect(() =>
      createAccessory(
        'acc-bad-type',
        {
          name: 'Test',
          accessoryTypeId: 'acc-type-arch',
          compatibleBodyIds: [],
          notes: '',
        },
        { accessoryTypes, bodies: [bodyHasselblad] },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createAccessory(
        'acc-bad-body',
        {
          name: 'Test',
          accessoryTypeId: 'acc-type-mag',
          compatibleBodyIds: ['body-arch'],
          notes: '',
        },
        { accessoryTypes, bodies: [bodyHasselblad, bodyArchived] },
        NOW,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createAccessory(
        'acc-missing-body',
        {
          name: 'Test',
          accessoryTypeId: 'acc-type-mag',
          compatibleBodyIds: ['body-missing'],
          notes: '',
        },
        { accessoryTypes, bodies: [bodyHasselblad] },
        NOW,
      ),
    ).toThrow(EntityNotFoundError);

    const existing = {
      id: 'acc-old',
      name: 'Respaldo viejo',
      accessoryTypeId: 'acc-type-arch',
      compatibleBodyIds: ['body-arch'],
      notes: '',
      status: 'Activo' as const,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const updated = updateAccessory(
      existing,
      {
        name: 'Respaldo restaurado',
        accessoryTypeId: 'acc-type-arch',
        compatibleBodyIds: ['body-arch', 'body-hassel'],
        notes: 'Ok',
      },
      { accessoryTypes, bodies: [bodyHasselblad, bodyArchived] },
      LATER,
    );

    expect(updated.compatibleBodyIds).toEqual(['body-arch', 'body-hassel']);
    expect(updated.accessoryTypeId).toBe('acc-type-arch');
    expect(updated.createdAt).toBe(NOW);
    expect(updated.updatedAt).toBe(LATER);
  });
});
