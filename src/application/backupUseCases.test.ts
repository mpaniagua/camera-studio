// src/application/backupUseCases.test.ts

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupValidationError } from '../domain/errors';
import { createSeedDataset } from '../domain/seedData';
import type {
  CameraBody,
  CameraStudioDataset,
  CodeSequence,
  Exposure,
  FilmRoll,
  Kit,
  PhotoSession,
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
  exportBackupUseCase,
  inspectBackupFileUseCase,
  restoreBackupUseCase,
} from './backupUseCases';

const FIXED_ISO = '2026-12-29T05:30:00.000Z';
const FIXED_NOW_MS = Date.parse(FIXED_ISO);

function createRichDataset(): CameraStudioDataset {
  const seed = createSeedDataset(FIXED_ISO);

  const archivedFormat = seed.negativeFormats[0]!;
  const analogFormat = seed.negativeFormats.find(
    (f) => f.category === '35mm',
  )!;
  const mount = seed.lensMounts[0]!;
  const filmStock = seed.filmStocks[0]!;

  const body: CameraBody = {
    id: 'body-1',
    brand: 'Nikon',
    model: 'FM2n',
    nickname: 'La confiable',
    serialNumber: 'N-123456',
    cameraType: 'SLR',
    technology: 'Analógica',
    compatibleFormatIds: [analogFormat.id],
    interchangeableLens: true,
    mountId: mount.id,
    fixedLens: null,
    notes: 'Cuerpo principal',
    status: 'Activo',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const lens = {
    id: 'lens-1',
    brand: 'Nikon',
    model: 'Nikkor 50mm f/1.4 AI-S',
    focalLengthMinMm: 50,
    focalLengthMaxMm: 50,
    maxAperture: 1.4,
    minAperture: 16,
    mountId: mount.id,
    focusType: 'MF' as const,
    filterDiameterMm: 52,
    notes: '',
    status: 'Activo' as const,
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const kit: Kit = {
    id: 'kit-1',
    name: 'Kit callejero',
    bodyId: body.id,
    defaultLensId: lens.id,
    additionalLensIds: [],
    accessoryIds: [],
    notes: '',
    status: 'Activo',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const sequence: CodeSequence = {
    key: '35:2026',
    prefix: '35',
    year: 2026,
    lastNumber: 2,
  };

  const loadedRoll: FilmRoll = {
    id: 'roll-1',
    code: '35-2026-001',
    filmStockId: filmStock.id,
    formatId: analogFormat.id,
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: 400,
    holderLabel: '',
    status: 'Cargado',
    sessionId: 'session-1',
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const archivedRoll: FilmRoll = {
    id: 'roll-2',
    code: '35-2026-002',
    filmStockId: filmStock.id,
    formatId: analogFormat.id,
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: 400,
    holderLabel: '',
    status: 'Archivado',
    sessionId: null,
    devSessionId: null,
    archiveReason: 'Velado por accidente',
    notes: '',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const session: PhotoSession = {
    id: 'session-1',
    title: 'Paseo nocturno',
    type: 'Analógica',
    kitId: kit.id,
    bodyId: body.id,
    filmRollId: loadedRoll.id,
    frameFormatId: analogFormat.id,
    location: 'Centro histórico',
    notes: '',
    status: 'En curso',
    startedAt: FIXED_ISO,
    finishedAt: null,
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const activeExposure: Exposure = {
    id: 'exp-1',
    sessionId: session.id,
    frameNumber: 1,
    takenAt: FIXED_ISO,
    lensId: lens.id,
    effectiveIso: 400,
    shutterSpeed: '1/125',
    aperture: 'f/2.8',
    exposureCompensation: '0',
    filter: '',
    notes: 'Luz de neón',
    status: 'Activa',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  const annulledExposure: Exposure = {
    id: 'exp-2',
    sessionId: session.id,
    frameNumber: 2,
    takenAt: FIXED_ISO,
    lensId: lens.id,
    effectiveIso: 400,
    shutterSpeed: '1/60',
    aperture: 'f/4',
    exposureCompensation: '0',
    filter: '',
    notes: 'Tapa puesta',
    status: 'Anulada',
    createdAt: FIXED_ISO,
    updatedAt: FIXED_ISO,
  };

  return {
    ...seed,
    negativeFormats: [
      { ...archivedFormat, status: 'Archivado', updatedAt: FIXED_ISO },
      ...seed.negativeFormats.slice(1),
    ],
    cameraBodies: [body],
    lenses: [lens],
    kits: [kit],
    codeSequences: [sequence],
    filmRolls: [loadedRoll, archivedRoll],
    photoSessions: [session],
    exposures: [activeExposure, annulledExposure],
  };
}

function createTestDeps(
  dbName: string,
  fileTransferOverrides?: Partial<FileTransferPort>,
): { deps: AppDependencies; repository: IndexedDbRepository } {
  const repository = new IndexedDbRepository({
    dbName,
    idbFactory: new IDBFactory(),
  });

  const clock: ClockPort = {
    nowMs: () => FIXED_NOW_MS,
    nowIso: () => FIXED_ISO,
    currentLocalYear: () => 2026,
  };

  let idCounter = 0;
  const idGenerator: IdGeneratorPort = {
    generateId: () => `test-id-${++idCounter}`,
  };

  const audioAlert: AudioAlertPort = {
    playAgitationStart: vi.fn(),
    playAgitationEnd: vi.fn(),
    playStepComplete: vi.fn(),
    vibrate: vi.fn(),
    setMuted: vi.fn(),
    isMuted: () => false,
  };

  const fileTransfer: FileTransferPort = {
    downloadJson: vi.fn(),
    readTextFile: vi.fn(async (file: File) => file.text()),
    ...fileTransferOverrides,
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
  };
}

describe('backupUseCases', () => {
  let dbCounter = 0;
  let repository: IndexedDbRepository;
  let deps: AppDependencies;

  beforeEach(() => {
    const dbName = `camera-studio-backup-test-${++dbCounter}`;
    const setup = createTestDeps(dbName);
    deps = setup.deps;
    repository = setup.repository;
  });

  afterEach(() => {
    repository.close();
  });

  it('AC-042.1: exportBackupUseCase genera JSON válido incluyendo archivados/anulados y llama downloadJson', () => {
    const dataset = createRichDataset();

    const result = exportBackupUseCase(dataset, deps);

    expect(result.filename).toBe('camera-studio-backup-2026-12-29.json');
    expect(result.backup.schemaVersion).toBe(2);
    expect(result.backup.appName).toBe('Camera Studio');
    expect(result.backup.exportedAt).toBe(FIXED_ISO);
    expect(deps.fileTransfer.downloadJson).toHaveBeenCalledTimes(1);
    expect(deps.fileTransfer.downloadJson).toHaveBeenCalledWith(
      result.filename,
      result.json,
    );

    const parsed = JSON.parse(result.json) as {
      data: CameraStudioDataset;
    };
    expect(
      parsed.data.negativeFormats.some((f) => f.status === 'Archivado'),
    ).toBe(true);
    expect(
      parsed.data.filmRolls.some((r) => r.status === 'Archivado'),
    ).toBe(true);
    expect(
      parsed.data.exposures.some((e) => e.status === 'Anulada'),
    ).toBe(true);
    expect(parsed.data.codeSequences).toEqual(dataset.codeSequences);
  });

  it('AC-043.1: inspectBackupFileUseCase retorna resumen sin mutar la BD y restoreBackupUseCase reemplaza atómicamente preservando codeSequences', async () => {
    const initialSeed = createSeedDataset(FIXED_ISO);
    await repository.ensureSeeded(initialSeed, FIXED_ISO);

    const backupDataset = createRichDataset();
    const { json } = exportBackupUseCase(backupDataset, deps);

    const file = new File([json], 'backup.json', { type: 'application/json' });
    const validation = await inspectBackupFileUseCase(file, deps);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.summary).not.toBeNull();
    expect(validation.summary?.counts.filmRolls).toBe(2);
    expect(validation.summary?.counts.exposures).toBe(2);
    expect(validation.summary?.counts.codeSequences).toBe(1);

    // La inspección no debe haber mutado la base de datos local
    const beforeRestore = await repository.loadDataset();
    expect(beforeRestore.filmRolls).toHaveLength(0);
    expect(beforeRestore.codeSequences).toHaveLength(0);

    // Restaurar usando el resultado de inspección
    const restored = await restoreBackupUseCase(validation, deps);
    expect(restored.filmRolls).toHaveLength(2);

    const afterRestore = await repository.loadDataset();
    expect(afterRestore.codeSequences).toEqual(backupDataset.codeSequences);
    expect(afterRestore.filmRolls).toHaveLength(2);
    expect(afterRestore.photoSessions).toHaveLength(1);
    expect(afterRestore.exposures).toHaveLength(2);
    expect(
      afterRestore.exposures.find((e) => e.id === 'exp-2')?.status,
    ).toBe('Anulada');
  });

  it('AC-043.1: restoreBackupUseCase también acepta texto JSON directo y reemplaza la BD', async () => {
    const initialSeed = createSeedDataset(FIXED_ISO);
    await repository.ensureSeeded(initialSeed, FIXED_ISO);

    const backupDataset = createRichDataset();
    const { json } = exportBackupUseCase(backupDataset, deps);

    const restored = await restoreBackupUseCase(json, deps);
    expect(restored.codeSequences).toEqual(backupDataset.codeSequences);

    const afterRestore = await repository.loadDataset();
    expect(afterRestore.cameraBodies).toHaveLength(1);
    expect(afterRestore.kits).toHaveLength(1);
    expect(afterRestore.codeSequences).toEqual([
      { key: '35:2026', prefix: '35', year: 2026, lastNumber: 2 },
    ]);
  });

  it('AC-043.2: cancelar después de inspectBackupFileUseCase deja la BD 100 % intacta', async () => {
    const initialSeed = createSeedDataset(FIXED_ISO);
    await repository.ensureSeeded(initialSeed, FIXED_ISO);
    const baselineDataset = await repository.loadDataset();

    const differentDataset = createRichDataset();
    const { json } = exportBackupUseCase(differentDataset, deps);
    const file = new File([json], 'backup.json', { type: 'application/json' });

    const validation = await inspectBackupFileUseCase(file, deps);
    expect(validation.valid).toBe(true);

    // Usuario cancela explícitamente: no se invoca restoreBackupUseCase
    const currentDataset = await repository.loadDataset();
    expect(currentDataset).toEqual(baselineDataset);
    expect(currentDataset.filmRolls).toHaveLength(0);
    expect(currentDataset.cameraBodies).toHaveLength(0);
  });

  it('AC-044.1: respaldo corrupto o inválido es rechazado por inspectBackupFileUseCase y lanza BackupValidationError en restoreBackupUseCase sin tocar la BD', async () => {
    const existingDataset = createRichDataset();
    await repository.replaceAllData(existingDataset, FIXED_ISO);

    const corruptJson = '{ invalid-json :::';
    const corruptFile = new File([corruptJson], 'corrupt.json', {
      type: 'application/json',
    });

    const corruptInspection = await inspectBackupFileUseCase(corruptFile, deps);
    expect(corruptInspection.valid).toBe(false);
    expect(corruptInspection.errors.length).toBeGreaterThan(0);
    expect(corruptInspection.backup).toBeNull();

    await expect(restoreBackupUseCase(corruptJson, deps)).rejects.toThrow(
      BackupValidationError,
    );
    await expect(restoreBackupUseCase(corruptInspection, deps)).rejects.toThrow(
      BackupValidationError,
    );

    const afterFailure = await repository.loadDataset();
    expect(afterFailure.filmRolls).toHaveLength(existingDataset.filmRolls.length);
    expect(afterFailure.photoSessions).toHaveLength(
      existingDataset.photoSessions.length,
    );
    expect(afterFailure.codeSequences).toEqual(existingDataset.codeSequences);
  });
});
