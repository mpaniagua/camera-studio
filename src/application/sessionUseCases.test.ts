// src/application/sessionUseCases.test.ts

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EntityNotFoundError,
  ExposureRuleError,
  InvalidStateTransitionError,
  RollAssignmentError,
} from '../domain/errors';
import { createSeedDataset } from '../domain/seedData';
import type {
  CameraBody,
  CameraStudioDataset,
  Kit,
  Lens,
} from '../domain/types';
import { IndexedDbRepository } from '../infrastructure/db/indexedDbRepository';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  IdGeneratorPort,
  WakeLockPort,
} from '../infrastructure/ports';
import type { AppDependencies } from './appServices';
import {
  addExposureUseCase,
  annulExposureUseCase,
  archiveFilmRollUseCase,
  archivePhotoSessionUseCase,
  createFilmRollUseCase,
  finishPhotoSessionUseCase,
  startPhotoSessionUseCase,
  updateExposureUseCase,
} from './sessionUseCases';

const BASE_ISO = '2026-12-29T05:00:00.000Z';

let testDbCounter = 0;
const openRepos: IndexedDbRepository[] = [];

afterEach(() => {
  while (openRepos.length > 0) {
    openRepos.pop()?.close();
  }
});

function createTestDeps(options?: {
  initialIso?: string;
  year?: number;
}): {
  deps: AppDependencies;
  repository: IndexedDbRepository;
  setNowIso: (iso: string) => void;
  setYear: (year: number) => void;
} {
  testDbCounter += 1;
  let currentIso = options?.initialIso ?? BASE_ISO;
  let currentYear = options?.year ?? 2026;
  let idCounter = 0;

  const repository = new IndexedDbRepository({
    dbName: `camera-studio-session-uc-test-${testDbCounter}`,
    idbFactory: new IDBFactory(),
  });
  openRepos.push(repository);

  const clock: ClockPort = {
    nowMs: () => Date.parse(currentIso),
    nowIso: () => currentIso,
    currentLocalYear: () => currentYear,
  };

  const idGenerator: IdGeneratorPort = {
    generateId: () => {
      idCounter += 1;
      return `id-${idCounter}`;
    },
  };

  const audioAlert: AudioAlertPort = {
    playAgitationStart: vi.fn(),
    playAgitationEnd: vi.fn(),
    playStepComplete: vi.fn(),
    vibrate: vi.fn(),
    setMuted: vi.fn(),
    isMuted: vi.fn(() => false),
  };

  const fileTransfer: FileTransferPort = {
    downloadJson: vi.fn(),
    readTextFile: vi.fn(),
  };

  const wakeLock: WakeLockPort = {
    acquire: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
  };

  return {
    deps: {
      repository,
      clock,
      idGenerator,
      audioAlert,
      fileTransfer,
      wakeLock,
    },
    repository,
    setNowIso: (iso: string) => {
      currentIso = iso;
    },
    setYear: (year: number) => {
      currentYear = year;
    },
  };
}

async function seedBaseFixture(repository: IndexedDbRepository): Promise<CameraStudioDataset> {
  const seed = createSeedDataset(BASE_ISO);

  const analogBody: CameraBody = {
    id: 'body-nikon-fm2',
    brand: 'Nikon',
    model: 'FM2n',
    nickname: 'FM2 Negra',
    serialNumber: 'N-778899',
    cameraType: 'SLR',
    technology: 'Analógica',
    compatibleFormatIds: ['seed-format-35mm-ff'],
    interchangeableLens: true,
    mountId: 'seed-mount-nikon-f',
    fixedLens: null,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const largeFormatBody: CameraBody = {
    id: 'body-intrepid-4x5',
    brand: 'Intrepid',
    model: '4x5 Mk5',
    nickname: 'Campo 4x5',
    serialNumber: 'INT-45',
    cameraType: 'Gran Formato',
    technology: 'Analógica',
    compatibleFormatIds: ['seed-format-lf-4x5'],
    interchangeableLens: true,
    mountId: 'seed-mount-copal-lensboard',
    fixedLens: null,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const digitalBody: CameraBody = {
    id: 'body-sony-a7iv',
    brand: 'Sony',
    model: 'A7 IV',
    nickname: 'A7IV',
    serialNumber: 'SN-A74',
    cameraType: 'Mirrorless',
    technology: 'Digital',
    compatibleFormatIds: ['seed-format-digital-ff'],
    interchangeableLens: true,
    mountId: 'seed-mount-sony-e',
    fixedLens: null,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const nikon50: Lens = {
    id: 'lens-nikon-50',
    brand: 'Nikon',
    model: '50mm f/1.4 AI-S',
    focalLengthMinMm: 50,
    focalLengthMaxMm: 50,
    maxAperture: 1.4,
    minAperture: 16,
    mountId: 'seed-mount-nikon-f',
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const nikon35: Lens = {
    id: 'lens-nikon-35',
    brand: 'Nikon',
    model: '35mm f/2 AI-S',
    focalLengthMinMm: 35,
    focalLengthMaxMm: 35,
    maxAperture: 2,
    minAperture: 22,
    mountId: 'seed-mount-nikon-f',
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const nikon85: Lens = {
    id: 'lens-nikon-85',
    brand: 'Nikon',
    model: '85mm f/2 AI-S',
    focalLengthMinMm: 85,
    focalLengthMaxMm: 85,
    maxAperture: 2,
    minAperture: 22,
    mountId: 'seed-mount-nikon-f',
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const lf150: Lens = {
    id: 'lens-lf-150',
    brand: 'Schneider',
    model: 'Symmar-S 150mm f/5.6',
    focalLengthMinMm: 150,
    focalLengthMaxMm: 150,
    maxAperture: 5.6,
    minAperture: 64,
    mountId: 'seed-mount-copal-lensboard',
    focusType: 'MF',
    filterDiameterMm: 49,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const sony35: Lens = {
    id: 'lens-sony-35',
    brand: 'Sony',
    model: 'FE 35mm f/1.8',
    focalLengthMinMm: 35,
    focalLengthMaxMm: 35,
    maxAperture: 1.8,
    minAperture: 22,
    mountId: 'seed-mount-sony-e',
    focusType: 'AF',
    filterDiameterMm: 55,
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const analogKit: Kit = {
    id: 'kit-analog-35',
    name: 'Kit Calle 35mm',
    bodyId: analogBody.id,
    defaultLensId: nikon50.id,
    additionalLensIds: [nikon35.id],
    accessoryIds: [],
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const lfKit: Kit = {
    id: 'kit-lf-4x5',
    name: 'Kit Campo 4x5',
    bodyId: largeFormatBody.id,
    defaultLensId: lf150.id,
    additionalLensIds: [],
    accessoryIds: [],
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const digitalKit: Kit = {
    id: 'kit-digital-ff',
    name: 'Kit Digital Diario',
    bodyId: digitalBody.id,
    defaultLensId: sony35.id,
    additionalLensIds: [],
    accessoryIds: [],
    notes: '',
    status: 'Activo',
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
  };

  const dataset: CameraStudioDataset = {
    ...seed,
    cameraBodies: [analogBody, largeFormatBody, digitalBody],
    lenses: [nikon50, nikon35, nikon85, lf150, sony35],
    kits: [analogKit, lfKit, digitalKit],
  };

  await repository.ensureSeeded(seed, BASE_ISO);
  await repository.commitBatch({
    cameraBodies: dataset.cameraBodies,
    lenses: dataset.lenses,
    kits: dataset.kits,
  });

  return dataset;
}

describe('sessionUseCases', () => {
  it('crea rollos y placas con códigos secuenciales persistidos en IndexedDB (AC-019.1, AC-019.2, AC-020.1)', async () => {
    const { deps, repository } = createTestDeps({ year: 2026 });
    const initial = await seedBaseFixture(repository);

    const first = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: 'Rollo urbano',
    });

    const second = await createFilmRollUseCase(first.dataset, deps, {
      filmStockId: 'seed-stock-ilford-hp5-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 800,
      holderLabel: '',
      notes: 'Push +1',
    });

    const sheet = await createFilmRollUseCase(second.dataset, deps, {
      filmStockId: 'seed-stock-ilford-fp4-125',
      formatId: 'seed-format-lf-4x5',
      expectedExposures: 2, // Se fuerza a 1 en Gran Formato
      plannedEffectiveIso: 125,
      holderLabel: 'Chasis 1A',
      notes: 'Retrato estudio',
    });

    expect(first.roll.code).toBe('35-2026-001');
    expect(second.roll.code).toBe('35-2026-002');
    expect(sheet.roll.code).toBe('4X5-2026-001');
    expect(sheet.roll.modality).toBe('Placa/Chasis');
    expect(sheet.roll.expectedExposures).toBe(1);
    expect(initial.filmRolls).toHaveLength(0);

    const persisted = await repository.loadDataset();
    expect(persisted.filmRolls).toHaveLength(3);
    expect(persisted.codeSequences).toEqual(
      expect.arrayContaining([
        { key: '35:2026', prefix: '35', year: 2026, lastNumber: 2 },
        { key: '4X5:2026', prefix: '4X5', year: 2026, lastNumber: 1 },
      ]),
    );
  });

  it('archiva un rollo en stock de forma irreversible y rechaza archivar uno cargado (AC-023.1, AC-023.2)', async () => {
    const { deps, repository, setNowIso } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    const created = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });

    setNowIso('2026-12-29T06:00:00.000Z');
    const archived = await archiveFilmRollUseCase(
      created.dataset,
      deps,
      created.roll.id,
      'Rollo velado accidentalmente',
    );

    expect(archived.roll.status).toBe('Archivado');
    expect(archived.roll.archiveReason).toBe('Rollo velado accidentalmente');
    expect(archived.roll.code).toBe('35-2026-001');

    const persisted = await repository.loadDataset();
    expect(persisted.filmRolls[0]?.status).toBe('Archivado');

    await expect(
      archiveFilmRollUseCase(archived.dataset, deps, 'roll-inexistente', 'motivo'),
    ).rejects.toThrow(EntityNotFoundError);

    // No se puede archivar un rollo ya cargado en sesión activa
    const another = await createFilmRollUseCase(archived.dataset, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const started = await startPhotoSessionUseCase(another.dataset, deps, {
      title: 'Sesión activa',
      kitId: 'kit-analog-35',
      filmRollId: another.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Centro',
      notes: '',
    });

    await expect(
      archiveFilmRollUseCase(started.dataset, deps, another.roll.id, 'No debe pasar'),
    ).rejects.toThrow(InvalidStateTransitionError);
  });

  it('ejecuta transiciones atómicas de sesión analógica (En Stock → Cargado → Expuesto (Por revelar)) incluso con 0 exposiciones (AC-032.2, NFR-005)', async () => {
    const { deps, repository, setNowIso } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    const created = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-portra-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });

    setNowIso('2026-12-29T07:00:00.000Z');
    const started = await startPhotoSessionUseCase(created.dataset, deps, {
      title: 'Atardecer sin tomas',
      kitId: 'kit-analog-35',
      filmRollId: created.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Parque',
      notes: '',
    });

    expect(started.session.status).toBe('En curso');
    expect(started.updatedRoll?.status).toBe('Cargado');
    expect(started.updatedRoll?.sessionId).toBe(started.session.id);

    const afterStartDb = await repository.loadDataset();
    expect(afterStartDb.photoSessions).toHaveLength(1);
    expect(afterStartDb.filmRolls[0]?.status).toBe('Cargado');

    setNowIso('2026-12-29T08:00:00.000Z');
    const finished = await finishPhotoSessionUseCase(
      started.dataset,
      deps,
      started.session.id,
    );

    expect(finished.session.status).toBe('Finalizada');
    expect(finished.session.finishedAt).toBe('2026-12-29T08:00:00.000Z');
    expect(finished.updatedRoll?.status).toBe('Expuesto (Por revelar)');

    const afterFinishDb = await repository.loadDataset();
    expect(afterFinishDb.photoSessions[0]?.status).toBe('Finalizada');
    expect(afterFinishDb.filmRolls[0]?.status).toBe('Expuesto (Por revelar)');
  });

  it('gestiona el ciclo de vida digital sin rollo ni límite de fotogramas y rechaza vincular película (AC-027.1, AC-027.2)', async () => {
    const { deps, repository } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    const roll = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });

    await expect(
      startPhotoSessionUseCase(roll.dataset, deps, {
        title: 'Intento inválido',
        kitId: 'kit-digital-ff',
        filmRollId: roll.roll.id,
        frameFormatId: 'seed-format-digital-ff',
        location: 'Estudio',
        notes: '',
      }),
    ).rejects.toThrow(RollAssignmentError);

    // No hubo mutación en IndexedDB tras el error
    const dbAfterError = await repository.loadDataset();
    expect(dbAfterError.photoSessions).toHaveLength(0);
    expect(dbAfterError.filmRolls[0]?.status).toBe('En Stock');

    const started = await startPhotoSessionUseCase(roll.dataset, deps, {
      title: 'Cobertura digital',
      kitId: 'kit-digital-ff',
      filmRollId: null,
      frameFormatId: 'seed-format-digital-ff',
      location: 'Auditorio',
      notes: '',
    });

    expect(started.session.type).toBe('Digital');
    expect(started.session.filmRollId).toBeNull();
    expect(started.updatedRoll).toBeNull();

    const exp = await addExposureUseCase(started.dataset, deps, started.session.id, {
      lensId: null,
      effectiveIso: 1600,
      shutterSpeed: '1/250',
      aperture: 'f/2.8',
      exposureCompensation: '0',
      filter: '',
      notes: 'Prueba digital',
    });

    expect(exp.exposure.lensId).toBe('lens-sony-35');
    expect(exp.exceededExpectedWarning).toBe(false);

    const finished = await finishPhotoSessionUseCase(
      exp.dataset,
      deps,
      started.session.id,
    );
    expect(finished.session.status).toBe('Finalizada');
    expect(finished.updatedRoll).toBeNull();
  });

  it('permite múltiples sesiones analógicas En curso simultáneas con el mismo cuerpo (AC-028.1)', async () => {
    const { deps, repository } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    const roll1 = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: 'Respaldo A',
      notes: '',
    });
    const roll2 = await createFilmRollUseCase(roll1.dataset, deps, {
      filmStockId: 'seed-stock-kodak-portra-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: 'Respaldo B',
      notes: '',
    });

    const s1 = await startPhotoSessionUseCase(roll2.dataset, deps, {
      title: 'Respaldo B&N',
      kitId: 'kit-analog-35',
      filmRollId: roll1.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Ciudad',
      notes: '',
    });
    const s2 = await startPhotoSessionUseCase(s1.dataset, deps, {
      title: 'Respaldo Color',
      kitId: 'kit-analog-35',
      filmRollId: roll2.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Ciudad',
      notes: '',
    });

    expect(s2.dataset.photoSessions.filter((s) => s.status === 'En curso')).toHaveLength(2);
    const persisted = await repository.loadDataset();
    expect(persisted.photoSessions).toHaveLength(2);
    expect(persisted.filmRolls.every((r) => r.status === 'Cargado')).toBe(true);
  });

  it('agrega, edita y anula exposiciones validando lente del Kit, advertencia de rollo y tope de placa (AC-029.1, AC-030.1–AC-030.3, AC-031.1, AC-031.2)', async () => {
    const { deps, repository } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    // Rollo corto para probar advertencia no bloqueante al alcanzar expectedExposures
    const shortRoll = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 2,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const sessionRes = await startPhotoSessionUseCase(shortRoll.dataset, deps, {
      title: 'Prueba rollo corto',
      kitId: 'kit-analog-35',
      filmRollId: shortRoll.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Barrio',
      notes: '',
    });

    // Hereda lente por defecto (nikon-50)
    const exp1 = await addExposureUseCase(sessionRes.dataset, deps, sessionRes.session.id, {
      lensId: null,
      effectiveIso: 400,
      shutterSpeed: '1/500',
      aperture: 'f/5.6',
      exposureCompensation: '0',
      filter: '',
      notes: 'Toma 1',
    });
    expect(exp1.exposure.frameNumber).toBe(1);
    expect(exp1.exposure.lensId).toBe('lens-nikon-50');
    expect(exp1.exceededExpectedWarning).toBe(false);

    // Lente fuera del Kit rechazado sin mutar IndexedDB
    await expect(
      addExposureUseCase(exp1.dataset, deps, sessionRes.session.id, {
        lensId: 'lens-nikon-85',
        effectiveIso: 400,
        shutterSpeed: '1/250',
        aperture: 'f/4',
        exposureCompensation: '0',
        filter: '',
        notes: 'Lente no permitido',
      }),
    ).rejects.toThrow(ExposureRuleError);
    expect((await repository.loadDataset()).exposures).toHaveLength(1);

    // Toma 2 con lente adicional del Kit activa advertencia sin bloquear
    const exp2 = await addExposureUseCase(exp1.dataset, deps, sessionRes.session.id, {
      lensId: 'lens-nikon-35',
      effectiveIso: 400,
      shutterSpeed: '1/250',
      aperture: 'f/8',
      exposureCompensation: '+1',
      filter: 'Amarillo',
      notes: 'Toma 2',
    });
    expect(exp2.exposure.frameNumber).toBe(2);
    expect(exp2.exposure.lensId).toBe('lens-nikon-35');
    expect(exp2.exceededExpectedWarning).toBe(true);

    // Editar exposición
    const edited = await updateExposureUseCase(exp2.dataset, deps, exp2.exposure.id, {
      lensId: 'lens-nikon-50',
      effectiveIso: 400,
      shutterSpeed: '1/125',
      aperture: 'f/11',
      exposureCompensation: '0',
      filter: 'Naranja',
      notes: 'Toma 2 editada',
    });
    expect(edited.exposure.frameNumber).toBe(2);
    expect(edited.exposure.lensId).toBe('lens-nikon-50');
    expect(edited.exposure.aperture).toBe('f/11');

    // Anular exposición 1 sin renumerar toma 2
    const annulled = await annulExposureUseCase(edited.dataset, deps, exp1.exposure.id);
    expect(annulled.exposure.status).toBe('Anulada');
    expect(annulled.dataset.exposures.find((e) => e.id === exp2.exposure.id)?.frameNumber).toBe(2);

    // Toma 3 sigue numerando secuencialmente
    const exp3 = await addExposureUseCase(annulled.dataset, deps, sessionRes.session.id, {
      lensId: null,
      effectiveIso: 400,
      shutterSpeed: '1/60',
      aperture: 'f/2',
      exposureCompensation: '0',
      filter: '',
      notes: 'Toma 3 extra',
    });
    expect(exp3.exposure.frameNumber).toBe(3);
    expect(exp3.exceededExpectedWarning).toBe(true);

    // Tope de 1 exposición activa en Placa/Chasis
    const sheet = await createFilmRollUseCase(exp3.dataset, deps, {
      filmStockId: 'seed-stock-ilford-fp4-125',
      formatId: 'seed-format-lf-4x5',
      expectedExposures: 1,
      plannedEffectiveIso: 125,
      holderLabel: 'Chasis 2A',
      notes: '',
    });
    const lfSession = await startPhotoSessionUseCase(sheet.dataset, deps, {
      title: 'Placa 4x5',
      kitId: 'kit-lf-4x5',
      filmRollId: sheet.roll.id,
      frameFormatId: 'seed-format-lf-4x5',
      location: 'Estudio',
      notes: '',
    });
    const lfExp1 = await addExposureUseCase(lfSession.dataset, deps, lfSession.session.id, {
      lensId: null,
      effectiveIso: 125,
      shutterSpeed: '1/15',
      aperture: 'f/22',
      exposureCompensation: '0',
      filter: '',
      notes: 'Hoja única',
    });
    await expect(
      addExposureUseCase(lfExp1.dataset, deps, lfSession.session.id, {
        lensId: null,
        effectiveIso: 125,
        shutterSpeed: '1/15',
        aperture: 'f/22',
        exposureCompensation: '0',
        filter: '',
        notes: 'Segunda activa prohibida',
      }),
    ).rejects.toThrow(ExposureRuleError);
  });

  it('archiva y restaura una sesión finalizada preservando sus exposiciones y el estado del rollo (AC-033.1)', async () => {
    const { deps, repository } = createTestDeps();
    const initial = await seedBaseFixture(repository);

    const roll = await createFilmRollUseCase(initial, deps, {
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const started = await startPhotoSessionUseCase(roll.dataset, deps, {
      title: 'Sesión archivable',
      kitId: 'kit-analog-35',
      filmRollId: roll.roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Estudio',
      notes: '',
    });

    // No se puede archivar una sesión En curso
    await expect(
      archivePhotoSessionUseCase(started.dataset, deps, started.session.id, true),
    ).rejects.toThrow(InvalidStateTransitionError);

    const finished = await finishPhotoSessionUseCase(
      started.dataset,
      deps,
      started.session.id,
    );
    const archived = await archivePhotoSessionUseCase(
      finished.dataset,
      deps,
      finished.session.id,
      true,
    );
    expect(archived.session.status).toBe('Archivada');

    const restored = await archivePhotoSessionUseCase(
      archived.dataset,
      deps,
      archived.session.id,
      false,
    );
    expect(restored.session.status).toBe('Finalizada');

    const persisted = await repository.loadDataset();
    expect(persisted.photoSessions[0]?.status).toBe('Finalizada');
    expect(persisted.filmRolls[0]?.status).toBe('Expuesto (Por revelar)');
  });
});
