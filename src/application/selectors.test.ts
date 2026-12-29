import { describe, expect, it } from 'vitest';
import type {
  Accessory,
  CameraBody,
  CameraStudioDataset,
  DevSession,
  Exposure,
  FilmRoll,
  FilmStock,
  Lens,
  NegativeFormat,
  PhotoSession,
} from '../domain/types';
import {
  selectActiveDevSession,
  selectEligibleRollsForBody,
  selectFilteredGear,
  selectFilteredRolls,
  selectPendingDevRolls,
  selectSessionExposures,
  selectSortedSessions,
} from './selectors';

const TS = '2026-12-28T10:00:00.000Z';

function createEmptyDataset(): CameraStudioDataset {
  return {
    negativeFormats: [],
    lensMounts: [],
    accessoryTypes: [],
    filmManufacturers: [],
    filmStocks: [],
    devProcesses: [],
    devFormulas: [],
    suppliers: [],
    cameraBodies: [],
    lenses: [],
    accessories: [],
    kits: [],
    codeSequences: [],
    filmRolls: [],
    photoSessions: [],
    exposures: [],
    devSessions: [],
  };
}

function makeFormat(overrides: Partial<NegativeFormat> & Pick<NegativeFormat, 'id' | 'name' | 'category'>): NegativeFormat {
  return {
    codePrefix: overrides.category === 'Digital' ? null : '35',
    dimensions: '24x36mm',
    standardCapacity: overrides.category === 'Gran Formato' ? 1 : 36,
    status: 'Activo',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeStock(overrides: Partial<FilmStock> & Pick<FilmStock, 'id' | 'name'>): FilmStock {
  return {
    manufacturerId: 'mfr-1',
    nominalIso: 400,
    recommendedProcessId: 'proc-bn',
    availableCategories: ['35mm'],
    notes: '',
    status: 'Activo',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeBody(overrides: Partial<CameraBody> & Pick<CameraBody, 'id' | 'brand' | 'model' | 'technology'>): CameraBody {
  return {
    nickname: '',
    serialNumber: 'SN-001',
    cameraType: overrides.technology === 'Digital' ? 'Mirrorless' : 'SLR',
    compatibleFormatIds: ['fmt-35'],
    interchangeableLens: true,
    mountId: 'mnt-nikon-f',
    fixedLens: null,
    notes: '',
    status: 'Activo',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeLens(overrides: Partial<Lens> & Pick<Lens, 'id' | 'brand' | 'model'>): Lens {
  return {
    focalLengthMinMm: 50,
    focalLengthMaxMm: 50,
    maxAperture: 1.4,
    minAperture: 16,
    mountId: 'mnt-nikon-f',
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeAccessory(overrides: Partial<Accessory> & Pick<Accessory, 'id' | 'name'>): Accessory {
  return {
    accessoryTypeId: 'acct-1',
    compatibleBodyIds: [],
    notes: '',
    status: 'Activo',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeRoll(overrides: Partial<FilmRoll> & Pick<FilmRoll, 'id' | 'code'>): FilmRoll {
  return {
    filmStockId: 'stk-hp5',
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
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeSession(overrides: Partial<PhotoSession> & Pick<PhotoSession, 'id' | 'title' | 'status' | 'startedAt'>): PhotoSession {
  return {
    type: 'Analógica',
    kitId: 'kit-1',
    bodyId: 'body-1',
    filmRollId: null,
    frameFormatId: 'fmt-35',
    location: '',
    notes: '',
    finishedAt: overrides.status === 'En curso' ? null : overrides.startedAt,
    createdAt: overrides.startedAt,
    updatedAt: overrides.startedAt,
    ...overrides,
  };
}

function makeExposure(overrides: Partial<Exposure> & Pick<Exposure, 'id' | 'sessionId' | 'frameNumber'>): Exposure {
  return {
    takenAt: TS,
    lensId: 'lens-1',
    effectiveIso: 400,
    shutterSpeed: '1/250',
    aperture: 'f/8',
    exposureCompensation: '0',
    filter: '',
    notes: '',
    status: 'Activa',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

function makeDevSession(overrides: Partial<DevSession> & Pick<DevSession, 'id' | 'status'>): DevSession {
  return {
    mode: 'Temporizador',
    filmRollIds: [],
    processId: 'proc-bn',
    formulaId: 'form-1',
    dilution: '1+1',
    actualTempC: 20,
    pushPullStops: 0,
    chemistryPrepNotes: '',
    crossProcessConfirmed: false,
    steps: [],
    timerState: null,
    resultNotes: '',
    startedAt: TS,
    completedAt: overrides.status === 'Completada' ? TS : null,
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

describe('selectSortedSessions (AC-025.1)', () => {
  it('orders open first, then finished by startedAt desc, and hides archived by default', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      filmRolls: [makeRoll({ id: 'roll-1', code: '35-2026-001' })],
      photoSessions: [
        makeSession({
          id: 'fin-old',
          title: 'Finalizada vieja',
          status: 'Finalizada',
          startedAt: '2026-12-01T10:00:00.000Z',
        }),
        makeSession({
          id: 'arch-1',
          title: 'Archivada uno',
          status: 'Archivada',
          startedAt: '2026-12-25T10:00:00.000Z',
        }),
        makeSession({
          id: 'open-old',
          title: 'Abierta vieja',
          status: 'En curso',
          startedAt: '2026-12-10T10:00:00.000Z',
        }),
        makeSession({
          id: 'fin-new',
          title: 'Finalizada nueva',
          status: 'Finalizada',
          startedAt: '2026-12-20T10:00:00.000Z',
        }),
        makeSession({
          id: 'open-new',
          title: 'Abierta nueva',
          status: 'En curso',
          startedAt: '2026-12-22T10:00:00.000Z',
          filmRollId: 'roll-1',
        }),
        makeSession({
          id: 'fin-mid',
          title: 'Finalizada media',
          status: 'Finalizada',
          startedAt: '2026-12-15T10:00:00.000Z',
        }),
      ],
    };

    const defaultList = selectSortedSessions(dataset);
    expect(defaultList.map((s) => s.id)).toEqual([
      'open-new',
      'open-old',
      'fin-new',
      'fin-mid',
      'fin-old',
    ]);

    const withArchived = selectSortedSessions(dataset, { includeArchived: true });
    expect(withArchived.map((s) => s.id)).toEqual([
      'open-new',
      'open-old',
      'fin-new',
      'fin-mid',
      'fin-old',
      'arch-1',
    ]);

    const onlyArchived = selectSortedSessions(dataset, { status: 'Archivada' });
    expect(onlyArchived.map((s) => s.id)).toEqual(['arch-1']);

    const byRollCode = selectSortedSessions(dataset, { query: '001' });
    expect(byRollCode.map((s) => s.id)).toEqual(['open-new']);
  });

  it('filters by type, kitId, location and notes case-insensitively', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      photoSessions: [
        makeSession({
          id: 's-dig',
          title: 'Retrato estudio',
          type: 'Digital',
          kitId: 'kit-dig',
          location: 'Estudio Centro',
          notes: 'Luz continua',
          status: 'En curso',
          startedAt: '2026-12-20T10:00:00.000Z',
        }),
        makeSession({
          id: 's-ana',
          title: 'Calle nocturna',
          type: 'Analógica',
          kitId: 'kit-ana',
          location: 'Avenida Norte',
          notes: 'Trípode obligatorio',
          status: 'Finalizada',
          startedAt: '2026-12-18T10:00:00.000Z',
        }),
      ],
    };

    expect(selectSortedSessions(dataset, { type: 'Digital' }).map((s) => s.id)).toEqual(['s-dig']);
    expect(selectSortedSessions(dataset, { kitId: 'kit-ana' }).map((s) => s.id)).toEqual(['s-ana']);
    expect(selectSortedSessions(dataset, { query: 'estudio' }).map((s) => s.id)).toEqual(['s-dig']);
    expect(selectSortedSessions(dataset, { query: 'TRÍPODE' }).map((s) => s.id)).toEqual(['s-ana']);
  });
});

describe('selectSessionExposures (AC-031.1)', () => {
  it('returns exposures sorted by frameNumber ascending with accurate counts', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      exposures: [
        makeExposure({ id: 'e-3', sessionId: 's-1', frameNumber: 3, status: 'Activa' }),
        makeExposure({ id: 'e-other', sessionId: 's-2', frameNumber: 1, status: 'Activa' }),
        makeExposure({ id: 'e-1', sessionId: 's-1', frameNumber: 1, status: 'Activa' }),
        makeExposure({ id: 'e-2', sessionId: 's-1', frameNumber: 2, status: 'Anulada' }),
      ],
    };

    const summary = selectSessionExposures(dataset, 's-1');
    expect(summary.exposures.map((e) => e.frameNumber)).toEqual([1, 2, 3]);
    expect(summary.activeCount).toBe(2);
    expect(summary.annulledCount).toBe(1);
  });
});

describe('selectEligibleRollsForBody (REQ-022, REQ-026)', () => {
  it('returns [] for digital or missing body and filters strictly by format and stock status', () => {
    const fmt35 = makeFormat({ id: 'fmt-35', name: '35mm', category: '35mm', codePrefix: '35' });
    const fmt120 = makeFormat({
      id: 'fmt-120',
      name: '6x6',
      category: 'Formato Medio 120',
      codePrefix: '120',
    });
    const fmt4x5 = makeFormat({
      id: 'fmt-4x5',
      name: '4x5',
      category: 'Gran Formato',
      codePrefix: '4X5',
      standardCapacity: 1,
    });
    const fmt8x10 = makeFormat({
      id: 'fmt-8x10',
      name: '8x10',
      category: 'Gran Formato',
      codePrefix: '8X10',
      standardCapacity: 1,
    });
    const fmtDig = makeFormat({
      id: 'fmt-dig',
      name: 'Full Frame',
      category: 'Digital',
      codePrefix: null,
      standardCapacity: null,
    });

    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      negativeFormats: [fmt35, fmt120, fmt4x5, fmt8x10, fmtDig],
      cameraBodies: [
        makeBody({ id: 'b-dig', brand: 'Sony', model: 'A7IV', technology: 'Digital', compatibleFormatIds: ['fmt-dig'] }),
        makeBody({ id: 'b-35', brand: 'Nikon', model: 'FM2', technology: 'Analógica', compatibleFormatIds: ['fmt-35'] }),
        makeBody({ id: 'b-4x5', brand: 'Chamonix', model: '45F-2', technology: 'Analógica', compatibleFormatIds: ['fmt-4x5'] }),
      ],
      filmRolls: [
        makeRoll({ id: 'r-35-ok', code: '35-2026-001', formatId: 'fmt-35', formatCategory: '35mm', status: 'En Stock', sessionId: null }),
        makeRoll({ id: 'r-35-loaded', code: '35-2026-002', formatId: 'fmt-35', formatCategory: '35mm', status: 'Cargado', sessionId: 's-1' }),
        makeRoll({ id: 'r-35-bound', code: '35-2026-003', formatId: 'fmt-35', formatCategory: '35mm', status: 'En Stock', sessionId: 's-stale' }),
        makeRoll({ id: 'r-120-ok', code: '120-2026-001', formatId: 'fmt-120', formatCategory: 'Formato Medio 120', status: 'En Stock', sessionId: null }),
        makeRoll({ id: 'r-4x5-ok', code: '4X5-2026-001', formatId: 'fmt-4x5', formatCategory: 'Gran Formato', modality: 'Placa/Chasis', expectedExposures: 1, status: 'En Stock', sessionId: null }),
        makeRoll({ id: 'r-8x10-ok', code: '8X10-2026-001', formatId: 'fmt-8x10', formatCategory: 'Gran Formato', modality: 'Placa/Chasis', expectedExposures: 1, status: 'En Stock', sessionId: null }),
      ],
    };

    expect(selectEligibleRollsForBody(dataset, 'missing')).toEqual([]);
    expect(selectEligibleRollsForBody(dataset, 'b-dig')).toEqual([]);
    expect(selectEligibleRollsForBody(dataset, 'b-35').map((r) => r.id)).toEqual(['r-35-ok']);
    expect(selectEligibleRollsForBody(dataset, 'b-4x5').map((r) => r.id)).toEqual(['r-4x5-ok']);
  });
});

describe('selectPendingDevRolls (AC-034.1)', () => {
  it('excludes non-exposed rolls and rolls already in active or paused dev sessions', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      filmRolls: [
        makeRoll({ id: 'r-stock', code: '35-2026-001', status: 'En Stock' }),
        makeRoll({ id: 'r-loaded', code: '35-2026-002', status: 'Cargado', sessionId: 's-1' }),
        makeRoll({ id: 'r-pending', code: '35-2026-003', status: 'Expuesto (Por revelar)', sessionId: 's-2' }),
        makeRoll({ id: 'r-in-run', code: '35-2026-004', status: 'Expuesto (Por revelar)', sessionId: 's-3' }),
        makeRoll({ id: 'r-in-pause', code: '35-2026-005', status: 'Expuesto (Por revelar)', sessionId: 's-4' }),
        makeRoll({ id: 'r-in-done', code: '35-2026-006', status: 'Expuesto (Por revelar)', sessionId: 's-5' }),
        makeRoll({ id: 'r-dev', code: '35-2026-007', status: 'Revelado', sessionId: 's-6' }),
      ],
      devSessions: [
        makeDevSession({ id: 'd-run', status: 'En curso', filmRollIds: ['r-in-run'] }),
        makeDevSession({ id: 'd-pause', status: 'Pausada', filmRollIds: ['r-in-pause'] }),
        makeDevSession({ id: 'd-done', status: 'Completada', filmRollIds: ['r-in-done'] }),
      ],
    };

    expect(selectPendingDevRolls(dataset).map((r) => r.id)).toEqual([
      'r-pending',
      'r-in-done',
    ]);
  });
});

describe('selectActiveDevSession (REQ-039)', () => {
  it('prefers En curso over Pausada and returns null when all completed or empty', () => {
    const empty = createEmptyDataset();
    expect(selectActiveDevSession(empty)).toBeNull();

    const onlyCompleted: CameraStudioDataset = {
      ...empty,
      devSessions: [makeDevSession({ id: 'd-done', status: 'Completada' })],
    };
    expect(selectActiveDevSession(onlyCompleted)).toBeNull();

    const onlyPaused: CameraStudioDataset = {
      ...empty,
      devSessions: [makeDevSession({ id: 'd-pause', status: 'Pausada' })],
    };
    expect(selectActiveDevSession(onlyPaused)?.id).toBe('d-pause');

    const both: CameraStudioDataset = {
      ...empty,
      devSessions: [
        makeDevSession({ id: 'd-pause', status: 'Pausada' }),
        makeDevSession({ id: 'd-run', status: 'En curso' }),
      ],
    };
    expect(selectActiveDevSession(both)?.id).toBe('d-run');
  });
});

describe('selectFilteredRolls (AC-024.1)', () => {
  it('filters by status, stock, category, modality, and query including stock name', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      filmStocks: [
        makeStock({ id: 'stk-hp5', name: 'Ilford HP5 Plus' }),
        makeStock({ id: 'stk-portra', name: 'Kodak Portra 400' }),
      ],
      filmRolls: [
        makeRoll({
          id: 'r-1',
          code: '35-2026-001',
          filmStockId: 'stk-hp5',
          formatCategory: '35mm',
          modality: 'Rollo',
          holderLabel: '',
          notes: 'Prueba de verano',
          status: 'En Stock',
        }),
        makeRoll({
          id: 'r-2',
          code: '4X5-2026-001',
          filmStockId: 'stk-portra',
          formatCategory: 'Gran Formato',
          modality: 'Placa/Chasis',
          holderLabel: 'Chasis 2A',
          notes: 'Paisaje',
          status: 'Expuesto (Por revelar)',
        }),
      ],
    };

    expect(selectFilteredRolls(dataset, { status: 'En Stock' }).map((r) => r.id)).toEqual(['r-1']);
    expect(selectFilteredRolls(dataset, { filmStockId: 'stk-portra' }).map((r) => r.id)).toEqual(['r-2']);
    expect(selectFilteredRolls(dataset, { category: 'Gran Formato' }).map((r) => r.id)).toEqual(['r-2']);
    expect(selectFilteredRolls(dataset, { modality: 'Placa/Chasis' }).map((r) => r.id)).toEqual(['r-2']);
    expect(selectFilteredRolls(dataset, { query: 'ilford' }).map((r) => r.id)).toEqual(['r-1']);
    expect(selectFilteredRolls(dataset, { query: 'chasis 2a' }).map((r) => r.id)).toEqual(['r-2']);
    expect(selectFilteredRolls(dataset, { query: 'verano' }).map((r) => r.id)).toEqual(['r-1']);
  });
});

describe('selectFilteredGear (AC-013.1)', () => {
  it('filters bodies, lenses, and accessories by status, query, and entity attributes', () => {
    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      cameraBodies: [
        makeBody({ id: 'b-1', brand: 'Nikon', model: 'FM2', nickname: 'Negra', technology: 'Analógica', mountId: 'mnt-f', status: 'Activo' }),
        makeBody({ id: 'b-2', brand: 'Sony', model: 'A7IV', technology: 'Digital', mountId: 'mnt-e', status: 'Archivado' }),
      ],
      lenses: [
        makeLens({ id: 'l-1', brand: 'Nikon', model: '50mm f/1.4', mountId: 'mnt-f', status: 'Activo' }),
        makeLens({ id: 'l-2', brand: 'Sony', model: '35mm f/1.8', mountId: 'mnt-e', status: 'Activo' }),
      ],
      accessories: [
        makeAccessory({ id: 'a-1', name: 'Disparador cable', accessoryTypeId: 'type-cable', compatibleBodyIds: ['b-1'], status: 'Activo' }),
        makeAccessory({ id: 'a-2', name: 'Flash TTL', accessoryTypeId: 'type-flash', compatibleBodyIds: ['b-2'], status: 'Activo' }),
      ],
    };

    const active = selectFilteredGear(dataset, { status: 'Activo' });
    expect(active.bodies.map((b) => b.id)).toEqual(['b-1']);
    expect(active.lenses.map((l) => l.id)).toEqual(['l-1', 'l-2']);
    expect(active.accessories.map((a) => a.id)).toEqual(['a-1', 'a-2']);

    const nikonMount = selectFilteredGear(dataset, { mountId: 'mnt-f' });
    expect(nikonMount.bodies.map((b) => b.id)).toEqual(['b-1']);
    expect(nikonMount.lenses.map((l) => l.id)).toEqual(['l-1']);

    const analog = selectFilteredGear(dataset, { technology: 'Analógica' });
    expect(analog.bodies.map((b) => b.id)).toEqual(['b-1']);

    const forBody1 = selectFilteredGear(dataset, {
      accessoryTypeId: 'type-cable',
      compatibleBodyId: 'b-1',
    });
    expect(forBody1.accessories.map((a) => a.id)).toEqual(['a-1']);

    const searched = selectFilteredGear(dataset, { query: 'disparador' });
    expect(searched.accessories.map((a) => a.id)).toEqual(['a-1']);
  });
});

describe('NFR-002 scale benchmark', () => {
  it('evaluates core selectors within 150 ms on 1,000 sessions, 20,000 exposures, 500 rolls, and 200 gear items', () => {
    const filmStocks: FilmStock[] = [
      makeStock({ id: 'stk-0', name: 'Ilford HP5' }),
      makeStock({ id: 'stk-1', name: 'Kodak Tri-X' }),
    ];

    const filmRolls: FilmRoll[] = Array.from({ length: 500 }, (_, i) =>
      makeRoll({
        id: `roll-${i}`,
        code: `35-2026-${String(i + 1).padStart(3, '0')}`,
        filmStockId: i % 2 === 0 ? 'stk-0' : 'stk-1',
        status: i % 3 === 0 ? 'Expuesto (Por revelar)' : i % 3 === 1 ? 'En Stock' : 'Cargado',
        notes: `Nota de rollo ${i}`,
      }),
    );

    const photoSessions: PhotoSession[] = Array.from({ length: 1000 }, (_, i) =>
      makeSession({
        id: `session-${i}`,
        title: `Sesión ${i}`,
        status: i < 20 ? 'En curso' : i < 900 ? 'Finalizada' : 'Archivada',
        startedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        filmRollId: `roll-${i % 500}`,
        location: `Lugar ${i % 25}`,
      }),
    );

    const exposures: Exposure[] = Array.from({ length: 20000 }, (_, i) =>
      makeExposure({
        id: `exp-${i}`,
        sessionId: `session-${i % 1000}`,
        frameNumber: Math.floor(i / 1000) + 1,
        status: i % 10 === 0 ? 'Anulada' : 'Activa',
      }),
    );

    const cameraBodies: CameraBody[] = Array.from({ length: 60 }, (_, i) =>
      makeBody({
        id: `body-${i}`,
        brand: `Brand ${i % 5}`,
        model: `Model ${i}`,
        technology: i % 2 === 0 ? 'Analógica' : 'Digital',
        mountId: `mnt-${i % 4}`,
      }),
    );

    const lenses: Lens[] = Array.from({ length: 80 }, (_, i) =>
      makeLens({
        id: `lens-${i}`,
        brand: `LensBrand ${i % 5}`,
        model: `Lens ${i}`,
        mountId: `mnt-${i % 4}`,
      }),
    );

    const accessories: Accessory[] = Array.from({ length: 60 }, (_, i) =>
      makeAccessory({
        id: `acc-${i}`,
        name: `Accessory ${i}`,
        accessoryTypeId: `type-${i % 5}`,
        compatibleBodyIds: [`body-${i % 60}`],
      }),
    );

    const dataset: CameraStudioDataset = {
      ...createEmptyDataset(),
      filmStocks,
      filmRolls,
      photoSessions,
      exposures,
      cameraBodies,
      lenses,
      accessories,
      devSessions: [
        makeDevSession({
          id: 'dev-active',
          status: 'En curso',
          filmRollIds: ['roll-0', 'roll-3'],
        }),
      ],
    };

    const measure = (fn: () => unknown): number => {
      const start = performance.now();
      fn();
      return performance.now() - start;
    };

    const tSessions = measure(() => selectSortedSessions(dataset, { query: '35-2026-0' }));
    const tExposures = measure(() => selectSessionExposures(dataset, 'session-42'));
    const tRolls = measure(() => selectFilteredRolls(dataset, { query: 'ilford' }));
    const tGear = measure(() => selectFilteredGear(dataset, { mountId: 'mnt-2', query: 'model' }));
    const tPending = measure(() => selectPendingDevRolls(dataset));

    console.info(
      `[NFR-002] sessions=${tSessions.toFixed(2)}ms exposures=${tExposures.toFixed(2)}ms rolls=${tRolls.toFixed(2)}ms gear=${tGear.toFixed(2)}ms pending=${tPending.toFixed(2)}ms`,
    );

    expect(tSessions).toBeLessThanOrEqual(150);
    expect(tExposures).toBeLessThanOrEqual(150);
    expect(tRolls).toBeLessThanOrEqual(150);
    expect(tGear).toBeLessThanOrEqual(150);
    expect(tPending).toBeLessThanOrEqual(150);
  });
});
