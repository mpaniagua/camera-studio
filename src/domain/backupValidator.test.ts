import { describe, expect, it } from 'vitest';
import {
  createBackupFile,
  parseAndValidateBackupJson,
  serializeBackupFile,
} from './backupValidator';
import { createEmptyDataset } from './seedData';
import { BACKUP_SCHEMA_VERSION } from './types';
import type { CameraStudioDataset } from './types';

const NOW = '2026-12-28T20:10:22.000Z';

function buildValidRichDataset(): CameraStudioDataset {
  return {
    negativeFormats: [
      {
        id: 'fmt-35',
        name: '35mm Full Frame',
        category: '35mm',
        codePrefix: '35',
        dimensions: '24x36 mm',
        standardCapacity: 36,
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'fmt-4x5',
        name: 'Gran Formato 4x5',
        category: 'Gran Formato',
        codePrefix: '4X5',
        dimensions: '4x5 in',
        standardCapacity: 1,
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'fmt-dig-ff',
        name: 'Digital Full Frame',
        category: 'Digital',
        codePrefix: null,
        dimensions: '24x36 mm',
        standardCapacity: null,
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    lensMounts: [
      {
        id: 'mnt-nikon-f',
        name: 'Nikon F',
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'mnt-canon-fd',
        name: 'Canon FD',
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'mnt-copal',
        name: 'Copal',
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    accessoryTypes: [
      {
        id: 'atype-filter',
        name: 'Filtro',
        description: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    filmManufacturers: [
      {
        id: 'mfg-ilford',
        name: 'Ilford',
        countryOrNotes: 'UK',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    filmStocks: [
      {
        id: 'stk-hp5',
        name: 'HP5 Plus 400',
        manufacturerId: 'mfg-ilford',
        nominalIso: 400,
        recommendedProcessId: 'proc-bn',
        availableCategories: ['35mm', 'Gran Formato'],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    devProcesses: [
      {
        id: 'proc-bn',
        name: 'B&N',
        description: 'Blanco y negro',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    devFormulas: [
      {
        id: 'frm-d76',
        name: 'Kodak D-76',
        processId: 'proc-bn',
        preparationNotes: '',
        baseDilution: '1+1',
        targetTempC: 20,
        steps: [
          {
            id: 'fstep-1',
            order: 1,
            name: 'Revelado',
            durationSeconds: 600,
            agitationNotes: 'Inicial 30s',
            agitationConfig: {
              initialSeconds: 30,
              intervalSeconds: 60,
              durationSeconds: 10,
            },
          },
        ],
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    suppliers: [
      {
        id: 'sup-regis',
        name: 'Foto Regis',
        categories: ['Equipo', 'Película'],
        contactInfo: 'ventas@ejemplo.test',
        address: 'CDMX',
        website: 'fotoregis.example',
        notes: 'Entrega local',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'sup-lab',
        name: 'Lab Analógico Centro',
        categories: ['Laboratorio'],
        contactInfo: '',
        address: '',
        website: '',
        notes: '',
        status: 'Archivado',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    cameraBodies: [
      {
        id: 'body-fm2',
        brand: 'Nikon',
        model: 'FM2',
        nickname: 'Plata',
        serialNumber: '12345',
        cameraType: 'SLR',
        technology: 'Analógica',
        compatibleFormatIds: ['fmt-35'],
        interchangeableLens: true,
        mountId: 'mnt-nikon-f',
        fixedLens: null,
        notes: '',
        status: 'Archivado',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'body-chamonix',
        brand: 'Chamonix',
        model: '45F-2',
        nickname: '4x5',
        serialNumber: '9876',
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
      },
      {
        id: 'body-dig',
        brand: 'Ricoh',
        model: 'GR III',
        nickname: 'Bolsillo',
        serialNumber: 'GR-001',
        cameraType: 'Point & Shoot',
        technology: 'Digital',
        compatibleFormatIds: ['fmt-dig-ff'],
        interchangeableLens: false,
        mountId: null,
        fixedLens: { focalLengthMm: 28, maxAperture: 2.8 },
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    lenses: [
      {
        id: 'lens-50',
        brand: 'Nikon',
        model: '50mm f/1.4 AI-S',
        focalLengthMinMm: 50,
        focalLengthMaxMm: 50,
        maxAperture: 1.4,
        minAperture: 16,
        mountId: 'mnt-nikon-f',
        focusType: 'MF',
        filterDiameterMm: 52,
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'lens-fd-35',
        brand: 'Canon',
        model: '35mm f/2 FD',
        focalLengthMinMm: 35,
        focalLengthMaxMm: 35,
        maxAperture: 2,
        minAperture: 16,
        mountId: 'mnt-canon-fd',
        focusType: 'MF',
        filterDiameterMm: 52,
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'lens-150',
        brand: 'Rodenstock',
        model: '150mm f/5.6',
        focalLengthMinMm: 150,
        focalLengthMaxMm: 150,
        maxAperture: 5.6,
        minAperture: 64,
        mountId: 'mnt-copal',
        focusType: 'MF',
        filterDiameterMm: 49,
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    accessories: [
      {
        id: 'acc-yellow',
        name: 'Filtro Amarillo Y2',
        accessoryTypeId: 'atype-filter',
        compatibleBodyIds: ['body-fm2'],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    kits: [
      {
        id: 'kit-35',
        name: 'Calle 35mm',
        bodyId: 'body-fm2',
        defaultLensId: 'lens-50',
        additionalLensIds: [],
        accessoryIds: ['acc-yellow'],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'kit-4x5',
        name: 'Paisaje 4x5',
        bodyId: 'body-chamonix',
        defaultLensId: 'lens-150',
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'kit-dig',
        name: 'Diario Digital',
        bodyId: 'body-dig',
        defaultLensId: null,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    codeSequences: [
      { key: '35:2026', prefix: '35', year: 2026, lastNumber: 1 },
      { key: '4X5:2026', prefix: '4X5', year: 2026, lastNumber: 1 },
    ],
    filmRolls: [
      {
        id: 'roll-1',
        code: '35-2026-001',
        filmStockId: 'stk-hp5',
        formatId: 'fmt-35',
        formatCategory: '35mm',
        modality: 'Rollo',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        status: 'Revelado',
        sessionId: 'sess-1',
        devSessionId: 'dev-1',
        archiveReason: '',
        notes: '',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'roll-2',
        code: '4X5-2026-001',
        filmStockId: 'stk-hp5',
        formatId: 'fmt-4x5',
        formatCategory: 'Gran Formato',
        modality: 'Placa/Chasis',
        expectedExposures: 1,
        plannedEffectiveIso: 400,
        holderLabel: 'Chasis #1A',
        status: 'Cargado',
        sessionId: 'sess-2',
        devSessionId: null,
        archiveReason: '',
        notes: '',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    photoSessions: [
      {
        id: 'sess-1',
        title: 'Centro Histórico',
        type: 'Analógica',
        kitId: 'kit-35',
        bodyId: 'body-fm2',
        filmRollId: 'roll-1',
        frameFormatId: 'fmt-35',
        location: 'Centro',
        notes: '',
        status: 'Finalizada',
        startedAt: NOW,
        finishedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'sess-2',
        title: 'Estudio 4x5',
        type: 'Analógica',
        kitId: 'kit-4x5',
        bodyId: 'body-chamonix',
        filmRollId: 'roll-2',
        frameFormatId: 'fmt-4x5',
        location: 'Estudio',
        notes: '',
        status: 'En curso',
        startedAt: NOW,
        finishedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'sess-3',
        title: 'Prueba Digital',
        type: 'Digital',
        kitId: 'kit-dig',
        bodyId: 'body-dig',
        filmRollId: null,
        frameFormatId: 'fmt-dig-ff',
        location: 'Parque',
        notes: '',
        status: 'En curso',
        startedAt: NOW,
        finishedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    exposures: [
      {
        id: 'exp-1',
        sessionId: 'sess-1',
        frameNumber: 1,
        takenAt: NOW,
        lensId: 'lens-50',
        effectiveIso: 400,
        shutterSpeed: '1/250',
        aperture: 'f/8',
        exposureCompensation: '0',
        filter: 'Y2',
        notes: '',
        status: 'Activa',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'exp-2',
        sessionId: 'sess-1',
        frameNumber: 2,
        takenAt: NOW,
        lensId: 'lens-50',
        effectiveIso: 400,
        shutterSpeed: '1/125',
        aperture: 'f/5.6',
        exposureCompensation: '0',
        filter: '',
        notes: 'Accidental',
        status: 'Anulada',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'exp-3',
        sessionId: 'sess-2',
        frameNumber: 1,
        takenAt: NOW,
        lensId: 'lens-150',
        effectiveIso: 400,
        shutterSpeed: '1/60',
        aperture: 'f/16',
        exposureCompensation: '0',
        filter: '',
        notes: '',
        status: 'Activa',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'exp-4',
        sessionId: 'sess-3',
        frameNumber: 1,
        takenAt: NOW,
        lensId: null,
        effectiveIso: 800,
        shutterSpeed: '1/500',
        aperture: 'f/4',
        exposureCompensation: '0',
        filter: '',
        notes: '',
        status: 'Activa',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    devSessions: [
      {
        id: 'dev-1',
        mode: 'Manual',
        status: 'Completada',
        filmRollIds: ['roll-1'],
        processId: 'proc-bn',
        formulaId: 'frm-d76',
        dilution: '1+1',
        actualTempC: 20,
        pushPullStops: 0,
        chemistryPrepNotes: '',
        crossProcessConfirmed: false,
        steps: [
          {
            id: 'dstep-1',
            order: 1,
            name: 'Revelado',
            plannedDurationSeconds: 600,
            actualDurationMs: 600000,
            agitationNotes: '',
            agitationConfig: null,
            status: 'Completado',
          },
        ],
        timerState: null,
        resultNotes: 'OK',
        startedAt: NOW,
        completedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
  };
}

describe('backupValidator (INV-09, REQ-042–REQ-044)', () => {
  it('AC-042.1: round-trip create -> serialize -> parseAndValidate preserves 100% of records including archived bodies and annulled exposures', () => {
    const dataset = buildValidRichDataset();
    const backup = createBackupFile(dataset, NOW);
    const json = serializeBackupFile(backup);
    const result = parseAndValidateBackupJson(json);

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.backup).toEqual(backup);
    expect(result.summary).not.toBeNull();
    expect(result.summary?.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(result.summary?.exportedAt).toBe(NOW);
    expect(result.summary?.counts.cameraBodies).toBe(3);
    expect(result.summary?.counts.exposures).toBe(4);
    expect(result.summary?.totalRecords).toBe(
      Object.values(result.summary!.counts).reduce((acc, n) => acc + n, 0),
    );
    expect(
      result.backup?.data.cameraBodies.some((b) => b.status === 'Archivado'),
    ).toBe(true);
    expect(
      result.backup?.data.exposures.some((e) => e.status === 'Anulada'),
    ).toBe(true);
  });

  it('AC-043.1: empty dataset backup validates cleanly', () => {
    const empty: CameraStudioDataset = { ...createEmptyDataset(), suppliers: [] };
    const json = serializeBackupFile(createBackupFile(empty, NOW));
    const result = parseAndValidateBackupJson(json);

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.summary?.totalRecords).toBe(0);
    expect(result.backup?.data).toEqual(empty);
  });

  it('AC-044.1: rejects corrupt JSON without throwing', () => {
    const result = parseAndValidateBackupJson('{corrupt json');
    expect(result.valid).toBe(false);
    expect(result.backup).toBeNull();
    expect(result.summary).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('AC-044.1: rejects wrong appName, unsupported schemaVersion, invalid exportedAt and missing collection', () => {
    const base = createBackupFile(
      { ...createEmptyDataset(), suppliers: [] },
      NOW,
    );

    expect(
      parseAndValidateBackupJson(
        JSON.stringify({ ...base, appName: 'Otra App' }),
      ).valid,
    ).toBe(false);

    expect(
      parseAndValidateBackupJson(JSON.stringify({ ...base, schemaVersion: 99 }))
        .valid,
    ).toBe(false);

    expect(
      parseAndValidateBackupJson(
        JSON.stringify({ ...base, exportedAt: 'not-a-date' }),
      ).valid,
    ).toBe(false);

    const { filmRolls: _removed, ...missingData } = base.data;
    expect(
      parseAndValidateBackupJson(
        JSON.stringify({ ...base, data: missingData }),
      ).valid,
    ).toBe(false);

    expect(
      parseAndValidateBackupJson(
        JSON.stringify({ ...base, schemaVersion: 0 }),
      ).valid,
    ).toBe(false);

    expect(
      parseAndValidateBackupJson(
        JSON.stringify({ ...base, schemaVersion: '2' }),
      ).valid,
    ).toBe(false);
  });

  it('AC-045.4: v2 backup round-trip includes active and archived suppliers', () => {
    const dataset = buildValidRichDataset();
    const backup = createBackupFile(dataset, NOW);
    expect(backup.schemaVersion).toBe(2);

    const result = parseAndValidateBackupJson(serializeBackupFile(backup));
    expect(result.valid).toBe(true);
    expect(result.summary?.schemaVersion).toBe(2);
    expect(result.summary?.counts.suppliers).toBe(2);
    expect(result.backup?.data.suppliers).toHaveLength(2);
    expect(
      result.backup?.data.suppliers.some((s) => s.status === 'Activo'),
    ).toBe(true);
    expect(
      result.backup?.data.suppliers.some((s) => s.status === 'Archivado'),
    ).toBe(true);
  });

  it('AC-045.4: rejects malformed suppliers (invalid category, duplicate category, empty name, duplicate id)', () => {
    const dataset = buildValidRichDataset();
    const baseSupplier = dataset.suppliers[0]!;

    const invalidCat: CameraStudioDataset = {
      ...dataset,
      suppliers: [
        {
          ...baseSupplier,
          categories: ['CategoríaInexistente' as unknown as CameraStudioDataset['suppliers'][number]['categories'][number]],
        },
      ],
    };
    const invalidCatRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(invalidCat, NOW)),
    );
    expect(invalidCatRes.valid).toBe(false);
    expect(
      invalidCatRes.errors.some((e) => e.includes('categoría no válida')),
    ).toBe(true);

    const dupCat: CameraStudioDataset = {
      ...dataset,
      suppliers: [
        {
          ...baseSupplier,
          categories: ['Equipo', 'Equipo'],
        },
      ],
    };
    const dupCatRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupCat, NOW)),
    );
    expect(dupCatRes.valid).toBe(false);
    expect(
      dupCatRes.errors.some((e) => e.includes('categoría duplicada')),
    ).toBe(true);

    const emptyName: CameraStudioDataset = {
      ...dataset,
      suppliers: [{ ...baseSupplier, name: '   ' }],
    };
    const emptyNameRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(emptyName, NOW)),
    );
    expect(emptyNameRes.valid).toBe(false);
    expect(
      emptyNameRes.errors.some((e) => e.includes('nombre "name" válido')),
    ).toBe(true);

    const dupId: CameraStudioDataset = {
      ...dataset,
      suppliers: [baseSupplier, { ...baseSupplier, name: 'Otro Proveedor' }],
    };
    const dupIdRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupId, NOW)),
    );
    expect(dupIdRes.valid).toBe(false);
    expect(
      dupIdRes.errors.some((e) => e.includes('Identificador duplicado')),
    ).toBe(true);
  });

  it('AC-045.4: imports legacy v1 backup without suppliers key normalizing suppliers to []', () => {
    const dataset = buildValidRichDataset();
    const { suppliers: _omitSuppliers, ...legacyData } = dataset;
    const legacyBackup = {
      schemaVersion: 1,
      appName: 'Camera Studio',
      exportedAt: NOW,
      data: legacyData,
    };

    const result = parseAndValidateBackupJson(JSON.stringify(legacyBackup));
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.backup?.schemaVersion).toBe(1);
    expect(result.summary?.schemaVersion).toBe(1);
    expect(result.backup?.data.suppliers).toEqual([]);
    expect(result.summary?.counts.suppliers).toBe(0);
  });

  it('AC-045.4: rejects v2 backup missing suppliers key', () => {
    const dataset = buildValidRichDataset();
    const { suppliers: _omitSuppliers, ...dataWithoutSuppliers } = dataset;
    const badV2 = {
      schemaVersion: 2,
      appName: 'Camera Studio',
      exportedAt: NOW,
      data: dataWithoutSuppliers,
    };

    const result = parseAndValidateBackupJson(JSON.stringify(badV2));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('"suppliers"'))).toBe(true);
  });

  it('AC-045.4: validates suppliers when present in a v1 backup', () => {
    const dataset = buildValidRichDataset();
    const v1WithBadSupplier = {
      schemaVersion: 1,
      appName: 'Camera Studio',
      exportedAt: NOW,
      data: {
        ...dataset,
        suppliers: [{ ...dataset.suppliers[0]!, name: '' }],
      },
    };

    const result = parseAndValidateBackupJson(JSON.stringify(v1WithBadSupplier));
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.includes('nombre "name" válido')),
    ).toBe(true);
  });

  it('AC-044.1: rejects duplicate IDs, duplicate roll code, and duplicate (sessionId, frameNumber)', () => {
    const dataset = buildValidRichDataset();

    const dupIds: CameraStudioDataset = {
      ...dataset,
      lensMounts: [dataset.lensMounts[0]!, dataset.lensMounts[0]!],
    };
    const dupIdRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupIds, NOW)),
    );
    expect(dupIdRes.valid).toBe(false);
    expect(dupIdRes.errors.some((e) => e.includes('Identificador duplicado'))).toBe(
      true,
    );

    const dupCode: CameraStudioDataset = {
      ...dataset,
      filmRolls: [
        dataset.filmRolls[0]!,
        { ...dataset.filmRolls[1]!, code: '35-2026-001' },
      ],
    };
    const dupCodeRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupCode, NOW)),
    );
    expect(dupCodeRes.valid).toBe(false);
    expect(dupCodeRes.errors.some((e) => e.includes('duplicado'))).toBe(true);

    const dupFrame: CameraStudioDataset = {
      ...dataset,
      exposures: [
        ...dataset.exposures,
        { ...dataset.exposures[0]!, id: 'exp-dup', frameNumber: 1 },
      ],
    };
    const dupFrameRes = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupFrame, NOW)),
    );
    expect(dupFrameRes.valid).toBe(false);
    expect(dupFrameRes.errors.some((e) => e.includes('Exposición duplicada'))).toBe(
      true,
    );
  });

  it('AC-044.1: rejects broken FK (exposure.lensId)', () => {
    const dataset = buildValidRichDataset();
    const broken: CameraStudioDataset = {
      ...dataset,
      exposures: [
        { ...dataset.exposures[0]!, lensId: 'lens-inexistente' },
        ...dataset.exposures.slice(1),
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(broken, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('lens-inexistente'))).toBe(true);
  });

  it('AC-044.1: rejects INV-01 sequence lower than emitted code and invalid roll status', () => {
    const dataset = buildValidRichDataset();
    const badSeq: CameraStudioDataset = {
      ...dataset,
      codeSequences: [
        { key: '35:2026', prefix: '35', year: 2026, lastNumber: 0 },
        dataset.codeSequences[1]!,
      ],
      filmRolls: [
        {
          ...dataset.filmRolls[0]!,
          status: 'EstadoInvalido' as unknown as CameraStudioDataset['filmRolls'][number]['status'],
        },
        dataset.filmRolls[1]!,
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(badSeq, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-01'))).toBe(true);
    expect(result.errors.some((e) => e.includes('EstadoInvalido'))).toBe(true);
  });

  it('AC-044.1: rejects INV-02 duplicate filmRollId across two sessions', () => {
    const dataset = buildValidRichDataset();
    const dupRollSession: CameraStudioDataset = {
      ...dataset,
      photoSessions: [
        ...dataset.photoSessions,
        {
          ...dataset.photoSessions[0]!,
          id: 'sess-dup-roll',
          title: 'Duplicada',
        },
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(dupRollSession, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-02'))).toBe(true);
  });

  it('AC-044.1: rejects INV-03 two active exposures on Placa/Chasis', () => {
    const dataset = buildValidRichDataset();
    const twoActiveOnSheet: CameraStudioDataset = {
      ...dataset,
      exposures: [
        ...dataset.exposures,
        {
          ...dataset.exposures[2]!,
          id: 'exp-sheet-2',
          frameNumber: 2,
          status: 'Activa',
        },
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(twoActiveOnSheet, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-03'))).toBe(true);
  });

  it('AC-044.1: rejects INV-04 kit mount mismatch', () => {
    const dataset = buildValidRichDataset();
    const badKit: CameraStudioDataset = {
      ...dataset,
      kits: [
        { ...dataset.kits[0]!, defaultLensId: 'lens-fd-35' },
        dataset.kits[1]!,
        dataset.kits[2]!,
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(badKit, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-04'))).toBe(true);
  });

  it('AC-044.1: rejects INV-05 exposure lens not in kit', () => {
    const dataset = buildValidRichDataset();
    const wrongLens: CameraStudioDataset = {
      ...dataset,
      exposures: [
        { ...dataset.exposures[0]!, lensId: 'lens-150' },
        ...dataset.exposures.slice(1),
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(wrongLens, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-05'))).toBe(true);
  });

  it('AC-044.1: rejects INV-06 digital session with filmRollId !== null', () => {
    const dataset = buildValidRichDataset();
    const badDigital: CameraStudioDataset = {
      ...dataset,
      photoSessions: [
        dataset.photoSessions[0]!,
        dataset.photoSessions[1]!,
        { ...dataset.photoSessions[2]!, filmRollId: 'roll-1' },
      ],
    };
    const result = parseAndValidateBackupJson(
      serializeBackupFile(createBackupFile(badDigital, NOW)),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('INV-06'))).toBe(true);
  });
});
