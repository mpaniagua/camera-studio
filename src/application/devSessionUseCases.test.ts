// src/application/devSessionUseCases.test.ts

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CrossProcessConfirmationError,
  EntityNotFoundError,
  RollAssignmentError,
} from '../domain/errors';
import { createSeedDataset } from '../domain/seedData';
import { computeTimerSnapshot } from '../domain/timerEngine';
import type { CameraStudioDataset, FilmRoll, IsoTimestamp } from '../domain/types';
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
  advanceDevSessionStepUseCase,
  completeDevSessionUseCase,
  createDevSessionUseCase,
  pauseDevSessionTimerUseCase,
  resumeDevSessionTimerUseCase,
  skipDevSessionStepUseCase,
  startDevSessionTimerUseCase,
} from './devSessionUseCases';

interface TestHarness {
  readonly deps: AppDependencies;
  readonly repository: IndexedDbRepository;
  readonly clock: ClockPort & { advanceMs(ms: number): void };
  readonly wakeLock: {
    readonly acquire: ReturnType<typeof vi.fn<() => Promise<void>>>;
    readonly release: ReturnType<typeof vi.fn<() => Promise<void>>>;
  };
  readonly baseDataset: CameraStudioDataset;
}

const openRepos: IndexedDbRepository[] = [];
let dbCounter = 0;

function createFakeClock(initialMs: number): ClockPort & { advanceMs(ms: number): void } {
  let currentMs = initialMs;
  return {
    nowMs: () => currentMs,
    nowIso: () => new Date(currentMs).toISOString() as IsoTimestamp,
    currentLocalYear: () => new Date(currentMs).getFullYear(),
    advanceMs: (ms: number) => {
      currentMs += ms;
    },
  };
}

function createSequentialIdGenerator(): IdGeneratorPort {
  let counter = 0;
  return {
    generateId: () => {
      counter += 1;
      return `id-${counter}`;
    },
  };
}

function createNoopAudio(): AudioAlertPort {
  let muted = false;
  return {
    playAgitationStart: vi.fn(),
    playAgitationEnd: vi.fn(),
    playStepComplete: vi.fn(),
    vibrate: vi.fn(),
    setMuted: (next: boolean) => {
      muted = next;
    },
    isMuted: () => muted,
  };
}

function createNoopFileTransfer(): FileTransferPort {
  return {
    downloadJson: vi.fn(),
    readTextFile: vi.fn(async () => ''),
  };
}

async function createTestHarness(options?: {
  readonly acquireImpl?: () => Promise<void>;
  readonly releaseImpl?: () => Promise<void>;
}): Promise<TestHarness> {
  dbCounter += 1;
  const clock = createFakeClock(Date.parse('2026-12-29T10:00:00.000Z'));
  const repository = new IndexedDbRepository({
    dbName: `camera-studio-dev-uc-test-${dbCounter}`,
    idbFactory: new IDBFactory(),
  });
  openRepos.push(repository);

  const wakeLock = {
    acquire: vi.fn<() => Promise<void>>(options?.acquireImpl ?? (async () => {})),
    release: vi.fn<() => Promise<void>>(options?.releaseImpl ?? (async () => {})),
  };

  const deps: AppDependencies = {
    repository,
    clock,
    idGenerator: createSequentialIdGenerator(),
    audioAlert: createNoopAudio(),
    fileTransfer: createNoopFileTransfer(),
    wakeLock: wakeLock as WakeLockPort,
  };

  const seed = createSeedDataset(clock.nowIso());
  const bwProcess = seed.devProcesses[0];
  const c41Process = seed.devProcesses[1];
  if (bwProcess === undefined || c41Process === undefined) {
    throw new Error('La semilla no contiene procesos de revelado base.');
  }

  const bwStock = seed.filmStocks.find((s) => s.recommendedProcessId === bwProcess.id);
  const c41Stock = seed.filmStocks.find((s) => s.recommendedProcessId === c41Process.id);
  const format35 = seed.negativeFormats.find((f) => f.category === '35mm');
  const format120 = seed.negativeFormats.find((f) => f.category === 'Formato Medio 120');
  if (
    bwStock === undefined ||
    c41Stock === undefined ||
    format35 === undefined ||
    format120 === undefined
  ) {
    throw new Error('La semilla no contiene películas o formatos necesarios para la prueba.');
  }

  const roll35Bw: FilmRoll = {
    id: 'roll-35-bw-1',
    code: '35-2026-001',
    filmStockId: bwStock.id,
    formatId: format35.id,
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: bwStock.nominalIso,
    holderLabel: '',
    status: 'Expuesto (Por revelar)',
    sessionId: 'session-1',
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: clock.nowIso(),
    updatedAt: clock.nowIso(),
  };

  const roll120Bw: FilmRoll = {
    id: 'roll-120-bw-1',
    code: '120-2026-001',
    filmStockId: bwStock.id,
    formatId: format120.id,
    formatCategory: 'Formato Medio 120',
    modality: 'Rollo',
    expectedExposures: 12,
    plannedEffectiveIso: bwStock.nominalIso,
    holderLabel: '',
    status: 'Expuesto (Por revelar)',
    sessionId: 'session-2',
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: clock.nowIso(),
    updatedAt: clock.nowIso(),
  };

  const roll35C41: FilmRoll = {
    id: 'roll-35-c41-1',
    code: '35-2026-002',
    filmStockId: c41Stock.id,
    formatId: format35.id,
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: c41Stock.nominalIso,
    holderLabel: '',
    status: 'Expuesto (Por revelar)',
    sessionId: 'session-3',
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: clock.nowIso(),
    updatedAt: clock.nowIso(),
  };

  const datasetWithRolls: CameraStudioDataset = {
    ...seed,
    filmRolls: [roll35Bw, roll120Bw, roll35C41],
  };

  await repository.ensureSeeded(datasetWithRolls, clock.nowIso());
  const baseDataset = await repository.loadDataset();

  return { deps, repository, clock, wakeLock, baseDataset };
}

function getBwProcessAndFormula(dataset: CameraStudioDataset) {
  const process = dataset.devProcesses.find((p) => p.name === 'B&N');
  if (process === undefined) {
    throw new Error('No se encontró proceso B&N en el dataset.');
  }
  const formula = dataset.devFormulas.find((f) => f.processId === process.id);
  if (formula === undefined) {
    throw new Error('No se encontró fórmula B&N en el dataset.');
  }
  return { process, formula };
}

afterEach(() => {
  while (openRepos.length > 0) {
    openRepos.pop()?.close();
  }
});

describe('devSessionUseCases', () => {
  it('AC-040.1: completa en modo Manual inmediatamente y transiciona el rollo a Revelado de forma atómica', async () => {
    const { deps, repository, baseDataset } = await createTestHarness();
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    const created = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Manual',
      filmRollIds: ['roll-35-bw-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: 'Agua filtrada',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 585,
          actualDurationSeconds: 590,
          agitationNotes: 'Cada minuto',
          agitationConfig: null,
        },
      ],
      resultNotes: 'Densidad correcta',
    });

    expect(created.devSession.status).toBe('Completada');
    expect(created.devSession.completedAt).not.toBeNull();
    expect(created.devSession.timerState).toBeNull();
    expect(created.devSession.steps[0]?.actualDurationMs).toBe(590_000);
    expect(created.updatedRolls[0]?.status).toBe('Revelado');
    expect(created.updatedRolls[0]?.devSessionId).toBe(created.devSession.id);

    // Verifica que el dataset de entrada no fue mutado
    expect(baseDataset.devSessions).toHaveLength(0);
    expect(baseDataset.filmRolls.find((r) => r.id === 'roll-35-bw-1')?.status).toBe(
      'Expuesto (Por revelar)',
    );

    // Verifica persistencia atómica en IndexedDB
    const persisted = await repository.loadDataset();
    expect(persisted.devSessions).toHaveLength(1);
    expect(persisted.devSessions[0]?.status).toBe('Completada');
    expect(persisted.filmRolls.find((r) => r.id === 'roll-35-bw-1')?.status).toBe(
      'Revelado',
    );
  });

  it('AC-035.1, AC-037.1, AC-041.1: ejecuta ciclo completo de temporizador y transiciona tanda multi-formato (35mm + 120) a Revelado', async () => {
    const { deps, repository, clock, wakeLock, baseDataset } = await createTestHarness();
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    // 1. Crear sesión en modo Temporizador con 3 pasos y tanda 35mm + 120
    const s1 = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Temporizador',
      filmRollIds: ['roll-35-bw-1', 'roll-120-bw-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 120,
          agitationNotes: '30 s inicial, luego 10 s cada 60 s',
          agitationConfig: {
            initialSeconds: 30,
            intervalSeconds: 60,
            durationSeconds: 10,
          },
        },
        {
          name: 'Baño de paro',
          plannedDurationSeconds: 60,
          agitationNotes: 'Continuo',
          agitationConfig: null,
        },
        {
          name: 'Fijador',
          plannedDurationSeconds: 180,
          agitationNotes: 'Cada 30 s',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    expect(s1.devSession.status).toBe('Pausada');
    expect(s1.updatedRolls.every((r) => r.status === 'Expuesto (Por revelar)')).toBe(true);
    const devSessionId = s1.devSession.id;

    // 2. Iniciar temporizador (+15 s)
    const s2 = await startDevSessionTimerUseCase(s1.dataset, deps, devSessionId);
    expect(s2.devSession.status).toBe('En curso');
    expect(wakeLock.acquire).toHaveBeenCalledTimes(1);
    clock.advanceMs(15_000);

    // 3. Pausar (+10 s en pausa que NO deben sumarse)
    const s3 = await pauseDevSessionTimerUseCase(s2.dataset, deps, devSessionId);
    expect(s3.devSession.status).toBe('Pausada');
    expect(s3.devSession.steps[0]?.actualDurationMs).toBe(15_000);
    expect(wakeLock.release).toHaveBeenCalledTimes(1);
    clock.advanceMs(10_000);

    // 4. Reanudar (+25 s => total paso 0 = 40_000 ms)
    const s4 = await resumeDevSessionTimerUseCase(s3.dataset, deps, devSessionId);
    expect(s4.devSession.status).toBe('En curso');
    expect(wakeLock.acquire).toHaveBeenCalledTimes(2);
    clock.advanceMs(25_000);

    // 5. Avanzar paso 0 -> paso 1
    const s5 = await advanceDevSessionStepUseCase(s4.dataset, deps, devSessionId);
    expect(s5.devSession.steps[0]?.status).toBe('Completado');
    expect(s5.devSession.steps[0]?.actualDurationMs).toBe(40_000);
    expect(s5.devSession.timerState?.activeStepIndex).toBe(1);
    expect(wakeLock.release).toHaveBeenCalledTimes(1);

    // 6. Saltar paso 1 después de 5 s -> paso 2
    clock.advanceMs(5_000);
    const s6 = await skipDevSessionStepUseCase(s5.dataset, deps, devSessionId);
    expect(s6.devSession.steps[1]?.status).toBe('Saltado');
    expect(s6.devSession.steps[1]?.actualDurationMs).toBe(5_000);
    expect(s6.devSession.timerState?.activeStepIndex).toBe(2);

    // 7. Avanzar en último paso (paso 2) después de 30 s => pasa a Pausada y libera WakeLock
    clock.advanceMs(30_000);
    const s7 = await advanceDevSessionStepUseCase(s6.dataset, deps, devSessionId);
    expect(s7.devSession.status).toBe('Pausada');
    expect(s7.devSession.steps[2]?.status).toBe('Completado');
    expect(s7.devSession.steps[2]?.actualDurationMs).toBe(30_000);
    expect(wakeLock.release).toHaveBeenCalledTimes(2);

    // 8. Completar sesión => ambos rollos (35mm y 120) transicionan a Revelado atómicamente
    const s8 = await completeDevSessionUseCase(
      s7.dataset,
      deps,
      devSessionId,
      'Tanda multi-formato limpia',
    );
    expect(s8.devSession.status).toBe('Completada');
    expect(s8.devSession.resultNotes).toBe('Tanda multi-formato limpia');
    expect(s8.updatedRolls).toHaveLength(2);
    expect(s8.updatedRolls.every((r) => r.status === 'Revelado')).toBe(true);
    expect(wakeLock.release).toHaveBeenCalledTimes(3);

    const persisted = await repository.loadDataset();
    expect(persisted.filmRolls.find((r) => r.id === 'roll-35-bw-1')?.status).toBe(
      'Revelado',
    );
    expect(persisted.filmRolls.find((r) => r.id === 'roll-120-bw-1')?.status).toBe(
      'Revelado',
    );
    expect(persisted.filmRolls.find((r) => r.id === 'roll-35-c41-1')?.status).toBe(
      'Expuesto (Por revelar)',
    );
    expect(persisted.devSessions[0]?.steps.map((st) => st.actualDurationMs)).toEqual([
      40_000, 5_000, 30_000,
    ]);
  });

  it('AC-039.1: recupera exactamente el tiempo transcurrido al recargar el dataset desde IndexedDB', async () => {
    const { deps, repository, clock, baseDataset } = await createTestHarness();
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    const created = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Temporizador',
      filmRollIds: ['roll-35-bw-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 600,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    await startDevSessionTimerUseCase(created.dataset, deps, created.devSession.id);

    // Simula cierre/recarga con 2 minutos 37 segundos transcurridos
    clock.advanceMs(157_000);
    const reloadedDataset = await repository.loadDataset();
    const reloadedSession = reloadedDataset.devSessions.find(
      (s) => s.id === created.devSession.id,
    );
    expect(reloadedSession).toBeDefined();

    const snapshot = computeTimerSnapshot(reloadedSession!, clock.nowMs());
    expect(snapshot.isRunning).toBe(true);
    expect(snapshot.elapsedMs).toBe(157_000);
    expect(snapshot.remainingMs).toBe(443_000);
  });

  it('AC-036.1: rechaza proceso cruzado sin confirmar sin mutar IndexedDB y permite al confirmar', async () => {
    const { deps, repository, baseDataset } = await createTestHarness();
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    await expect(
      createDevSessionUseCase(baseDataset, deps, {
        mode: 'Temporizador',
        filmRollIds: ['roll-35-c41-1'],
        processId: process.id,
        formulaId: formula.id,
        dilution: '1+1',
        actualTempC: 20,
        pushPullStops: 0,
        chemistryPrepNotes: '',
        crossProcessConfirmed: false,
        steps: [
          {
            name: 'Revelador',
            plannedDurationSeconds: 300,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      }),
    ).rejects.toThrow(CrossProcessConfirmationError);

    const afterRejection = await repository.loadDataset();
    expect(afterRejection.devSessions).toHaveLength(0);

    const confirmed = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Temporizador',
      filmRollIds: ['roll-35-c41-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: 'Proceso cruzado consciente',
      crossProcessConfirmed: true,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 300,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    expect(confirmed.devSession.crossProcessConfirmed).toBe(true);
    const afterConfirmation = await repository.loadDataset();
    expect(afterConfirmation.devSessions).toHaveLength(1);
  });

  it('AC-036.2: rechaza incluir un rollo que ya pertenece a una sesión de revelado activa', async () => {
    const { deps, repository, baseDataset } = await createTestHarness();
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    const first = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Temporizador',
      filmRollIds: ['roll-35-bw-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 300,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    await expect(
      createDevSessionUseCase(first.dataset, deps, {
        mode: 'Manual',
        filmRollIds: ['roll-35-bw-1'],
        processId: process.id,
        formulaId: formula.id,
        dilution: '1+1',
        actualTempC: 20,
        pushPullStops: 0,
        chemistryPrepNotes: '',
        crossProcessConfirmed: false,
        steps: [
          {
            name: 'Revelador',
            plannedDurationSeconds: 300,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      }),
    ).rejects.toThrow(RollAssignmentError);

    const persisted = await repository.loadDataset();
    expect(persisted.devSessions).toHaveLength(1);
  });

  it('maneja WakeLock en modo best-effort incluso cuando acquire o release rechazan', async () => {
    const { deps, wakeLock, baseDataset } = await createTestHarness({
      acquireImpl: async () => {
        throw new Error('WakeLock no soportado');
      },
      releaseImpl: async () => {
        throw new Error('Error al liberar WakeLock');
      },
    });
    const { process, formula } = getBwProcessAndFormula(baseDataset);

    const created = await createDevSessionUseCase(baseDataset, deps, {
      mode: 'Temporizador',
      filmRollIds: ['roll-35-bw-1'],
      processId: process.id,
      formulaId: formula.id,
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelador',
          plannedDurationSeconds: 120,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    const started = await startDevSessionTimerUseCase(
      created.dataset,
      deps,
      created.devSession.id,
    );
    expect(started.devSession.status).toBe('En curso');
    expect(wakeLock.acquire).toHaveBeenCalledTimes(1);

    const paused = await pauseDevSessionTimerUseCase(
      started.dataset,
      deps,
      created.devSession.id,
    );
    expect(paused.devSession.status).toBe('Pausada');
    expect(wakeLock.release).toHaveBeenCalledTimes(1);
  });

  it('lanza EntityNotFoundError cuando la sesión de revelado no existe', async () => {
    const { deps, baseDataset } = await createTestHarness();

    await expect(
      startDevSessionTimerUseCase(baseDataset, deps, 'inexistente'),
    ).rejects.toThrow(EntityNotFoundError);
    await expect(
      pauseDevSessionTimerUseCase(baseDataset, deps, 'inexistente'),
    ).rejects.toThrow(EntityNotFoundError);
    await expect(
      resumeDevSessionTimerUseCase(baseDataset, deps, 'inexistente'),
    ).rejects.toThrow(EntityNotFoundError);
    await expect(
      advanceDevSessionStepUseCase(baseDataset, deps, 'inexistente'),
    ).rejects.toThrow(EntityNotFoundError);
    await expect(
      skipDevSessionStepUseCase(baseDataset, deps, 'inexistente'),
    ).rejects.toThrow(EntityNotFoundError);
    await expect(
      completeDevSessionUseCase(baseDataset, deps, 'inexistente', ''),
    ).rejects.toThrow(EntityNotFoundError);
  });
});
