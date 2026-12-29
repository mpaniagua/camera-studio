// src/application/store.test.ts

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbRepository } from '../infrastructure/db/indexedDbRepository';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  IdGeneratorPort,
  StorageRepositoryPort,
  WakeLockPort,
} from '../infrastructure/ports';
import type { AppDependencies } from './appServices';
import { createCameraStudioStore } from './store';

interface TestHarness {
  readonly deps: AppDependencies;
  readonly downloaded: Array<{ readonly filename: string; readonly content: string }>;
  readonly setNowMs: (ms: number) => void;
  readonly advanceMs: (deltaMs: number) => void;
  readonly closeDb: () => void;
}

let dbCounter = 0;

function createTestHarness(initialMs = Date.UTC(2026, 4, 10, 12, 0, 0)): TestHarness {
  dbCounter += 1;
  const dbName = `camera-studio-store-test-${dbCounter}`;
  const repository = new IndexedDbRepository({
    dbName,
    idbFactory: new IDBFactory(),
  });

  let currentMs = initialMs;
  const clock: ClockPort = {
    nowMs: () => currentMs,
    nowIso: () => new Date(currentMs).toISOString(),
    currentLocalYear: () => 2026,
  };

  let idSeq = 0;
  const idGenerator: IdGeneratorPort = {
    generateId: () => {
      idSeq += 1;
      return `test-id-${idSeq}`;
    },
  };

  let muted = false;
  const audioAlert: AudioAlertPort = {
    playAgitationStart: vi.fn(),
    playAgitationEnd: vi.fn(),
    playStepComplete: vi.fn(),
    vibrate: vi.fn(),
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    isMuted: () => muted,
  };

  const downloaded: Array<{ readonly filename: string; readonly content: string }> = [];
  const fileTransfer: FileTransferPort = {
    downloadJson: (filename, content) => {
      downloaded.push({ filename, content });
    },
    readTextFile: async (file) => file.text(),
  };

  const wakeLock: WakeLockPort = {
    acquire: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };

  return {
    deps: { repository, clock, idGenerator, audioAlert, fileTransfer, wakeLock },
    downloaded,
    setNowMs: (ms: number) => {
      currentMs = ms;
    },
    advanceMs: (deltaMs: number) => {
      currentMs += deltaMs;
    },
    closeDb: () => repository.close(),
  };
}

const openHarnesses: TestHarness[] = [];

function makeHarness(initialMs?: number): TestHarness {
  const harness = createTestHarness(initialMs);
  openHarnesses.push(harness);
  return harness;
}

afterEach(() => {
  while (openHarnesses.length > 0) {
    openHarnesses.pop()?.closeDb();
  }
});

describe('createCameraStudioStore', () => {
  it('initializes with idempotent seeding, lands on sessions tab, and preserves user edits across re-init (AC-001.1, AC-001.2, AC-025.1)', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);

    expect(store.getState().initialized).toBe(false);
    expect(store.getState().activeTab).toBe('sessions');

    await store.getState().initialize();

    const afterFirstInit = store.getState();
    expect(afterFirstInit.initialized).toBe(true);
    expect(afterFirstInit.loading).toBe(false);
    expect(afterFirstInit.errorMessage).toBeNull();
    expect(afterFirstInit.activeTab).toBe('sessions');
    expect(afterFirstInit.activeDevSessionId).toBeNull();
    expect(afterFirstInit.dataset.negativeFormats.length).toBeGreaterThan(0);
    expect(afterFirstInit.dataset.lensMounts.length).toBeGreaterThan(0);
    expect(afterFirstInit.dataset.devFormulas.length).toBeGreaterThan(0);

    const initialMountCount = afterFirstInit.dataset.lensMounts.length;

    await store.getState().saveLensMount({
      name: 'Contax G',
      notesOrDescription: 'Bayoneta telemétrica',
    });

    // Re-initialize against the same repository
    const storeReloaded = createCameraStudioStore(harness.deps);
    storeReloaded.getState().setActiveTab('catalogs');
    await storeReloaded.getState().initialize();

    const afterReload = storeReloaded.getState();
    expect(afterReload.initialized).toBe(true);
    expect(afterReload.activeTab).toBe('sessions');
    expect(afterReload.dataset.lensMounts.length).toBe(initialMountCount + 1);
    expect(
      afterReload.dataset.lensMounts.some((mount) => mount.name === 'Contax G'),
    ).toBe(true);
  });

  it('sets Spanish errorMessage and keeps initialized false if initialization fails', async () => {
    const harness = makeHarness();
    const failingRepo: StorageRepositoryPort = {
      ensureSeeded: async () => {
        throw new Error('Fallo simulado al abrir IndexedDB.');
      },
      loadDataset: harness.deps.repository.loadDataset.bind(harness.deps.repository),
      commitBatch: harness.deps.repository.commitBatch.bind(harness.deps.repository),
      replaceAllData: harness.deps.repository.replaceAllData.bind(
        harness.deps.repository,
      ),
      close: () => harness.deps.repository.close(),
    };

    const store = createCameraStudioStore({ ...harness.deps, repository: failingRepo });
    await store.getState().initialize();

    expect(store.getState().initialized).toBe(false);
    expect(store.getState().loading).toBe(false);
    expect(store.getState().errorMessage).toBe('Fallo simulado al abrir IndexedDB.');
  });

  it('runs end-to-end flow: gear, kit, roll, session, exposures, timer dev session, and backup/restore (NFR-005)', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);
    await store.getState().initialize();

    // 1. Create camera body, lens, and kit
    const { record: body } = await store.getState().saveCameraBody({
      brand: 'Nikon',
      model: 'FM2n',
      nickname: 'Plata',
      serialNumber: 'N-001',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['seed-format-35mm-ff'],
      interchangeableLens: true,
      mountId: 'seed-mount-nikon-f',
      fixedLens: null,
      notes: '',
    });

    const { record: lens } = await store.getState().saveLens({
      brand: 'Nikon',
      model: 'Nikkor 50mm f/1.4 AI-S',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: 'seed-mount-nikon-f',
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });

    const { record: kit } = await store.getState().saveKit({
      name: 'Callejero 35mm',
      bodyId: body.id,
      defaultLensId: lens.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });

    // 2. Create film roll -> 35-2026-001
    const { roll } = await store.getState().createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    expect(roll.code).toBe('35-2026-001');
    expect(roll.status).toBe('En Stock');

    // 3. Start photo session
    const { session, updatedRoll } = await store.getState().startPhotoSession({
      title: 'Paseo centro',
      kitId: kit.id,
      filmRollId: roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: 'Centro histórico',
      notes: '',
    });
    expect(updatedRoll?.status).toBe('Cargado');
    expect(store.getState().dataset.photoSessions).toHaveLength(1);

    // 4. Add and annul exposure
    const { exposure: exp1 } = await store.getState().addExposure(session.id, {
      lensId: null,
      effectiveIso: 400,
      shutterSpeed: '1/250',
      aperture: 'f/8',
      exposureCompensation: '0',
      filter: '',
      notes: 'Plaza principal',
    });
    expect(exp1.frameNumber).toBe(1);
    expect(exp1.lensId).toBe(lens.id);

    const { exposure: exp2 } = await store.getState().addExposure(session.id, {
      lensId: lens.id,
      effectiveIso: 400,
      shutterSpeed: '1/125',
      aperture: 'f/5.6',
      exposureCompensation: '0',
      filter: '',
      notes: 'Café esquina',
    });
    const { exposure: annulled } = await store.getState().annulExposure(exp2.id);
    expect(annulled.status).toBe('Anulada');
    expect(annulled.frameNumber).toBe(2);

    // 5. Finish session -> roll becomes Expuesto (Por revelar)
    const { updatedRoll: exposedRoll } = await store
      .getState()
      .finishPhotoSession(session.id);
    expect(exposedRoll?.status).toBe('Expuesto (Por revelar)');

    // 6. Create timer dev session -> activeDevSessionId set
    const { devSession } = await store.getState().createDevSession({
      mode: 'Temporizador',
      filmRollIds: [roll.id],
      processId: 'seed-proc-bw',
      formulaId: 'seed-formula-d76-11',
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelado',
          plannedDurationSeconds: 60,
          agitationNotes: '30 s inicial',
          agitationConfig: null,
        },
        {
          name: 'Fijador',
          plannedDurationSeconds: 30,
          agitationNotes: 'Continuo',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });
    expect(store.getState().activeDevSessionId).toBe(devSession.id);

    // 7. Start, pause, resume, advance, complete timer dev session
    await store.getState().startDevTimer(devSession.id);
    harness.advanceMs(15_000);
    const { devSession: paused } = await store.getState().pauseDevTimer(devSession.id);
    expect(paused.status).toBe('Pausada');

    harness.advanceMs(5_000);
    const { devSession: resumed } = await store.getState().resumeDevTimer(devSession.id);
    expect(resumed.status).toBe('En curso');

    harness.advanceMs(45_000);
    const { devSession: advanced } = await store
      .getState()
      .advanceDevTimerStep(devSession.id);
    expect(advanced.steps[0]?.status).toBe('Completado');
    expect(advanced.timerState?.activeStepIndex).toBe(1);

    const { devSession: completed, updatedRolls } = await store
      .getState()
      .completeDevSession(devSession.id, 'Densidad excelente');
    expect(completed.status).toBe('Completada');
    expect(updatedRolls[0]?.status).toBe('Revelado');
    expect(store.getState().activeDevSessionId).toBeNull();

    // 8. Export, inspect, and restore backup
    const exported = store.getState().exportBackup();
    expect(harness.downloaded).toHaveLength(1);
    expect(exported.filename).toBe('camera-studio-backup-2026-05-10.json');

    const backupFile = new File([exported.json], exported.filename, {
      type: 'application/json',
    });
    const validation = await store.getState().inspectBackupFile(backupFile);
    expect(validation.valid).toBe(true);

    // Mutate state after export, then restore backup
    await store.getState().saveLensMount({ name: 'Temporal', notesOrDescription: '' });
    store.getState().openSessionDetail(session.id);

    const restored = await store.getState().restoreBackup(validation);
    expect(
      restored.lensMounts.some((mount) => mount.name === 'Temporal'),
    ).toBe(false);
    expect(store.getState().selectedSessionId).toBeNull();
    expect(store.getState().activeDevSessionId).toBeNull();
    expect(
      store.getState().dataset.filmRolls.find((r) => r.id === roll.id)?.status,
    ).toBe('Revelado');
  });

  it('recovers an active En curso or Pausada DevSession on initialize() (AC-039.1)', async () => {
    const harness = makeHarness();
    const store1 = createCameraStudioStore(harness.deps);
    await store1.getState().initialize();

    const { record: body } = await store1.getState().saveCameraBody({
      brand: 'Leica',
      model: 'M6',
      nickname: '',
      serialNumber: '',
      cameraType: 'Rangefinder',
      technology: 'Analógica',
      compatibleFormatIds: ['seed-format-35mm-ff'],
      interchangeableLens: true,
      mountId: 'seed-mount-leica-m',
      fixedLens: null,
      notes: '',
    });
    const { record: lens } = await store1.getState().saveLens({
      brand: 'Leica',
      model: 'Summicron 35mm f/2',
      focalLengthMinMm: 35,
      focalLengthMaxMm: 35,
      maxAperture: 2,
      minAperture: 16,
      mountId: 'seed-mount-leica-m',
      focusType: 'MF',
      filterDiameterMm: 39,
      notes: '',
    });
    const { record: kit } = await store1.getState().saveKit({
      name: 'Leica Calle',
      bodyId: body.id,
      defaultLensId: lens.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });
    const { roll } = await store1.getState().createFilmRoll({
      filmStockId: 'seed-stock-ilford-hp5-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const { session } = await store1.getState().startPhotoSession({
      title: 'Prueba recuperación',
      kitId: kit.id,
      filmRollId: roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: '',
      notes: '',
    });
    await store1.getState().finishPhotoSession(session.id);

    const { devSession } = await store1.getState().createDevSession({
      mode: 'Temporizador',
      filmRollIds: [roll.id],
      processId: 'seed-proc-bw',
      formulaId: 'seed-formula-d76-11',
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          name: 'Revelado',
          plannedDurationSeconds: 300,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });
    await store1.getState().startDevTimer(devSession.id);

    // Simulate reload with a brand new store instance backed by the same DB
    const store2 = createCameraStudioStore(harness.deps);
    await store2.getState().initialize();

    expect(store2.getState().activeDevSessionId).toBe(devSession.id);
    expect(store2.getState().activeTab).toBe('sessions');
  });

  it('sets errorMessage, rethrows, preserves dataset on validation error, and clears via clearError()', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);
    await store.getState().initialize();

    const beforeCount = store.getState().dataset.lensMounts.length;

    await expect(
      store.getState().saveLensMount({ name: '   ', notesOrDescription: '' }),
    ).rejects.toThrow();

    expect(store.getState().errorMessage).toBeTruthy();
    expect(store.getState().dataset.lensMounts).toHaveLength(beforeCount);

    store.getState().clearError();
    expect(store.getState().errorMessage).toBeNull();
  });

  it('propagates setAudioMuted to audioAlert port and store state', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);
    await store.getState().initialize();

    expect(store.getState().audioMuted).toBe(false);
    store.getState().setAudioMuted(true);

    expect(store.getState().audioMuted).toBe(true);
    expect(harness.deps.audioAlert.isMuted()).toBe(true);

    store.getState().setAudioMuted(false);
    expect(store.getState().audioMuted).toBe(false);
    expect(harness.deps.audioAlert.isMuted()).toBe(false);
  });

  it('handles navigation helpers correctly', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);
    await store.getState().initialize();

    store.getState().openSessionDetail('session-42');
    expect(store.getState().activeTab).toBe('sessions');
    expect(store.getState().selectedSessionId).toBe('session-42');

    // Leaving sessions clears selectedSessionId
    store.getState().setActiveTab('gear');
    expect(store.getState().activeTab).toBe('gear');
    expect(store.getState().selectedSessionId).toBeNull();

    // openDevTimer with non-null switches to developing tab
    store.getState().openDevTimer('dev-99');
    expect(store.getState().activeTab).toBe('developing');
    expect(store.getState().activeDevSessionId).toBe('dev-99');

    // openDevTimer with null clears activeDevSessionId without changing tab
    store.getState().setActiveTab('rolls');
    store.getState().openDevTimer(null);
    expect(store.getState().activeTab).toBe('rolls');
    expect(store.getState().activeDevSessionId).toBeNull();
  });

  it('creates, updates, archives, and reactivates suppliers with IndexedDB persistence (AC-045.1, AC-045.2, AC-045.3)', async () => {
    const harness = makeHarness();
    const store = createCameraStudioStore(harness.deps);
    await store.getState().initialize();

    expect(store.getState().dataset.suppliers).toHaveLength(0);

    // Alta
    const created = await store.getState().saveSupplier({
      name: 'Foto Química Central',
      categories: ['Química', 'Película'],
      contactInfo: 'contacto@fotoquimica.local',
      address: 'Av. Reforma 123',
      website: 'https://fotoquimica.local',
      notes: 'Distribuidor principal',
    });
    expect(created.record.name).toBe('Foto Química Central');
    expect(created.record.status).toBe('Activo');
    expect(store.getState().dataset.suppliers).toHaveLength(1);
    expect(store.getState().errorMessage).toBeNull();

    // Edición
    const updated = await store.getState().saveSupplier(
      {
        name: 'Foto Química Central',
        categories: ['Química', 'Laboratorio'],
        contactInfo: 'lab@fotoquimica.local',
        address: 'Av. Reforma 123, Int. 2',
        website: 'https://fotoquimica.local',
        notes: 'Ahora también revela C-41',
      },
      created.record.id,
    );
    expect(updated.record.id).toBe(created.record.id);
    expect(updated.record.categories).toEqual(['Química', 'Laboratorio']);
    expect(updated.record.contactInfo).toBe('lab@fotoquimica.local');

    // Archivo
    const archived = await store
      .getState()
      .toggleMasterCatalogStatus('suppliers', created.record.id, 'Archivado');
    expect(archived.record.status).toBe('Archivado');

    // Persistencia real tras recarga desde IndexedDB
    const storeAfterArchive = createCameraStudioStore(harness.deps);
    await storeAfterArchive.getState().initialize();
    const persistedArchived = storeAfterArchive
      .getState()
      .dataset.suppliers.find((item) => item.id === created.record.id);
    expect(persistedArchived?.status).toBe('Archivado');
    expect(persistedArchived?.categories).toEqual(['Química', 'Laboratorio']);

    // Reactivación
    const reactivated = await storeAfterArchive
      .getState()
      .toggleMasterCatalogStatus('suppliers', created.record.id, 'Activo');
    expect(reactivated.record.status).toBe('Activo');

    const storeAfterReactivate = createCameraStudioStore(harness.deps);
    await storeAfterReactivate.getState().initialize();
    const persistedActive = storeAfterReactivate
      .getState()
      .dataset.suppliers.find((item) => item.id === created.record.id);
    expect(persistedActive?.status).toBe('Activo');
  });
});
