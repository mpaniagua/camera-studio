// @vitest-environment jsdom

import { createElement } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../src/application/appServices';
import {
  selectActiveDevSession,
  selectFilteredGear,
  selectFilteredRolls,
  selectPendingDevRolls,
  selectSessionExposures,
  selectSortedSessions,
} from '../src/application/selectors';
import { createCameraStudioStore, useCameraStudioStore } from '../src/application/store';
import {
  createBackupFile,
  parseAndValidateBackupJson,
  serializeBackupFile,
} from '../src/domain/backupValidator';
import {
  createDevFormula,
  createFilmStock,
  createLensMount,
  createNegativeFormat,
  forbidPhysicalDelete,
  setMasterRecordStatus,
  updateNegativeFormat,
} from '../src/domain/catalogRules';
import {
  completeDevSession,
  createDevSession,
  detectCrossProcessRolls,
} from '../src/domain/devSessionRules';
import {
  BackupValidationError,
  CrossProcessConfirmationError,
  DuplicateNameError,
  ExposureRuleError,
  InvalidStateTransitionError,
  KitCompatibilityError,
  PhysicalDeleteForbiddenError,
  RollAssignmentError,
  StructuralEditLockedError,
  ValidationError,
} from '../src/domain/errors';
import {
  archiveFilmRoll,
  assertValidFilmRollTransition,
  createFilmRoll,
  isValidFilmRollTransition,
} from '../src/domain/filmRollRules';
import {
  createAccessory,
  createCameraBody,
  createLens,
  updateCameraBody,
  updateLens,
} from '../src/domain/gearRules';
import { createKit, updateKit } from '../src/domain/kitRules';
import { allocateNextRollCode } from '../src/domain/rollCode';
import { createSeedDataset } from '../src/domain/seedData';
import {
  annulExposure,
  createExposure,
  finishPhotoSession,
  setPhotoSessionArchiveState,
  startPhotoSession,
  updateExposure,
} from '../src/domain/sessionRules';
import {
  advanceDevTimerStep,
  computeAgitationStatus,
  computeTimerSnapshot,
  pauseDevTimer,
  resumeDevTimer,
  startDevTimer,
} from '../src/domain/timerEngine';
import type {
  CameraBody,
  CameraStudioDataset,
  DevSession,
  Exposure,
  FilmRoll,
  Kit,
  Lens,
  PhotoSession,
} from '../src/domain/types';
import { IndexedDbRepository } from '../src/infrastructure/db/indexedDbRepository';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  WakeLockPort,
} from '../src/infrastructure/ports';
import { BackupView } from '../src/ui/views/BackupView';
import { DevTimerView } from '../src/ui/views/DevTimerView';
import { SessionStartModal } from '../src/ui/views/SessionStartModal';

const BASE_ISO = '2026-12-28T20:00:00.000Z';
const BASE_MS = Date.parse(BASE_ISO);
const PROJECT_ROOT = path.resolve(process.cwd());

const openRepos: IndexedDbRepository[] = [];

function createTestDeps(options?: {
  idbFactory?: IDBFactory;
  dbName?: string;
  initialMs?: number;
  readTextImpl?: (file: File) => Promise<string>;
}) {
  let currentMs = options?.initialMs ?? BASE_MS;
  let seq = 0;
  let muted = false;

  const idbFactory = options?.idbFactory ?? new IDBFactory();
  const dbName =
    options?.dbName ?? `sdd5-verify-${Math.random().toString(36).slice(2)}`;
  const repository = new IndexedDbRepository({ idbFactory, dbName });
  openRepos.push(repository);

  const playAgitationStart = vi.fn();
  const playAgitationEnd = vi.fn();
  const playStepComplete = vi.fn();
  const vibrate = vi.fn();
  const setMuted = vi.fn((next: boolean) => {
    muted = next;
  });
  const downloadJson = vi.fn();

  const clock: ClockPort = {
    nowMs: () => currentMs,
    nowIso: () => new Date(currentMs).toISOString(),
    currentLocalYear: () => new Date(currentMs).getFullYear(),
  };

  const audioAlert: AudioAlertPort = {
    playAgitationStart,
    playAgitationEnd,
    playStepComplete,
    vibrate,
    setMuted,
    isMuted: () => muted,
  };

  const fileTransfer: FileTransferPort = {
    downloadJson,
    readTextFile: options?.readTextImpl ?? (async (file: File) => file.text()),
  };

  const wakeLock: WakeLockPort = {
    acquire: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };

  const deps: AppDependencies = {
    repository,
    clock,
    idGenerator: { generateId: () => `id-${++seq}` },
    audioAlert,
    fileTransfer,
    wakeLock,
  };

  return {
    deps,
    repository,
    idbFactory,
    dbName,
    advanceBy: (ms: number) => {
      currentMs += ms;
    },
    setNowMs: (ms: number) => {
      currentMs = ms;
    },
    spies: {
      playAgitationStart,
      playAgitationEnd,
      playStepComplete,
      vibrate,
      setMuted,
      downloadJson,
    },
  };
}

function makeAnalogSetup(seed: CameraStudioDataset) {
  const f35 = seed.negativeFormats.find((f) => f.id === 'seed-format-35mm-ff')!;
  const f120_66 = seed.negativeFormats.find((f) => f.id === 'seed-format-120-66')!;
  const f4x5 = seed.negativeFormats.find((f) => f.id === 'seed-format-lf-4x5')!;
  const fDigital = seed.negativeFormats.find(
    (f) => f.id === 'seed-format-digital-apsc',
  )!;
  const nikonF = seed.lensMounts.find((m) => m.id === 'seed-mount-nikon-f')!;
  const canonFd = seed.lensMounts.find((m) => m.id === 'seed-mount-canon-fd')!;
  const hasselbladV = seed.lensMounts.find(
    (m) => m.id === 'seed-mount-hasselblad-v',
  )!;
  const fujiX = seed.lensMounts.find((m) => m.id === 'seed-mount-fujifilm-x')!;
  const copal = seed.lensMounts.find(
    (m) => m.id === 'seed-mount-copal-lensboard',
  )!;
  const procBw = seed.devProcesses.find((p) => p.id === 'seed-proc-bw')!;
  const procC41 = seed.devProcesses.find((p) => p.id === 'seed-proc-c41')!;
  const formulaD76 = seed.devFormulas.find(
    (f) => f.id === 'seed-formula-d76-11',
  )!;
  const trix = seed.filmStocks.find(
    (s) => s.id === 'seed-stock-kodak-trix-400',
  )!;
  const fp4 = seed.filmStocks.find((s) => s.id === 'seed-stock-ilford-fp4-125')!;
  const provia = seed.filmStocks.find(
    (s) => s.id === 'seed-stock-fuji-provia-100f',
  )!;

  const fm2 = createCameraBody(
    'body-fm2',
    {
      brand: 'Nikon',
      model: 'FM2n',
      nickname: 'FM2n',
      serialNumber: 'SN-1',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [f35.id],
      interchangeableLens: true,
      mountId: nikonF.id,
      fixedLens: null,
      notes: '',
    },
    { formats: seed.negativeFormats, mounts: seed.lensMounts },
    BASE_ISO,
  );

  const hassy = createCameraBody(
    'body-hassy',
    {
      brand: 'Hasselblad',
      model: '500C/M',
      nickname: 'Hassy',
      serialNumber: 'SN-2',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [f120_66.id],
      interchangeableLens: true,
      mountId: hasselbladV.id,
      fixedLens: null,
      notes: '',
    },
    { formats: seed.negativeFormats, mounts: seed.lensMounts },
    BASE_ISO,
  );

  const xa = createCameraBody(
    'body-xa',
    {
      brand: 'Olympus',
      model: 'XA',
      nickname: 'XA',
      serialNumber: '',
      cameraType: 'Point & Shoot',
      technology: 'Analógica',
      compatibleFormatIds: [f35.id],
      interchangeableLens: false,
      mountId: null,
      fixedLens: { focalLengthMm: 35, maxAperture: 2.8 },
      notes: '',
    },
    { formats: seed.negativeFormats, mounts: seed.lensMounts },
    BASE_ISO,
  );

  const lfBody = createCameraBody(
    'body-4x5',
    {
      brand: 'Chamonix',
      model: '45F-2',
      nickname: '4x5',
      serialNumber: '',
      cameraType: 'Gran Formato',
      technology: 'Analógica',
      compatibleFormatIds: [f4x5.id],
      interchangeableLens: true,
      mountId: copal.id,
      fixedLens: null,
      notes: '',
    },
    { formats: seed.negativeFormats, mounts: seed.lensMounts },
    BASE_ISO,
  );

  const xt5 = createCameraBody(
    'body-xt5',
    {
      brand: 'Fujifilm',
      model: 'X-T5',
      nickname: 'X-T5',
      serialNumber: '',
      cameraType: 'Mirrorless',
      technology: 'Digital',
      compatibleFormatIds: [fDigital.id],
      interchangeableLens: true,
      mountId: fujiX.id,
      fixedLens: null,
      notes: '',
    },
    { formats: seed.negativeFormats, mounts: seed.lensMounts },
    BASE_ISO,
  );

  const nikkor50 = createLens(
    'lens-50',
    {
      brand: 'Nikkor',
      model: '50mm f/1.4',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: nikonF.id,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const nikkor28 = createLens(
    'lens-28',
    {
      brand: 'Nikkor',
      model: '28mm f/2.8',
      focalLengthMinMm: 28,
      focalLengthMaxMm: 28,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: nikonF.id,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const nikkor135 = createLens(
    'lens-135',
    {
      brand: 'Nikkor',
      model: '135mm f/2.8',
      focalLengthMinMm: 135,
      focalLengthMaxMm: 135,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: nikonF.id,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const canon50 = createLens(
    'lens-canon-50',
    {
      brand: 'Canon',
      model: 'FD 50mm f/1.8',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.8,
      minAperture: 22,
      mountId: canonFd.id,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const planar80 = createLens(
    'lens-planar-80',
    {
      brand: 'Zeiss',
      model: 'Planar 80mm f/2.8',
      focalLengthMinMm: 80,
      focalLengthMaxMm: 80,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: hasselbladV.id,
      focusType: 'MF',
      filterDiameterMm: 60,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const schneider150 = createLens(
    'lens-schneider-150',
    {
      brand: 'Schneider',
      model: 'Symmar 150mm f/5.6',
      focalLengthMinMm: 150,
      focalLengthMaxMm: 150,
      maxAperture: 5.6,
      minAperture: 64,
      mountId: copal.id,
      focusType: 'MF',
      filterDiameterMm: 58,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const xf35 = createLens(
    'lens-xf-35',
    {
      brand: 'Fujinon',
      model: 'XF 35mm f/1.4',
      focalLengthMinMm: 35,
      focalLengthMaxMm: 35,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: fujiX.id,
      focusType: 'AF',
      filterDiameterMm: 52,
      notes: '',
    },
    { mounts: seed.lensMounts },
    BASE_ISO,
  );

  const flashType = seed.accessoryTypes.find(
    (t) => t.id === 'seed-acctyp-flash',
  )!;
  const backType = seed.accessoryTypes.find((t) => t.id === 'seed-acctyp-back')!;

  const flashSb15 = createAccessory(
    'acc-sb15',
    {
      name: 'Flash SB-15',
      accessoryTypeId: flashType.id,
      compatibleBodyIds: [fm2.id],
      notes: '',
    },
    { accessoryTypes: seed.accessoryTypes, bodies: [fm2, hassy] },
    BASE_ISO,
  );

  const magA12 = createAccessory(
    'acc-a12',
    {
      name: 'Magazine A12',
      accessoryTypeId: backType.id,
      compatibleBodyIds: [hassy.id],
      notes: '',
    },
    { accessoryTypes: seed.accessoryTypes, bodies: [fm2, hassy] },
    BASE_ISO,
  );

  return {
    f35,
    f120_66,
    f4x5,
    fDigital,
    nikonF,
    canonFd,
    procBw,
    procC41,
    formulaD76,
    trix,
    fp4,
    provia,
    fm2,
    hassy,
    xa,
    lfBody,
    xt5,
    nikkor50,
    nikkor28,
    nikkor135,
    canon50,
    planar80,
    schneider150,
    xf35,
    flashSb15,
    magA12,
    bodies: [fm2, hassy, xa, lfBody, xt5],
    lenses: [nikkor50, nikkor28, nikkor135, canon50, planar80, schneider150, xf35],
    accessories: [flashSb15, magA12],
  };
}

function percentile95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx] ?? 0;
}

function collectSourceFiles(dir: string, exts: readonly string[]): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full, exts));
    } else if (
      exts.some((ext) => entry.name.endsWith(ext)) &&
      !entry.name.includes('.test.')
    ) {
      results.push(full);
    }
  }
  return results;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  while (openRepos.length > 0) {
    openRepos.pop()?.close();
  }
});

describe('SDD Fase 5 — Verificación 1:1 de Criterios de Aceptación (AC-001.1..AC-044.1)', () => {
  // === Módulo 1: Catálogos Maestros ===
  it('AC-001.1: precarga catálogos maestros semilla en estado Activo en primer arranque', async () => {
    const { deps, repository } = createTestDeps();
    const seeded = await repository.ensureSeeded(createSeedDataset(BASE_ISO), BASE_ISO);
    const dataset = await repository.loadDataset();

    expect(seeded).toBe(true);
    expect(dataset.negativeFormats.some((f) => f.category === '35mm')).toBe(true);
    expect(
      dataset.negativeFormats.some((f) => f.category === 'Formato Medio 120'),
    ).toBe(true);
    expect(
      dataset.negativeFormats.some((f) => f.category === 'Gran Formato'),
    ).toBe(true);
    expect(dataset.negativeFormats.some((f) => f.category === 'Digital')).toBe(true);
    expect(dataset.devProcesses.map((p) => p.name)).toEqual(
      expect.arrayContaining(['B&N', 'C-41', 'E-6', 'ECN-2']),
    );
    expect(dataset.lensMounts.length).toBeGreaterThan(0);
    expect(dataset.accessoryTypes.length).toBeGreaterThan(0);
    expect(dataset.filmManufacturers.length).toBeGreaterThan(0);
    expect(dataset.filmStocks.length).toBeGreaterThan(0);
    expect(dataset.devFormulas.length).toBeGreaterThan(0);
    expect(dataset.negativeFormats.every((f) => f.status === 'Activo')).toBe(true);
    expect(deps.audioAlert.isMuted()).toBe(false);
  });

  it('AC-001.2: no duplica datos semilla ni revierte ediciones o archivados tras reinicio', async () => {
    const env = createTestDeps();
    await env.repository.ensureSeeded(createSeedDataset(BASE_ISO), BASE_ISO);
    const initial = await env.repository.loadDataset();
    const formula = initial.devFormulas[0]!;
    const mfg = initial.filmManufacturers[0]!;

    await env.repository.commitBatch({
      devFormulas: [{ ...formula, name: 'D-76 Personalizada' }],
      filmManufacturers: [setMasterRecordStatus(mfg, 'Archivado', BASE_ISO)],
    });

    const secondRun = await env.repository.ensureSeeded(
      createSeedDataset('2026-12-29T00:00:00.000Z'),
      '2026-12-29T00:00:00.000Z',
    );
    const reloaded = await env.repository.loadDataset();

    expect(secondRun).toBe(false);
    expect(reloaded.devFormulas.length).toBe(initial.devFormulas.length);
    expect(reloaded.devFormulas.find((f) => f.id === formula.id)?.name).toBe(
      'D-76 Personalizada',
    );
    expect(reloaded.filmManufacturers.find((m) => m.id === mfg.id)?.status).toBe(
      'Archivado',
    );
  });

  it('AC-002.1: crea formato 6x12 Panorámico en Formato Medio 120 con prefijo 120 y capacidad 6', () => {
    const seed = createSeedDataset(BASE_ISO);
    const created = createNegativeFormat(
      'fmt-612',
      {
        name: '6×12 Panorámico',
        category: 'Formato Medio 120',
        codePrefix: '120',
        dimensions: '56×112 mm',
        standardCapacity: 6,
      },
      seed.negativeFormats,
      BASE_ISO,
    );
    expect(created.status).toBe('Activo');
    expect(created.codePrefix).toBe('120');
    expect(created.standardCapacity).toBe(6);
  });

  it('AC-002.2: editar prefijo de formato 4x5 a 45 preserva código emitido y aplica a altas futuras', () => {
    const seed = createSeedDataset(BASE_ISO);
    const f4x5 = seed.negativeFormats.find((f) => f.id === 'seed-format-lf-4x5')!;
    const fp4 = seed.filmStocks.find((s) => s.id === 'seed-stock-ilford-fp4-125')!;

    const first = createFilmRoll(
      'roll-1',
      {
        filmStockId: fp4.id,
        formatId: f4x5.id,
        expectedExposures: 1,
        plannedEffectiveIso: 125,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    expect(first.roll.code).toBe('4X5-2026-001');

    const updatedFormat = updateNegativeFormat(
      f4x5,
      {
        name: f4x5.name,
        category: f4x5.category,
        codePrefix: '45',
        dimensions: f4x5.dimensions,
        standardCapacity: 1,
      },
      seed.negativeFormats,
      BASE_ISO,
    );
    const nextFormats = seed.negativeFormats.map((f) =>
      f.id === f4x5.id ? updatedFormat : f,
    );
    const second = createFilmRoll(
      'roll-2',
      {
        filmStockId: fp4.id,
        formatId: updatedFormat.id,
        expectedExposures: 1,
        plannedEffectiveIso: 125,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: nextFormats,
        sequences: [first.updatedSequence],
        year: 2026,
      },
      BASE_ISO,
    );

    expect(first.roll.code).toBe('4X5-2026-001');
    expect(second.roll.code).toBe('45-2026-001');
  });

  it('AC-003.1: rechaza crear Montura duplicada insensible a mayúsculas entre activos', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createLensMount(
        'm-dup',
        { name: 'nikon f', notesOrDescription: '' },
        seed.lensMounts,
        BASE_ISO,
      ),
    ).toThrow(DuplicateNameError);
  });

  it('AC-004.1: crea Tipo de Película Ilford Delta 3200 para 35mm y Formato Medio 120', () => {
    const seed = createSeedDataset(BASE_ISO);
    const stock = createFilmStock(
      'stock-delta3200',
      {
        name: 'Ilford Delta 3200',
        manufacturerId: 'seed-mfg-ilford',
        nominalIso: 3200,
        recommendedProcessId: 'seed-proc-bw',
        availableCategories: ['35mm', 'Formato Medio 120'],
        notes: '',
      },
      {
        existingStocks: seed.filmStocks,
        manufacturers: seed.filmManufacturers,
        processes: seed.devProcesses,
      },
      BASE_ISO,
    );
    expect(stock.nominalIso).toBe(3200);
    expect(stock.availableCategories).toEqual(['35mm', 'Formato Medio 120']);
  });

  it('AC-004.2: rechaza Tipo de Película con ISO 0 o categoría Digital', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createFilmStock(
        'stock-bad-iso',
        {
          name: 'Mala ISO',
          manufacturerId: 'seed-mfg-ilford',
          nominalIso: 0,
          recommendedProcessId: 'seed-proc-bw',
          availableCategories: ['35mm'],
          notes: '',
        },
        {
          existingStocks: seed.filmStocks,
          manufacturers: seed.filmManufacturers,
          processes: seed.devProcesses,
        },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createFilmStock(
        'stock-bad-cat',
        {
          name: 'Mala Cat',
          manufacturerId: 'seed-mfg-ilford',
          nominalIso: 400,
          recommendedProcessId: 'seed-proc-bw',
          availableCategories: [
            'Digital' as unknown as '35mm',
          ],
          notes: '',
        },
        {
          existingStocks: seed.filmStocks,
          manufacturers: seed.filmManufacturers,
          processes: seed.devProcesses,
        },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-005.1: crea fórmula casera Caffenol-C-M con 4 pasos y agitación estructurada', () => {
    const seed = createSeedDataset(BASE_ISO);
    const formula = createDevFormula(
      'formula-caffenol',
      {
        name: 'Caffenol-C-M',
        processId: 'seed-proc-bw',
        preparationNotes: 'Café soluble, carbonato y vitamina C',
        baseDilution: '1+0',
        targetTempC: 20,
        steps: [
          {
            name: 'Revelado',
            durationSeconds: 720,
            agitationNotes: '30 s iniciales, 10 s cada minuto',
            agitationConfig: {
              initialSeconds: 30,
              intervalSeconds: 60,
              durationSeconds: 10,
            },
          },
          {
            name: 'Paro',
            durationSeconds: 60,
            agitationNotes: 'Continua',
            agitationConfig: null,
          },
          {
            name: 'Fijado',
            durationSeconds: 300,
            agitationNotes: '10 s cada minuto',
            agitationConfig: null,
          },
          {
            name: 'Lavado',
            durationSeconds: 600,
            agitationNotes: 'Agua corriente',
            agitationConfig: null,
          },
        ],
      },
      ['s1', 's2', 's3', 's4'],
      { existingFormulas: seed.devFormulas, processes: seed.devProcesses },
      BASE_ISO,
    );
    expect(formula.steps).toHaveLength(4);
    expect(formula.steps[0]?.agitationConfig).toEqual({
      initialSeconds: 30,
      intervalSeconds: 60,
      durationSeconds: 10,
    });
  });

  it('AC-005.2: rechaza fórmula sin pasos o con paso de duración 0 segundos', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createDevFormula(
        'f-empty',
        {
          name: 'Vacía',
          processId: 'seed-proc-bw',
          preparationNotes: '',
          baseDilution: '1+1',
          targetTempC: 20,
          steps: [],
        },
        [],
        { existingFormulas: seed.devFormulas, processes: seed.devProcesses },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      createDevFormula(
        'f-zero',
        {
          name: 'Cero',
          processId: 'seed-proc-bw',
          preparationNotes: '',
          baseDilution: '1+1',
          targetTempC: 20,
          steps: [
            {
              name: 'Paso cero',
              durationSeconds: 0,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
        },
        ['s1'],
        { existingFormulas: seed.devFormulas, processes: seed.devProcesses },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-006.1: archivar Montura M42 la oculta de selectores nuevos y conserva historial', () => {
    const seed = createSeedDataset(BASE_ISO);
    const m42 = seed.lensMounts.find((m) => m.id === 'seed-mount-m42')!;
    const archivedM42 = setMasterRecordStatus(m42, 'Archivado', BASE_ISO);
    expect(archivedM42.status).toBe('Archivado');
    expect(
      seed.lensMounts
        .map((m) => (m.id === m42.id ? archivedM42 : m))
        .filter((m) => m.status === 'Activo')
        .some((m) => m.id === m42.id),
    ).toBe(false);
    expect(() =>
      createLens(
        'lens-new-m42',
        {
          brand: 'Pentax',
          model: 'Takumar 50mm',
          focalLengthMinMm: 50,
          focalLengthMaxMm: 50,
          maxAperture: 1.4,
          minAperture: 16,
          mountId: m42.id,
          focusType: 'MF',
          filterDiameterMm: 49,
          notes: '',
        },
        { mounts: [archivedM42] },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-006.2: reactivar Montura M42 archivada la devuelve a estado Activo', () => {
    const seed = createSeedDataset(BASE_ISO);
    const m42 = seed.lensMounts.find((m) => m.id === 'seed-mount-m42')!;
    const archived = setMasterRecordStatus(m42, 'Archivado', BASE_ISO);
    const reactivated = setMasterRecordStatus(archived, 'Activo', BASE_ISO);
    expect(reactivated.status).toBe('Activo');
  });

  it('AC-007.1: prohíbe borrado físico en dominio e infraestructura (sin deleteRecord)', () => {
    expect(() => forbidPhysicalDelete('Montura')).toThrow(
      PhysicalDeleteForbiddenError,
    );
    const repoProto = Object.getOwnPropertyNames(IndexedDbRepository.prototype);
    expect(repoProto.some((m) => /delete|remove/i.test(m))).toBe(false);
  });

  // === Módulo 2: Inventario de Equipo Propio ===
  it('AC-008.1: registra Cuerpo Nikon FM2n Analógica con montura Nikon F', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(s.fm2.technology).toBe('Analógica');
    expect(s.fm2.interchangeableLens).toBe(true);
    expect(s.fm2.mountId).toBe(s.nikonF.id);
    expect(s.fm2.status).toBe('Activo');
  });

  it('AC-008.2: rechaza Cuerpo Analógico con formato Digital APS-C', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createCameraBody(
        'body-bad',
        {
          brand: 'Nikon',
          model: 'Bad',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['seed-format-digital-apsc'],
          interchangeableLens: true,
          mountId: 'seed-mount-nikon-f',
          fixedLens: null,
          notes: '',
        },
        { formats: seed.negativeFormats, mounts: seed.lensMounts },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-009.1: registra cámara compacta Olympus XA de lente fijo sin montura', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(s.xa.interchangeableLens).toBe(false);
    expect(s.xa.mountId).toBeNull();
    expect(s.xa.fixedLens).toEqual({ focalLengthMm: 35, maxAperture: 2.8 });
  });

  it('AC-009.2: rechaza Cuerpo de lentes intercambiables sin montura obligatoria', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createCameraBody(
        'body-nomount',
        {
          brand: 'Nikon',
          model: 'Sin Montura',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: ['seed-format-35mm-ff'],
          interchangeableLens: true,
          mountId: null,
          fixedLens: null,
          notes: '',
        },
        { formats: seed.negativeFormats, mounts: seed.lensMounts },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-010.1: bloquea cambio de montura o tecnología en Cuerpo ya usado en un Kit', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'kit-1',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );

    expect(() =>
      updateCameraBody(
        s.fm2,
        { ...s.fm2, mountId: s.canonFd.id },
        {
          formats: seed.negativeFormats,
          mounts: seed.lensMounts,
          kits: [kit],
          sessions: [],
        },
        BASE_ISO,
      ),
    ).toThrow(StructuralEditLockedError);

    expect(() =>
      updateCameraBody(
        s.fm2,
        {
          ...s.fm2,
          technology: 'Digital',
          compatibleFormatIds: [s.fDigital.id],
        },
        {
          formats: seed.negativeFormats,
          mounts: seed.lensMounts,
          kits: [kit],
          sessions: [],
        },
        BASE_ISO,
      ),
    ).toThrow(StructuralEditLockedError);
  });

  it('AC-010.2: permite editar apodo y notas de un Cuerpo referenciado en Kits y Sesiones', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'kit-1',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );
    const updated = updateCameraBody(
      s.fm2,
      { ...s.fm2, nickname: 'Negra favorita', notes: 'Recién calibrada' },
      {
        formats: seed.negativeFormats,
        mounts: seed.lensMounts,
        kits: [kit],
        sessions: [],
      },
      BASE_ISO,
    );
    expect(updated.nickname).toBe('Negra favorita');
    expect(updated.notes).toBe('Recién calibrada');
  });

  it('AC-010.3: bloquea cambiar montura de un Lente ya referenciado en Kit o Exposición', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'kit-1',
      {
        name: 'Calle',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );
    expect(() =>
      updateLens(
        s.nikkor50,
        { ...s.nikkor50, mountId: s.canonFd.id },
        { mounts: seed.lensMounts, kits: [kit], exposures: [] },
        BASE_ISO,
      ),
    ).toThrow(StructuralEditLockedError);
  });

  it('AC-011.1: crea lente zoom Canon 24-70mm f/2.8 AF con montura Canon EF', () => {
    const seed = createSeedDataset(BASE_ISO);
    const lens = createLens(
      'lens-ef-2470',
      {
        brand: 'Canon',
        model: 'EF 24-70mm f/2.8L',
        focalLengthMinMm: 24,
        focalLengthMaxMm: 70,
        maxAperture: 2.8,
        minAperture: 22,
        mountId: 'seed-mount-canon-ef',
        focusType: 'AF',
        filterDiameterMm: 82,
        notes: '',
      },
      { mounts: seed.lensMounts },
      BASE_ISO,
    );
    expect(lens.status).toBe('Activo');
    expect(lens.focalLengthMinMm).toBe(24);
    expect(lens.focalLengthMaxMm).toBe(70);
  });

  it('AC-011.2: rechaza lente zoom con focalMin > focalMax', () => {
    const seed = createSeedDataset(BASE_ISO);
    expect(() =>
      createLens(
        'lens-bad-zoom',
        {
          brand: 'Canon',
          model: 'Bad',
          focalLengthMinMm: 70,
          focalLengthMaxMm: 24,
          maxAperture: 2.8,
          minAperture: null,
          mountId: 'seed-mount-canon-ef',
          focusType: 'AF',
          filterDiameterMm: null,
          notes: '',
        },
        { mounts: seed.lensMounts },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-012.1: crea Accesorio Magazine A12 compatible únicamente con Hasselblad 500C/M', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(s.magA12.compatibleBodyIds).toEqual([s.hassy.id]);
    expect(s.magA12.compatibleBodyIds).not.toContain(s.fm2.id);
  });

  it('AC-013.1: archivar y reactivar Lente actualiza visibilidad en filtros y selectores nuevos', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const archived = setMasterRecordStatus(s.nikkor28, 'Archivado', BASE_ISO);
    const dataset: CameraStudioDataset = {
      ...seed,
      lenses: [s.nikkor50, archived],
    };

    expect(
      selectFilteredGear(dataset, { status: 'Activo' }).lenses.map((l) => l.id),
    ).toEqual([s.nikkor50.id]);
    expect(
      selectFilteredGear(dataset, { status: 'Archivado' }).lenses.map(
        (l) => l.id,
      ),
    ).toEqual([s.nikkor28.id]);

    const reactivated = setMasterRecordStatus(archived, 'Activo', BASE_ISO);
    expect(reactivated.status).toBe('Activo');
  });

  // === Módulo 3: Gestión de Kits ===
  it('AC-014.1: crea Kit Calle 35mm con cuerpo, lente por defecto, adicional y accesorio compatible', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'kit-calle',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [s.nikkor28.id],
        accessoryIds: [s.flashSb15.id],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );
    expect(kit.status).toBe('Activo');
    expect(kit.defaultLensId).toBe(s.nikkor50.id);
    expect(kit.additionalLensIds).toEqual([s.nikkor28.id]);
    expect(kit.accessoryIds).toEqual([s.flashSb15.id]);
  });

  it('AC-015.1: rechaza agregar lente Canon FD en Kit con cuerpo Nikon F', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(() =>
      createKit(
        'kit-bad-mount',
        {
          name: 'Incompatible',
          bodyId: s.fm2.id,
          defaultLensId: s.canon50.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
        BASE_ISO,
      ),
    ).toThrow(KitCompatibilityError);
  });

  it('AC-015.2: impide lentes externos en cuerpo de lente fijo Olympus XA y permite Kit sin lentes', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(() =>
      createKit(
        'kit-xa-bad',
        {
          name: 'XA malo',
          bodyId: s.xa.id,
          defaultLensId: s.nikkor50.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
        BASE_ISO,
      ),
    ).toThrow(KitCompatibilityError);

    const validFixed = createKit(
      'kit-xa-ok',
      {
        name: 'XA Ligero',
        bodyId: s.xa.id,
        defaultLensId: null,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );
    expect(validFixed.defaultLensId).toBeNull();
  });

  it('AC-015.3: rechaza Kit con cuerpo intercambiable sin lente por defecto', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(() =>
      createKit(
        'kit-nolens',
        {
          name: 'Sin Lente',
          bodyId: s.fm2.id,
          defaultLensId: null,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
        BASE_ISO,
      ),
    ).toThrow(KitCompatibilityError);
  });

  it('AC-016.1: rechaza agregar Magazine A12 a un Kit con Nikon FM2n', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    expect(() =>
      createKit(
        'kit-bad-acc',
        {
          name: 'Acc incompatible',
          bodyId: s.fm2.id,
          defaultLensId: s.nikkor50.id,
          additionalLensIds: [],
          accessoryIds: [s.magA12.id],
          notes: '',
        },
        { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
        BASE_ISO,
      ),
    ).toThrow(KitCompatibilityError);
  });

  it('AC-017.1: bloquea retirar lente 28mm en uso en sesión En curso o cambiar cuerpo del Kit', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'kit-1',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [s.nikkor28.id],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: s.accessories },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      'sess-1',
      {
        title: 'En curso',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const { exposure } = createExposure(
      'exp-1',
      session,
      {
        lensId: s.nikkor28.id,
        effectiveIso: 400,
        shutterSpeed: '1/250',
        aperture: 'f/8',
        exposureCompensation: '',
        filter: '',
        notes: '',
      },
      { kit, body: s.fm2, roll: updatedRoll, existingExposures: [] },
      BASE_ISO,
    );

    expect(() =>
      updateKit(
        kit,
        {
          name: kit.name,
          bodyId: kit.bodyId,
          defaultLensId: s.nikkor50.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        {
          bodies: s.bodies,
          lenses: s.lenses,
          accessories: s.accessories,
          sessions: [session],
          exposures: [exposure],
        },
        BASE_ISO,
      ),
    ).toThrow(StructuralEditLockedError);

    expect(() =>
      updateKit(
        kit,
        {
          name: kit.name,
          bodyId: s.hassy.id,
          defaultLensId: s.planar80.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        {
          bodies: s.bodies,
          lenses: s.lenses,
          accessories: s.accessories,
          sessions: [session],
          exposures: [exposure],
        },
        BASE_ISO,
      ),
    ).toThrow(StructuralEditLockedError);
  });

  it('AC-017.2: permite agregar nuevo lente compatible 105mm a Kit con sesión Finalizada', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const lens105 = createLens(
      'lens-105',
      {
        brand: 'Nikkor',
        model: '105mm f/2.5',
        focalLengthMinMm: 105,
        focalLengthMaxMm: 105,
        maxAperture: 2.5,
        minAperture: 32,
        mountId: s.nikonF.id,
        focusType: 'MF',
        filterDiameterMm: 52,
        notes: '',
      },
      { mounts: seed.lensMounts },
      BASE_ISO,
    );
    const kit = createKit(
      'kit-1',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: [...s.lenses, lens105], accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      'sess-1',
      {
        title: 'Pasada',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const finished = finishPhotoSession(session, updatedRoll, BASE_ISO);
    const updatedKit = updateKit(
      kit,
      {
        name: kit.name,
        bodyId: kit.bodyId,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [lens105.id],
        accessoryIds: [],
        notes: '',
      },
      {
        bodies: s.bodies,
        lenses: [...s.lenses, lens105],
        accessories: [],
        sessions: [finished.session],
        exposures: [],
      },
      BASE_ISO,
    );
    expect(updatedKit.additionalLensIds).toEqual([lens105.id]);
    expect(finished.session.status).toBe('Finalizada');
  });

  it('AC-018.1: crear Kit al vuelo en SessionStartModal preserva título y preselecciona el nuevo Kit', async () => {
    const env = createTestDeps();
    await useCameraStudioStore.getState().initialize(env.deps);
    const store = useCameraStudioStore.getState();

    const f35 = store.dataset.negativeFormats.find(
      (f) => f.id === 'seed-format-35mm-ff',
    )!;
    const nikonF = store.dataset.lensMounts.find(
      (m) => m.id === 'seed-mount-nikon-f',
    )!;

    const bodyRes = await store.saveCameraBody({
      brand: 'Nikon',
      model: 'FM2n',
      nickname: '',
      serialNumber: '',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [f35.id],
      interchangeableLens: true,
      mountId: nikonF.id,
      fixedLens: null,
      notes: '',
    });
    const lensRes = await store.saveLens({
      brand: 'Nikkor',
      model: '50mm f/1.4',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: nikonF.id,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    await store.saveKit({
      name: 'Kit Existente',
      bodyId: bodyRes.record.id,
      defaultLensId: lensRes.record.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });

    render(
      createElement(SessionStartModal, {
        open: true,
        onClose: () => undefined,
      }),
    );

    const titleInput = screen.getByLabelText(/Título de la sesión/i) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'Sesión Preservada' } });

    fireEvent.click(screen.getByRole('button', { name: /Crear kit al vuelo/i }));
    fireEvent.change(screen.getByLabelText(/Nombre del kit/i), {
      target: { value: 'Kit Al Vuelo QA' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Guardar y seleccionar kit/i }),
    );

    await waitFor(() => {
      const createdKit = useCameraStudioStore
        .getState()
        .dataset.kits.find((k) => k.name === 'Kit Al Vuelo QA');
      expect(createdKit).toBeDefined();
      const kitSelect = screen.getByLabelText(/Kit de equipo/i) as HTMLSelectElement;
      expect(kitSelect.value).toBe(createdKit!.id);
    });

    // Verifica que el bug original de reset no borre el título
    expect(titleInput.value).toBe('Sesión Preservada');
  });

  // === Módulo 4: Rollos y Placas ===
  it('AC-019.1: crea Rollo Kodak Tri-X 400 en 35mm con código 35-2026-001 y estado En Stock', () => {
    const seed = createSeedDataset(BASE_ISO);
    const { roll } = createFilmRoll(
      'r-trix',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    expect(roll.code).toBe('35-2026-001');
    expect(roll.modality).toBe('Rollo');
    expect(roll.plannedEffectiveIso).toBe(400);
    expect(roll.status).toBe('En Stock');
  });

  it('AC-019.2: crea Placa/Chasis 4x5 con código 4X5-2026-001 y fuerza expectedExposures = 1', () => {
    const seed = createSeedDataset(BASE_ISO);
    const { roll } = createFilmRoll(
      'r-4x5',
      {
        filmStockId: 'seed-stock-ilford-fp4-125',
        formatId: 'seed-format-lf-4x5',
        expectedExposures: 10,
        plannedEffectiveIso: 125,
        holderLabel: 'Chasis #3 - Lado A',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    expect(roll.code).toBe('4X5-2026-001');
    expect(roll.modality).toBe('Placa/Chasis');
    expect(roll.expectedExposures).toBe(1);
    expect(roll.holderLabel).toBe('Chasis #3 - Lado A');
    expect(roll.status).toBe('En Stock');
  });

  it('AC-020.1: no reutiliza códigos archivados y mantiene secuencias independientes por prefijo y año', () => {
    const r35 = allocateNextRollCode('35', 2026, [
      { key: '35:2026', prefix: '35', year: 2026, lastNumber: 2 },
    ]);
    const r120 = allocateNextRollCode('120', 2026, [r35.updatedSequence]);
    expect(r35.code).toBe('35-2026-003');
    expect(r120.code).toBe('120-2026-001');
  });

  it('AC-020.2: asigna 35-2026-1000 tras consecutivo 999 sin truncar dígitos', () => {
    const res = allocateNextRollCode('35', 2026, [
      { key: '35:2026', prefix: '35', year: 2026, lastNumber: 999 },
    ]);
    expect(res.code).toBe('35-2026-1000');
  });

  it('AC-021.1: rechaza transiciones inválidas desde Expuesto (Por revelar)', () => {
    expect(isValidFilmRollTransition('Expuesto (Por revelar)', 'En Stock')).toBe(
      false,
    );
    expect(isValidFilmRollTransition('Expuesto (Por revelar)', 'Cargado')).toBe(
      false,
    );
    expect(isValidFilmRollTransition('Expuesto (Por revelar)', 'Archivado')).toBe(
      false,
    );
    expect(() =>
      assertValidFilmRollTransition('Expuesto (Por revelar)', 'Archivado'),
    ).toThrow(InvalidStateTransitionError);
  });

  it('AC-022.1: rechaza asociar un rollo ya Cargado en una segunda Sesión Analógica', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'Kit',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const first = startPhotoSession(
      'sess-a',
      {
        title: 'A',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    expect(() =>
      startPhotoSession(
        'sess-b',
        {
          title: 'B',
          kitId: kit.id,
          filmRollId: first.updatedRoll!.id,
          frameFormatId: s.f35.id,
          location: '',
          notes: '',
        },
        {
          kits: [kit],
          bodies: s.bodies,
          formats: seed.negativeFormats,
          filmRolls: [first.updatedRoll!],
        },
        BASE_ISO,
      ),
    ).toThrow(RollAssignmentError);
  });

  it('AC-023.1: archiva irreversiblemente rollo En Stock con motivo sin liberar su código', () => {
    const seed = createSeedDataset(BASE_ISO);
    const { roll } = createFilmRoll(
      'r-velado',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const archived = archiveFilmRoll(roll, 'Velado al abrir empaque', BASE_ISO);
    expect(archived.status).toBe('Archivado');
    expect(archived.archiveReason).toBe('Velado al abrir empaque');
    expect(() => assertValidFilmRollTransition('Archivado', 'En Stock')).toThrow(
      InvalidStateTransitionError,
    );
  });

  it('AC-023.2: archiva rollo en estado Revelado preservando vínculos históricos', () => {
    const seed = createSeedDataset(BASE_ISO);
    const { roll } = createFilmRoll(
      'r-rev',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const revealed: FilmRoll = {
      ...roll,
      status: 'Revelado',
      sessionId: 'sess-1',
      devSessionId: 'dev-1',
    };
    const archived = archiveFilmRoll(revealed, 'Carpeta 2026', BASE_ISO);
    expect(archived.status).toBe('Archivado');
    expect(archived.sessionId).toBe('sess-1');
    expect(archived.devSessionId).toBe('dev-1');
  });

  it('AC-024.1: filtra Rollos/Placas por código 120-2026 y por estado En Stock', () => {
    const seed = createSeedDataset(BASE_ISO);
    const r1 = createFilmRoll(
      'r1',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-120-66',
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    ).roll;
    const r2 = createFilmRoll(
      'r2',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    ).roll;
    const ds: CameraStudioDataset = {
      ...seed,
      filmRolls: [{ ...r1, status: 'Revelado' }, r2],
    };

    expect(selectFilteredRolls(ds, { query: '120-2026' }).map((r) => r.id)).toEqual(
      [r1.id],
    );
    expect(selectFilteredRolls(ds, { status: 'En Stock' }).map((r) => r.id)).toEqual(
      [r2.id],
    );
  });

  // === Módulo 5: Sesiones Fotográficas y Exposiciones ===
  it('AC-025.1: prioriza sesiones En curso, luego Finalizadas recientes y oculta Archivadas', async () => {
    const env = createTestDeps();
    const store = createCameraStudioStore(env.deps);
    await store.getState().initialize(env.deps);
    expect(store.getState().activeTab).toBe('sessions');

    const seed = createSeedDataset(BASE_ISO);
    const makeSess = (
      id: string,
      status: PhotoSession['status'],
      startedAt: string,
    ): PhotoSession => ({
      id,
      title: id,
      type: 'Digital',
      kitId: 'k1',
      bodyId: 'b1',
      filmRollId: null,
      frameFormatId: null,
      location: '',
      notes: '',
      status,
      startedAt,
      finishedAt: status === 'En curso' ? null : startedAt,
      createdAt: startedAt,
      updatedAt: startedAt,
    });
    const ds: CameraStudioDataset = {
      ...seed,
      photoSessions: [
        makeSess('fin-old', 'Finalizada', '2026-01-01T00:00:00.000Z'),
        makeSess('arch-1', 'Archivada', '2026-05-01T00:00:00.000Z'),
        makeSess('run-1', 'En curso', '2026-02-01T00:00:00.000Z'),
        makeSess('fin-new', 'Finalizada', '2026-04-01T00:00:00.000Z'),
        makeSess('run-2', 'En curso', '2026-03-01T00:00:00.000Z'),
        makeSess('fin-mid', 'Finalizada', '2026-02-15T00:00:00.000Z'),
      ],
    };

    expect(selectSortedSessions(ds).map((x) => x.id)).toEqual([
      'run-2',
      'run-1',
      'fin-new',
      'fin-mid',
      'fin-old',
    ]);
    expect(
      selectSortedSessions(ds, { includeArchived: true }).map((x) => x.id),
    ).toContain('arch-1');
  });

  it('AC-026.1: inicia sesión analógica 120 6x6 con transición atómica del rollo a Cargado', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k-hassy',
      {
        name: 'Hassy Kit',
        bodyId: s.hassy.id,
        defaultLensId: s.planar80.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r-120',
      {
        filmStockId: s.trix.id,
        formatId: s.f120_66.id,
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const res = startPhotoSession(
      'sess-hassy',
      {
        title: 'Cuadrado 6x6',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f120_66.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    expect(res.session.status).toBe('En curso');
    expect(res.updatedRoll?.status).toBe('Cargado');
    expect(res.updatedRoll?.expectedExposures).toBe(12);
  });

  it('AC-026.2: rechaza iniciar sesión con cuerpo 35mm y rollo Formato Medio 120', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit35 = createKit(
      'k35',
      {
        name: 'Kit 35',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r120',
      {
        filmStockId: s.trix.id,
        formatId: s.f120_66.id,
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    expect(() =>
      startPhotoSession(
        'sess-bad',
        {
          title: 'Bad',
          kitId: kit35.id,
          filmRollId: roll.id,
          frameFormatId: s.f35.id,
          location: '',
          notes: '',
        },
        {
          kits: [kit35],
          bodies: s.bodies,
          formats: seed.negativeFormats,
          filmRolls: [roll],
        },
        BASE_ISO,
      ),
    ).toThrow(ValidationError);
  });

  it('AC-027.1: sesión digital admite >100 exposiciones sin tope y nunca aparece en Revelado', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kitDig = createKit(
      'k-dig',
      {
        name: 'Kit X-T5',
        bodyId: s.xt5.id,
        defaultLensId: s.xf35.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { session } = startPhotoSession(
      'sess-dig',
      {
        title: 'Digital 105 fotos',
        kitId: kitDig.id,
        filmRollId: null,
        frameFormatId: s.fDigital.id,
        location: '',
        notes: '',
      },
      {
        kits: [kitDig],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [],
      },
      BASE_ISO,
    );

    const exps: Exposure[] = [];
    for (let i = 0; i < 105; i += 1) {
      exps.push(
        createExposure(
          `exp-d-${i}`,
          session,
          {
            lensId: null,
            effectiveIso: 800,
            shutterSpeed: '1/250',
            aperture: 'f/4',
            exposureCompensation: '',
            filter: '',
            notes: '',
          },
          { kit: kitDig, body: s.xt5, roll: null, existingExposures: exps },
          BASE_ISO,
        ).exposure,
      );
    }

    const fin = finishPhotoSession(session, null, BASE_ISO);
    const ds: CameraStudioDataset = {
      ...seed,
      photoSessions: [fin.session],
      exposures: exps,
    };
    expect(exps).toHaveLength(105);
    expect(fin.session.filmRollId).toBeNull();
    expect(selectPendingDevRolls(ds)).toEqual([]);
  });

  it('AC-027.2: rechaza iniciar sesión digital enviando un filmRollId', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kitDig = createKit(
      'k-dig',
      {
        name: 'Kit X-T5',
        bodyId: s.xt5.id,
        defaultLensId: s.xf35.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    expect(() =>
      startPhotoSession(
        'sess-dig-bad',
        {
          title: 'Bad Dig',
          kitId: kitDig.id,
          filmRollId: 'roll-123',
          frameFormatId: s.fDigital.id,
          location: '',
          notes: '',
        },
        {
          kits: [kitDig],
          bodies: s.bodies,
          formats: seed.negativeFormats,
          filmRolls: [],
        },
        BASE_ISO,
      ),
    ).toThrow(RollAssignmentError);
  });

  it('AC-028.1: permite dos sesiones analógicas simultáneas En curso con el mismo cuerpo Hasselblad', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k-h',
      {
        name: 'Hassy',
        bodyId: s.hassy.id,
        defaultLensId: s.planar80.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const r1 = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f120_66.id,
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: 'A12 #1',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const r2 = createFilmRoll(
      'r2',
      {
        filmStockId: s.trix.id,
        formatId: s.f120_66.id,
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: 'A12 #2',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [r1.updatedSequence],
        year: 2026,
      },
      BASE_ISO,
    );
    const s1 = startPhotoSession(
      's1',
      {
        title: 'Respaldo 1',
        kitId: kit.id,
        filmRollId: r1.roll.id,
        frameFormatId: s.f120_66.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [r1.roll, r2.roll],
      },
      BASE_ISO,
    );
    const s2 = startPhotoSession(
      's2',
      {
        title: 'Respaldo 2',
        kitId: kit.id,
        filmRollId: r2.roll.id,
        frameFormatId: s.f120_66.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [s1.updatedRoll!, r2.roll],
      },
      BASE_ISO,
    );
    expect(s1.session.status).toBe('En curso');
    expect(s2.session.status).toBe('En curso');
    expect(s1.updatedRoll?.status).toBe('Cargado');
    expect(s2.updatedRoll?.status).toBe('Cargado');
  });

  it('AC-029.1: exposición hereda lente por defecto del Kit y guarda fotograma #1', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'Calle 35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [s.nikkor28.id],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's1',
      {
        title: 'Calle',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const { exposure } = createExposure(
      'e1',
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
      { kit, body: s.fm2, roll: updatedRoll, existingExposures: [] },
      BASE_ISO,
    );
    expect(exposure.frameNumber).toBe(1);
    expect(exposure.lensId).toBe(s.nikkor50.id);
    expect(exposure.effectiveIso).toBe(400);
    expect(exposure.status).toBe('Activa');
  });

  it('AC-029.2: exposición en cámara de lente fijo Olympus XA permite omitir velocidad y apertura', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kitXa = createKit(
      'k-xa',
      {
        name: 'XA',
        bodyId: s.xa.id,
        defaultLensId: null,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's1',
      {
        title: 'XA',
        kitId: kitXa.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kitXa],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const { exposure } = createExposure(
      'e1',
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
      { kit: kitXa, body: s.xa, roll: updatedRoll, existingExposures: [] },
      BASE_ISO,
    );
    expect(exposure.lensId).toBeNull();
    expect(exposure.notes).toBe('Retrato ventana');
  });

  it('AC-030.1: rechaza exposición con lente 135mm que no pertenece al Kit', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'Calle',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [s.nikkor28.id],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's1',
      {
        title: 'Calle',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    expect(() =>
      createExposure(
        'e-bad',
        session,
        {
          lensId: s.nikkor135.id,
          effectiveIso: 400,
          shutterSpeed: '',
          aperture: '',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        { kit, body: s.fm2, roll: updatedRoll, existingExposures: [] },
        BASE_ISO,
      ),
    ).toThrow(ExposureRuleError);
  });

  it('AC-030.2: bloquea segunda exposición activa en placa de Gran Formato 4x5', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kitLf = createKit(
      'k-lf',
      {
        name: 'Kit 4x5',
        bodyId: s.lfBody.id,
        defaultLensId: s.schneider150.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r-lf',
      {
        filmStockId: s.fp4.id,
        formatId: s.f4x5.id,
        expectedExposures: 1,
        plannedEffectiveIso: 125,
        holderLabel: 'Chasis 1',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's-lf',
      {
        title: 'Paisaje 4x5',
        kitId: kitLf.id,
        filmRollId: roll.id,
        frameFormatId: s.f4x5.id,
        location: '',
        notes: '',
      },
      {
        kits: [kitLf],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const e1 = createExposure(
      'e1',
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
      { kit: kitLf, body: s.lfBody, roll: updatedRoll, existingExposures: [] },
      BASE_ISO,
    );
    expect(() =>
      createExposure(
        'e2',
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
        {
          kit: kitLf,
          body: s.lfBody,
          roll: updatedRoll,
          existingExposures: [e1.exposure],
        },
        BASE_ISO,
      ),
    ).toThrow(ExposureRuleError);
  });

  it('AC-030.3: advierte sin bloquear al registrar fotograma #37 en rollo de 36 exposiciones', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: '35mm',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's1',
      {
        title: 'Rollo lleno',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const existing: Exposure[] = Array.from({ length: 36 }, (_, idx) => ({
      id: `e-${idx + 1}`,
      sessionId: session.id,
      frameNumber: idx + 1,
      takenAt: BASE_ISO,
      lensId: s.nikkor50.id,
      effectiveIso: 400,
      shutterSpeed: '1/250',
      aperture: 'f/8',
      exposureCompensation: '',
      filter: '',
      notes: '',
      status: 'Activa',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const res = createExposure(
      'e-37',
      session,
      {
        lensId: null,
        effectiveIso: 400,
        shutterSpeed: '1/250',
        aperture: 'f/8',
        exposureCompensation: '',
        filter: '',
        notes: '',
      },
      { kit, body: s.fm2, roll: updatedRoll, existingExposures: existing },
      BASE_ISO,
    );
    expect(res.exceededExpectedWarning).toBe(true);
    expect(res.exposure.frameNumber).toBe(37);
  });

  it('AC-031.1: anular fotograma #2 no borra ni renumera #3 y descuenta del conteo activo', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'K',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const mk = (num: number): Exposure => ({
      id: `e-${num}`,
      sessionId: 's1',
      frameNumber: num,
      takenAt: BASE_ISO,
      lensId: s.nikkor50.id,
      effectiveIso: 400,
      shutterSpeed: '1/125',
      aperture: 'f/4',
      exposureCompensation: '',
      filter: '',
      notes: '',
      status: 'Activa',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    });
    const e1 = mk(1);
    const e2Annulled = annulExposure(mk(2), BASE_ISO);
    const e3Edited = updateExposure(
      mk(3),
      {
        lensId: s.nikkor50.id,
        effectiveIso: 400,
        shutterSpeed: '1/500',
        aperture: 'f/8',
        exposureCompensation: '',
        filter: 'Amarillo',
        notes: 'Corregida',
      },
      { kit, body: s.fm2 },
      BASE_ISO,
    );
    const summary = selectSessionExposures(
      { ...seed, exposures: [e1, e2Annulled, e3Edited] },
      's1',
    );
    expect(summary.activeCount).toBe(2);
    expect(summary.annulledCount).toBe(1);
    expect(summary.exposures.map((e) => e.frameNumber)).toEqual([1, 2, 3]);
    expect(e2Annulled.status).toBe('Anulada');
    expect(e3Edited.filter).toBe('Amarillo');
  });

  it('AC-031.2: permite exposición #2 de reemplazo en placa 4x5 tras anular exposición #1', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kitLf = createKit(
      'k-lf',
      {
        name: '4x5',
        bodyId: s.lfBody.id,
        defaultLensId: s.schneider150.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r-lf',
      {
        filmStockId: s.fp4.id,
        formatId: s.f4x5.id,
        expectedExposures: 1,
        plannedEffectiveIso: 125,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const { session, updatedRoll } = startPhotoSession(
      's-lf',
      {
        title: '4x5',
        kitId: kitLf.id,
        filmRollId: roll.id,
        frameFormatId: s.f4x5.id,
        location: '',
        notes: '',
      },
      {
        kits: [kitLf],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const e1 = createExposure(
      'e1',
      session,
      {
        lensId: null,
        effectiveIso: 125,
        shutterSpeed: '',
        aperture: '',
        exposureCompensation: '',
        filter: '',
        notes: '',
      },
      { kit: kitLf, body: s.lfBody, roll: updatedRoll, existingExposures: [] },
      BASE_ISO,
    ).exposure;
    const e1Annulled = annulExposure(e1, BASE_ISO);
    const e2 = createExposure(
      'e2',
      session,
      {
        lensId: null,
        effectiveIso: 125,
        shutterSpeed: '1/4',
        aperture: 'f/22',
        exposureCompensation: '',
        filter: '',
        notes: 'Reemplazo',
      },
      {
        kit: kitLf,
        body: s.lfBody,
        roll: updatedRoll,
        existingExposures: [e1Annulled],
      },
      BASE_ISO,
    ).exposure;
    expect(e2.frameNumber).toBe(2);
    expect(e2.status).toBe('Activa');
  });

  it('AC-032.1: finalizar sesión analógica pasa rollo a Expuesto (Por revelar) y entra a cola', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'K',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const started = startPhotoSession(
      's1',
      {
        title: 'S1',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const finished = finishPhotoSession(
      started.session,
      started.updatedRoll,
      BASE_ISO,
    );
    expect(finished.session.status).toBe('Finalizada');
    expect(finished.session.finishedAt).toBe(BASE_ISO);
    expect(finished.updatedRoll?.status).toBe('Expuesto (Por revelar)');
    expect(
      selectPendingDevRolls({ ...seed, filmRolls: [finished.updatedRoll!] }).map(
        (r) => r.id,
      ),
    ).toEqual([roll.id]);
  });

  it('AC-032.2: permite finalizar sesión analógica con 0 exposiciones registradas', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const kit = createKit(
      'k1',
      {
        name: 'K',
        bodyId: s.fm2.id,
        defaultLensId: s.nikkor50.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: s.bodies, lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const { roll } = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f35.id,
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const started = startPhotoSession(
      's1',
      {
        title: 'Vacía',
        kitId: kit.id,
        filmRollId: roll.id,
        frameFormatId: s.f35.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: s.bodies,
        formats: seed.negativeFormats,
        filmRolls: [roll],
      },
      BASE_ISO,
    );
    const finished = finishPhotoSession(
      started.session,
      started.updatedRoll,
      BASE_ISO,
    );
    expect(finished.session.status).toBe('Finalizada');
    expect(finished.updatedRoll?.status).toBe('Expuesto (Por revelar)');
  });

  it('AC-033.1: archivar sesión Finalizada oculta de lista principal sin alterar estado del rollo', () => {
    const seed = createSeedDataset(BASE_ISO);
    const sess: PhotoSession = {
      id: 's-fin',
      title: 'Finalizada',
      type: 'Analógica',
      kitId: 'k1',
      bodyId: 'b1',
      filmRollId: 'r1',
      frameFormatId: 'seed-format-35mm-ff',
      location: '',
      notes: '',
      status: 'Finalizada',
      startedAt: BASE_ISO,
      finishedAt: BASE_ISO,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };
    const archived = setPhotoSessionArchiveState(sess, true, BASE_ISO);
    expect(archived.status).toBe('Archivada');
    expect(selectSortedSessions({ ...seed, photoSessions: [archived] })).toEqual(
      [],
    );
    expect(
      selectSortedSessions(
        { ...seed, photoSessions: [archived] },
        { includeArchived: true },
      ).map((x) => x.id),
    ).toEqual(['s-fin']);
  });

  // === Módulo 6: Revelado Casero y Temporizador Interactivo ===
  it('AC-034.1: cola de Revelado incluye solo rollos Expuesto (Por revelar)', () => {
    const seed = createSeedDataset(BASE_ISO);
    const mk = (id: string, code: string, status: FilmRoll['status']): FilmRoll => ({
      id,
      code,
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      formatCategory: '35mm',
      modality: 'Rollo',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      status,
      sessionId: null,
      devSessionId: null,
      archiveReason: '',
      notes: '',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    });
    const ds: CameraStudioDataset = {
      ...seed,
      filmRolls: [
        mk('r1', '35-2026-001', 'Expuesto (Por revelar)'),
        mk('r2', '120-2026-001', 'Cargado'),
      ],
      photoSessions: [
        {
          id: 'dig-1',
          title: 'Digital',
          type: 'Digital',
          kitId: 'k1',
          bodyId: 'b1',
          filmRollId: null,
          frameFormatId: null,
          location: '',
          notes: '',
          status: 'Finalizada',
          startedAt: BASE_ISO,
          finishedAt: BASE_ISO,
          createdAt: BASE_ISO,
          updatedAt: BASE_ISO,
        },
      ],
    };
    expect(selectPendingDevRolls(ds).map((r) => r.code)).toEqual(['35-2026-001']);
  });

  it('AC-035.1: crea tanda multi-formato (35mm + 120) en B&N Kodak D-76 1+1 20°C push +1', () => {
    const seed = createSeedDataset(BASE_ISO);
    const r35: FilmRoll = {
      ...createFilmRoll(
        'r35',
        {
          filmStockId: 'seed-stock-kodak-trix-400',
          formatId: 'seed-format-35mm-ff',
          expectedExposures: 36,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const r120: FilmRoll = {
      ...createFilmRoll(
        'r120',
        {
          filmStockId: 'seed-stock-kodak-trix-400',
          formatId: 'seed-format-120-66',
          expectedExposures: 12,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const created = createDevSession(
      'dev-1',
      {
        mode: 'Temporizador',
        filmRollIds: [r35.id, r120.id],
        processId: 'seed-proc-bw',
        formulaId: 'seed-formula-d76-11',
        dilution: '1+1',
        actualTempC: 20,
        pushPullStops: 1,
        chemistryPrepNotes: 'Push +1 stop',
        crossProcessConfirmed: false,
        steps: [
          {
            name: 'Revelado ajustado',
            plannedDurationSeconds: 660,
            agitationNotes: '10 s cada minuto',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      },
      ['step-1'],
      {
        filmRolls: [r35, r120],
        filmStocks: seed.filmStocks,
        processes: seed.devProcesses,
        formulas: seed.devFormulas,
        existingDevSessions: [],
      },
      BASE_MS,
      BASE_ISO,
    );
    expect(created.devSession.filmRollIds).toEqual([r35.id, r120.id]);
    expect(created.devSession.pushPullStops).toBe(1);
    expect(created.devSession.steps[0]?.plannedDurationSeconds).toBe(660);
  });

  it('AC-036.1: detecta proceso cruzado E-6 en C-41 y exige confirmación explícita', () => {
    const seed = createSeedDataset(BASE_ISO);
    const e6Roll: FilmRoll = {
      ...createFilmRoll(
        'r-e6',
        {
          filmStockId: 'seed-stock-fuji-provia-100f',
          formatId: 'seed-format-35mm-ff',
          expectedExposures: 36,
          plannedEffectiveIso: 100,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const mismatched = detectCrossProcessRolls([e6Roll.id], 'seed-proc-c41', {
      filmRolls: [e6Roll],
      filmStocks: seed.filmStocks,
    });
    expect(mismatched.map((r) => r.id)).toEqual([e6Roll.id]);

    expect(() =>
      createDevSession(
        'dev-xproc',
        {
          mode: 'Temporizador',
          filmRollIds: [e6Roll.id],
          processId: 'seed-proc-c41',
          formulaId: 'seed-formula-c41-std',
          dilution: 'Stock',
          actualTempC: 38,
          pushPullStops: 0,
          chemistryPrepNotes: '',
          crossProcessConfirmed: false,
          steps: [
            {
              name: 'Revelador color',
              plannedDurationSeconds: 195,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
          resultNotes: '',
        },
        ['st-1'],
        {
          filmRolls: [e6Roll],
          filmStocks: seed.filmStocks,
          processes: seed.devProcesses,
          formulas: seed.devFormulas,
          existingDevSessions: [],
        },
        BASE_MS,
        BASE_ISO,
      ),
    ).toThrow(CrossProcessConfirmationError);

    const confirmed = createDevSession(
      'dev-xproc-ok',
      {
        mode: 'Temporizador',
        filmRollIds: [e6Roll.id],
        processId: 'seed-proc-c41',
        formulaId: 'seed-formula-c41-std',
        dilution: 'Stock',
        actualTempC: 38,
        pushPullStops: 0,
        chemistryPrepNotes: '',
        crossProcessConfirmed: true,
        steps: [
          {
            name: 'Revelador color',
            plannedDurationSeconds: 195,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      },
      ['st-1'],
      {
        filmRolls: [e6Roll],
        filmStocks: seed.filmStocks,
        processes: seed.devProcesses,
        formulas: seed.devFormulas,
        existingDevSessions: [],
      },
      BASE_MS,
      BASE_ISO,
    );
    expect(confirmed.devSession.crossProcessConfirmed).toBe(true);
  });

  it('AC-036.2: rechaza incluir un rollo que ya está en una sesión de revelado activa', () => {
    const seed = createSeedDataset(BASE_ISO);
    const roll: FilmRoll = {
      ...createFilmRoll(
        'r1',
        {
          filmStockId: 'seed-stock-kodak-trix-400',
          formatId: 'seed-format-35mm-ff',
          expectedExposures: 36,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const first = createDevSession(
      'dev-1',
      {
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
            plannedDurationSeconds: 600,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      },
      ['st-1'],
      {
        filmRolls: [roll],
        filmStocks: seed.filmStocks,
        processes: seed.devProcesses,
        formulas: seed.devFormulas,
        existingDevSessions: [],
      },
      BASE_MS,
      BASE_ISO,
    );
    const running = startDevTimer(first.devSession, BASE_MS, BASE_ISO);
    expect(() =>
      createDevSession(
        'dev-2',
        {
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
              plannedDurationSeconds: 600,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
          resultNotes: '',
        },
        ['st-2'],
        {
          filmRolls: [roll],
          filmStocks: seed.filmStocks,
          processes: seed.devProcesses,
          formulas: seed.devFormulas,
          existingDevSessions: [running],
        },
        BASE_MS,
        BASE_ISO,
      ),
    ).toThrow(RollAssignmentError);
  });

  it('AC-037.1: calcula exactamente 600 s reales excluyendo pausa de 30 s', () => {
    const base: DevSession = {
      id: 'dev-t',
      mode: 'Temporizador',
      status: 'Pausada',
      filmRollIds: ['r1'],
      processId: 'seed-proc-bw',
      formulaId: 'seed-formula-d76-11',
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          id: 'st-1',
          order: 1,
          name: 'Revelado',
          plannedDurationSeconds: 600,
          actualDurationMs: 0,
          agitationNotes: '',
          agitationConfig: null,
          status: 'Pendiente',
        },
        {
          id: 'st-2',
          order: 2,
          name: 'Paro',
          plannedDurationSeconds: 60,
          actualDurationMs: 0,
          agitationNotes: '',
          agitationConfig: null,
          status: 'Pendiente',
        },
      ],
      timerState: {
        activeStepIndex: 0,
        segmentStartedAtMs: null,
        accumulatedBeforeSegmentMs: 0,
        lastUpdatedAtMs: BASE_MS,
      },
      resultNotes: '',
      startedAt: BASE_ISO,
      completedAt: null,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };

    const s0 = startDevTimer(base, BASE_MS, BASE_ISO);
    const s1 = pauseDevTimer(s0, BASE_MS + 120_000, BASE_ISO);
    const s2 = resumeDevTimer(s1, BASE_MS + 150_000, BASE_ISO);
    const s3 = advanceDevTimerStep(s2, BASE_MS + 630_000, BASE_ISO);

    expect(s3.steps[0]?.actualDurationMs).toBe(600_000);
    expect(s3.timerState?.activeStepIndex).toBe(1);
  });

  it('AC-037.2: tras suspensión de 185 s en paso de 300 s muestra exactamente 115 s restantes', () => {
    const base: DevSession = {
      id: 'dev-bg',
      mode: 'Temporizador',
      status: 'Pausada',
      filmRollIds: ['r1'],
      processId: 'seed-proc-bw',
      formulaId: 'seed-formula-d76-11',
      dilution: '1+1',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: [
        {
          id: 'st-1',
          order: 1,
          name: 'Revelado',
          plannedDurationSeconds: 300,
          actualDurationMs: 0,
          agitationNotes: '',
          agitationConfig: null,
          status: 'Pendiente',
        },
      ],
      timerState: {
        activeStepIndex: 0,
        segmentStartedAtMs: null,
        accumulatedBeforeSegmentMs: 0,
        lastUpdatedAtMs: BASE_MS,
      },
      resultNotes: '',
      startedAt: BASE_ISO,
      completedAt: null,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };
    const running = startDevTimer(base, BASE_MS, BASE_ISO);
    const snap = computeTimerSnapshot(running, BASE_MS + 185_000);
    expect(snap.elapsedMs).toBe(185_000);
    expect(snap.remainingMs).toBe(115_000);
  });

  it('AC-038.1: dispara alerta sonora/háptica de agitación en t=0 y t=60 s y respeta Silenciar', async () => {
    const env = createTestDeps();
    await useCameraStudioStore.getState().initialize(env.deps);
    const store = useCameraStudioStore.getState();

    const formulaRes = await store.saveDevFormula({
      name: 'Fórmula Agitación QA',
      processId: 'seed-proc-bw',
      preparationNotes: '',
      baseDilution: '1+50',
      targetTempC: 20,
      steps: [
        {
          name: 'Revelado',
          durationSeconds: 300,
          agitationNotes: '30 s iniciales, 10 s cada 60 s',
          agitationConfig: {
            initialSeconds: 30,
            intervalSeconds: 60,
            durationSeconds: 10,
          },
        },
      ],
    });
    const { roll } = await store.createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const bodyRes = await store.saveCameraBody({
      brand: 'Nikon',
      model: 'FM2',
      nickname: '',
      serialNumber: '',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['seed-format-35mm-ff'],
      interchangeableLens: true,
      mountId: 'seed-mount-nikon-f',
      fixedLens: null,
      notes: '',
    });
    const lensRes = await store.saveLens({
      brand: 'Nikkor',
      model: '50mm',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: 'seed-mount-nikon-f',
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    const kitRes = await store.saveKit({
      name: 'Kit QA',
      bodyId: bodyRes.record.id,
      defaultLensId: lensRes.record.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });
    const sessRes = await store.startPhotoSession({
      title: 'S',
      kitId: kitRes.record.id,
      filmRollId: roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: '',
      notes: '',
    });
    await store.finishPhotoSession(sessRes.session.id);

    const devRes = await store.createDevSession({
      mode: 'Temporizador',
      filmRollIds: [roll.id],
      processId: 'seed-proc-bw',
      formulaId: formulaRes.record.id,
      dilution: '1+50',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: '',
      crossProcessConfirmed: false,
      steps: formulaRes.record.steps.map((st) => ({
        name: st.name,
        plannedDurationSeconds: st.durationSeconds,
        agitationNotes: st.agitationNotes,
        agitationConfig: st.agitationConfig,
      })),
      resultNotes: '',
    });

    render(
      createElement(DevTimerView, { devSessionId: devRes.devSession.id }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    });
    expect(env.spies.playAgitationStart).toHaveBeenCalledTimes(1);
    expect(env.spies.vibrate).toHaveBeenCalledWith([200, 100, 200]);

    env.advanceBy(35_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('agitation-banner').textContent).toContain('Reposo');
    });
    expect(env.spies.playAgitationEnd).toHaveBeenCalledTimes(1);

    env.advanceBy(25_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('agitation-banner').textContent).toContain(
        'Agitar ahora',
      );
    });
    expect(env.spies.playAgitationStart).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Silenciar' }));
    expect(env.spies.setMuted).toHaveBeenCalledWith(true);
    expect(useCameraStudioStore.getState().audioMuted).toBe(true);
    expect(screen.getByRole('button', { name: 'Activar sonido' })).toBeTruthy();
  });

  it('AC-039.1: recarga de aplicación recupera sesión activa en paso 2 con 135 s transcurridos reales', async () => {
    const env = createTestDeps();
    const store1 = createCameraStudioStore(env.deps);
    await store1.getState().initialize(env.deps);

    const { roll } = await store1.getState().createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const bodyRes = await store1.getState().saveCameraBody({
      brand: 'Nikon',
      model: 'FM2',
      nickname: '',
      serialNumber: '',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: ['seed-format-35mm-ff'],
      interchangeableLens: true,
      mountId: 'seed-mount-nikon-f',
      fixedLens: null,
      notes: '',
    });
    const lensRes = await store1.getState().saveLens({
      brand: 'Nikkor',
      model: '50mm',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: 'seed-mount-nikon-f',
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    const kitRes = await store1.getState().saveKit({
      name: 'Kit',
      bodyId: bodyRes.record.id,
      defaultLensId: lensRes.record.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });
    const sess = await store1.getState().startPhotoSession({
      title: 'S',
      kitId: kitRes.record.id,
      filmRollId: roll.id,
      frameFormatId: 'seed-format-35mm-ff',
      location: '',
      notes: '',
    });
    await store1.getState().finishPhotoSession(sess.session.id);

    const dev = await store1.getState().createDevSession({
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
          name: 'Prelavado',
          plannedDurationSeconds: 60,
          agitationNotes: '',
          agitationConfig: null,
        },
        {
          name: 'Revelado',
          plannedDurationSeconds: 600,
          agitationNotes: '',
          agitationConfig: null,
        },
      ],
      resultNotes: '',
    });

    await store1.getState().startDevTimer(dev.devSession.id);
    env.advanceBy(60_000);
    await store1.getState().advanceDevTimerStep(dev.devSession.id);
    env.advanceBy(90_000);

    // Simula cierre y reapertura 45 s después sobre la misma BD IndexedDB
    env.advanceBy(45_000);
    const repo2 = new IndexedDbRepository({
      idbFactory: env.idbFactory,
      dbName: env.dbName,
    });
    openRepos.push(repo2);
    const deps2: AppDependencies = { ...env.deps, repository: repo2 };
    const store2 = createCameraStudioStore(deps2);
    await store2.getState().initialize(deps2);

    const recovered = selectActiveDevSession(store2.getState().dataset);
    expect(recovered?.id).toBe(dev.devSession.id);
    const snap = computeTimerSnapshot(recovered!, env.deps.clock.nowMs());
    expect(snap.activeStepIndex).toBe(1);
    expect(snap.stepName).toBe('Revelado');
    expect(snap.elapsedMs).toBe(135_000);
    expect(recovered?.steps[0]?.actualDurationMs).toBe(60_000);
  });

  it('AC-040.1: registro Manual guarda sesión Completada y transiciona placa 4x5 a Revelado', () => {
    const seed = createSeedDataset(BASE_ISO);
    const plate: FilmRoll = {
      ...createFilmRoll(
        'r-4x5',
        {
          filmStockId: 'seed-stock-ilford-fp4-125',
          formatId: 'seed-format-lf-4x5',
          expectedExposures: 1,
          plannedEffectiveIso: 125,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const res = createDevSession(
      'dev-manual',
      {
        mode: 'Manual',
        filmRollIds: [plate.id],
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
            plannedDurationSeconds: 510,
            actualDurationSeconds: 525,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: 'Densidad correcta',
      },
      ['st-m'],
      {
        filmRolls: [plate],
        filmStocks: seed.filmStocks,
        processes: seed.devProcesses,
        formulas: seed.devFormulas,
        existingDevSessions: [],
      },
      BASE_MS,
      BASE_ISO,
    );
    expect(res.devSession.status).toBe('Completada');
    expect(res.devSession.resultNotes).toBe('Densidad correcta');
    expect(res.updatedRolls[0]?.status).toBe('Revelado');
  });

  it('AC-041.1: completar sesión de revelado transiciona atómicamente todos los rollos a Revelado', () => {
    const seed = createSeedDataset(BASE_ISO);
    const r1: FilmRoll = {
      ...createFilmRoll(
        'r1',
        {
          filmStockId: 'seed-stock-kodak-trix-400',
          formatId: 'seed-format-35mm-ff',
          expectedExposures: 36,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const r2: FilmRoll = {
      ...createFilmRoll(
        'r2',
        {
          filmStockId: 'seed-stock-kodak-trix-400',
          formatId: 'seed-format-120-66',
          expectedExposures: 12,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        {
          filmStocks: seed.filmStocks,
          formats: seed.negativeFormats,
          sequences: [],
          year: 2026,
        },
        BASE_ISO,
      ).roll,
      status: 'Expuesto (Por revelar)',
    };
    const created = createDevSession(
      'dev-batch',
      {
        mode: 'Temporizador',
        filmRollIds: [r1.id, r2.id],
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
            plannedDurationSeconds: 600,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        resultNotes: '',
      },
      ['st-1'],
      {
        filmRolls: [r1, r2],
        filmStocks: seed.filmStocks,
        processes: seed.devProcesses,
        formulas: seed.devFormulas,
        existingDevSessions: [],
      },
      BASE_MS,
      BASE_ISO,
    );
    const completed = completeDevSession(
      created.devSession,
      'Muy buen grano',
      [r1, r2],
      BASE_MS + 600_000,
      BASE_ISO,
    );
    expect(completed.devSession.status).toBe('Completada');
    expect(completed.updatedRolls.every((r) => r.status === 'Revelado')).toBe(true);
    expect(
      selectPendingDevRolls({ ...seed, filmRolls: completed.updatedRolls }),
    ).toEqual([]);
  });

  // === Módulo 7: Respaldo y Restauración JSON ===
  it('AC-042.1: exportación JSON incluye schemaVersion, exportedAt UTC, codeSequences y archivados/anulados', () => {
    const seed = createSeedDataset(BASE_ISO);
    const s = makeAnalogSetup(seed);
    const archivedBody = setMasterRecordStatus(s.fm2, 'Archivado', BASE_ISO);
    const kit = createKit(
      'k1',
      {
        name: 'K',
        bodyId: s.hassy.id,
        defaultLensId: s.planar80.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      },
      { bodies: [archivedBody, s.hassy], lenses: s.lenses, accessories: [] },
      BASE_ISO,
    );
    const r = createFilmRoll(
      'r1',
      {
        filmStockId: s.trix.id,
        formatId: s.f120_66.id,
        expectedExposures: 12,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const sess = startPhotoSession(
      's1',
      {
        title: 'S',
        kitId: kit.id,
        filmRollId: r.roll.id,
        frameFormatId: s.f120_66.id,
        location: '',
        notes: '',
      },
      {
        kits: [kit],
        bodies: [archivedBody, s.hassy],
        formats: seed.negativeFormats,
        filmRolls: [r.roll],
      },
      BASE_ISO,
    );
    const annulled = annulExposure(
      createExposure(
        'e1',
        sess.session,
        {
          lensId: null,
          effectiveIso: 400,
          shutterSpeed: '',
          aperture: '',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        {
          kit,
          body: s.hassy,
          roll: sess.updatedRoll,
          existingExposures: [],
        },
        BASE_ISO,
      ).exposure,
      BASE_ISO,
    );

    const ds: CameraStudioDataset = {
      ...seed,
      cameraBodies: [archivedBody, s.hassy],
      lenses: [s.planar80],
      kits: [kit],
      codeSequences: [r.updatedSequence],
      filmRolls: [sess.updatedRoll!],
      photoSessions: [sess.session],
      exposures: [annulled],
    };

    const backup = createBackupFile(ds, BASE_ISO);
    const json = serializeBackupFile(backup);
    const parsed = parseAndValidateBackupJson(json);

    expect(parsed.valid).toBe(true);
    expect(backup.schemaVersion).toBe(2);
    expect(backup.exportedAt.endsWith('Z')).toBe(true);
    expect(parsed.backup?.data.codeSequences).toEqual([r.updatedSequence]);
    expect(
      parsed.backup?.data.cameraBodies.find((b) => b.id === archivedBody.id)
        ?.status,
    ).toBe('Archivado');
    expect(parsed.backup?.data.exposures[0]?.status).toBe('Anulada');
  });

  it('AC-043.1: restauración atómica reemplaza base local y preserva consecutivos de código', async () => {
    const envA = createTestDeps();
    await envA.repository.ensureSeeded(createSeedDataset(BASE_ISO), BASE_ISO);
    const storeA = createCameraStudioStore(envA.deps);
    await storeA.getState().initialize(envA.deps);
    await storeA.getState().createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    const exported = storeA.getState().exportBackup();

    const envB = createTestDeps();
    const storeB = createCameraStudioStore(envB.deps);
    await storeB.getState().initialize(envB.deps);
    await storeB.getState().restoreBackup(exported.json);

    const nextRoll = await storeB.getState().createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      notes: '',
    });
    expect(nextRoll.roll.code).toBe('35-2026-002');
  });

  it('AC-043.2: cancelar confirmación en BackupView deja intactos los datos locales', async () => {
    const env = createTestDeps();
    await useCameraStudioStore.getState().initialize(env.deps);
    const store = useCameraStudioStore.getState();

    await store.createFilmRoll({
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: 'Local intacto',
      notes: '',
    });
    const emptyBackupJson = serializeBackupFile(
      createBackupFile(createSeedDataset(BASE_ISO), BASE_ISO),
    );
    const file = new File([emptyBackupJson], 'backup.json', {
      type: 'application/json',
    });

    const envWithReader = createTestDeps({
      idbFactory: env.idbFactory,
      dbName: env.dbName,
      readTextImpl: async () => emptyBackupJson,
    });
    await useCameraStudioStore.getState().initialize(envWithReader.deps);

    render(createElement(BackupView));
    const input = screen.getByLabelText(/Seleccionar archivo de respaldo JSON/i);
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Cancelar y conservar datos/i }),
      ).toBeTruthy();
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Cancelar y conservar datos/i }),
    );

    expect(useCameraStudioStore.getState().dataset.filmRolls).toHaveLength(1);
    expect(
      useCameraStudioStore.getState().dataset.filmRolls[0]?.holderLabel,
    ).toBe('Local intacto');
  });

  it('AC-044.1: rechaza respaldos corruptos, con referencias rotas, códigos duplicados o campos faltantes sin lanzar excepción', () => {
    // 1. Sintaxis corrupta
    expect(parseAndValidateBackupJson('{ invalid json').valid).toBe(false);

    // 2. Exposición con lenteId inexistente
    const seed = createSeedDataset(BASE_ISO);
    const badRef = createBackupFile(
      {
        ...seed,
        exposures: [
          {
            id: 'e-bad',
            sessionId: 'sess-missing',
            frameNumber: 1,
            takenAt: BASE_ISO,
            lensId: 'lens-missing',
            effectiveIso: 400,
            shutterSpeed: '',
            aperture: '',
            exposureCompensation: '',
            filter: '',
            notes: '',
            status: 'Activa',
            createdAt: BASE_ISO,
            updatedAt: BASE_ISO,
          },
        ],
      },
      BASE_ISO,
    );
    const badRefRes = parseAndValidateBackupJson(serializeBackupFile(badRef));
    expect(badRefRes.valid).toBe(false);
    expect(badRefRes.errors.length).toBeGreaterThan(0);

    // 3. Códigos de rollo duplicados
    const r = createFilmRoll(
      'r1',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    );
    const dupCode = createBackupFile(
      {
        ...seed,
        codeSequences: [r.updatedSequence],
        filmRolls: [r.roll, { ...r.roll, id: 'r2' }],
      },
      BASE_ISO,
    );
    const dupCodeRes = parseAndValidateBackupJson(serializeBackupFile(dupCode));
    expect(dupCodeRes.valid).toBe(false);
    expect(dupCodeRes.errors.some((e) => e.includes('duplicado'))).toBe(true);

    // 4. Objetos incompletos/corruptos (defensivo, nunca lanza TypeError)
    const malformedPayload = JSON.stringify({
      schemaVersion: 1,
      appName: 'Camera Studio',
      exportedAt: BASE_ISO,
      data: {
        ...seed,
        cameraBodies: [{ id: 'b1' }],
        accessories: [{ id: 'a1', accessoryTypeId: 'seed-acctyp-flash' }],
        kits: [{ id: 'k1', bodyId: 'b1', defaultLensId: null }],
        filmRolls: [{ id: 'r-mal', status: 'En Stock' }],
        devSessions: [{ id: 'd1', processId: 'seed-proc-bw', formulaId: 'seed-formula-d76-11' }],
      },
    });
    const malformedRes = parseAndValidateBackupJson(malformedPayload);
    expect(malformedRes.valid).toBe(false);
    expect(malformedRes.errors.length).toBeGreaterThan(0);
    expect(() => {
      throw new BackupValidationError(malformedRes.errors);
    }).toThrow(BackupValidationError);
  });
});

describe('SDD Fase 5 — Verificación de NFR-001..NFR-009 y EXC-001..EXC-007', () => {
  it('NFR-001: PWA precachea App Shell y no existen llamadas de red en src/', () => {
    const viteConfig = fs.readFileSync(
      path.join(PROJECT_ROOT, 'vite.config.ts'),
      'utf8',
    );
    expect(viteConfig).toContain('VitePWA');
    expect(viteConfig).toContain("globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}']");

    const srcFiles = collectSourceFiles(path.join(PROJECT_ROOT, 'src'), [
      '.ts',
      '.tsx',
    ]);
    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/\bfetch\s*\(/);
      expect(text, file).not.toMatch(/\bXMLHttpRequest\b/);
      expect(text, file).not.toMatch(/\bWebSocket\b/);
    }
  });

  it('NFR-002: estrés con 1,000 sesiones, 20,000 exposiciones, 500 rollos y 200 artículos de equipo (p95 <= 150 ms)', () => {
    const seed = createSeedDataset(BASE_ISO);
    const bodies: CameraBody[] = Array.from({ length: 40 }, (_, i) => ({
      id: `b-${i}`,
      brand: 'Nikon',
      model: `Body-${i}`,
      nickname: `Cam ${i}`,
      serialNumber: `SN-${i}`,
      cameraType: 'SLR',
      technology: i < 30 ? 'Analógica' : 'Digital',
      compatibleFormatIds:
        i < 30 ? ['seed-format-35mm-ff'] : ['seed-format-digital-apsc'],
      interchangeableLens: true,
      mountId: 'seed-mount-nikon-f',
      fixedLens: null,
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const lenses: Lens[] = Array.from({ length: 80 }, (_, i) => ({
      id: `l-${i}`,
      brand: 'Nikkor',
      model: `${24 + i}mm f/2.8`,
      focalLengthMinMm: 24 + i,
      focalLengthMaxMm: 24 + i,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: 'seed-mount-nikon-f',
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const accessories = Array.from({ length: 80 }, (_, i) => ({
      id: `acc-${i}`,
      name: `Accesorio ${i}`,
      accessoryTypeId: 'seed-acctyp-filter',
      compatibleBodyIds: ['b-0'],
      notes: '',
      status: 'Activo' as const,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const kits: Kit[] = Array.from({ length: 20 }, (_, i) => ({
      id: `k-${i}`,
      name: `Kit ${i}`,
      bodyId: bodies[i % bodies.length]!.id,
      defaultLensId: lenses[i % lenses.length]!.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const rolls: FilmRoll[] = Array.from({ length: 500 }, (_, i) => ({
      id: `r-${i}`,
      code: `35-2026-${String(i + 1).padStart(3, '0')}`,
      filmStockId: 'seed-stock-kodak-trix-400',
      formatId: 'seed-format-35mm-ff',
      formatCategory: '35mm',
      modality: 'Rollo',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: '',
      status:
        i < 100
          ? 'En Stock'
          : i < 200
            ? 'Cargado'
            : i < 350
              ? 'Expuesto (Por revelar)'
              : 'Revelado',
      sessionId: i < 100 ? null : `s-${i}`,
      devSessionId: null,
      archiveReason: '',
      notes: '',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const sessions: PhotoSession[] = Array.from({ length: 1000 }, (_, i) => {
      const isAnalog = i < 500;
      const startedAt = new Date(BASE_MS - i * 3_600_000).toISOString();
      return {
        id: `s-${i}`,
        title: `Sesión ${i}`,
        type: isAnalog ? 'Analógica' : 'Digital',
        kitId: kits[i % kits.length]!.id,
        bodyId: kits[i % kits.length]!.bodyId,
        filmRollId: isAnalog ? rolls[i]!.id : null,
        frameFormatId: isAnalog
          ? 'seed-format-35mm-ff'
          : 'seed-format-digital-apsc',
        location: i % 5 === 0 ? 'Centro Histórico' : 'Estudio',
        notes: '',
        status: i % 10 === 0 ? 'En curso' : 'Finalizada',
        startedAt,
        finishedAt: i % 10 === 0 ? null : startedAt,
        createdAt: startedAt,
        updatedAt: startedAt,
      };
    });
    const exposures: Exposure[] = Array.from({ length: 20_000 }, (_, i) => {
      const sessionIdx = i % 1000;
      const frameNumber = Math.floor(i / 1000) + 1;
      const kit = kits[sessionIdx % kits.length]!;
      return {
        id: `e-${i}`,
        sessionId: `s-${sessionIdx}`,
        frameNumber,
        takenAt: BASE_ISO,
        lensId: kit.defaultLensId,
        effectiveIso: 400,
        shutterSpeed: '1/250',
        aperture: 'f/5.6',
        exposureCompensation: '',
        filter: '',
        notes: '',
        status: 'Activa',
        createdAt: BASE_ISO,
        updatedAt: BASE_ISO,
      };
    });

    const largeDataset: CameraStudioDataset = {
      ...seed,
      cameraBodies: bodies,
      lenses,
      accessories,
      kits,
      codeSequences: [{ key: '35:2026', prefix: '35', year: 2026, lastNumber: 500 }],
      filmRolls: rolls,
      photoSessions: sessions,
      exposures,
    };

    const measureP95 = (fn: () => unknown): number => {
      const samples: number[] = [];
      for (let i = 0; i < 20; i += 1) {
        const start = performance.now();
        fn();
        samples.push(performance.now() - start);
      }
      return percentile95(samples);
    };

    const p95Sessions = measureP95(() =>
      selectSortedSessions(largeDataset, { query: 'centro' }),
    );
    const p95Exposures = measureP95(() =>
      selectSessionExposures(largeDataset, 's-0'),
    );
    const p95Rolls = measureP95(() =>
      selectFilteredRolls(largeDataset, { query: '35-2026-04' }),
    );
    const p95Gear = measureP95(() =>
      selectFilteredGear(largeDataset, { query: 'nikkor' }),
    );
    const p95PendingDev = measureP95(() =>
      selectPendingDevRolls(largeDataset),
    );
    const targetSession = sessions[0]!;
    const targetKit = kits[0]!;
    const targetBody = bodies[0]!;
    const targetRoll = rolls[0]!;
    const p95CreateExp = measureP95(() =>
      createExposure(
        'e-new',
        targetSession,
        {
          lensId: null,
          effectiveIso: 400,
          shutterSpeed: '1/125',
          aperture: 'f/8',
          exposureCompensation: '',
          filter: '',
          notes: '',
        },
        {
          kit: targetKit,
          body: targetBody,
          roll: targetRoll,
          existingExposures: exposures,
        },
        BASE_ISO,
      ),
    );

    console.info(
      `[NFR-002 p95 ms] sessions=${p95Sessions.toFixed(2)} exposures=${p95Exposures.toFixed(2)} rolls=${p95Rolls.toFixed(2)} gear=${p95Gear.toFixed(2)} pendingDev=${p95PendingDev.toFixed(2)} createExposure=${p95CreateExp.toFixed(2)}`,
    );

    expect(p95Sessions).toBeLessThanOrEqual(150);
    expect(p95Exposures).toBeLessThanOrEqual(150);
    expect(p95Rolls).toBeLessThanOrEqual(150);
    expect(p95Gear).toBeLessThanOrEqual(150);
    expect(p95PendingDev).toBeLessThanOrEqual(150);
    expect(p95CreateExp).toBeLessThanOrEqual(150);
  });

  it('NFR-003: deriva de 0 ms tras suspensión de 60 min y refresco <= 250 ms', () => {
    const dev: DevSession = {
      id: 'dev-60m',
      mode: 'Temporizador',
      status: 'Pausada',
      filmRollIds: ['r1'],
      processId: 'seed-proc-bw',
      formulaId: 'seed-formula-d76-11',
      dilution: '1+100',
      actualTempC: 20,
      pushPullStops: 0,
      chemistryPrepNotes: 'Stand development',
      crossProcessConfirmed: false,
      steps: [
        {
          id: 'st-1',
          order: 1,
          name: 'Stand 60m',
          plannedDurationSeconds: 3600,
          actualDurationMs: 0,
          agitationNotes: '',
          agitationConfig: {
            initialSeconds: 30,
            intervalSeconds: 1800,
            durationSeconds: 10,
          },
          status: 'Pendiente',
        },
      ],
      timerState: {
        activeStepIndex: 0,
        segmentStartedAtMs: null,
        accumulatedBeforeSegmentMs: 0,
        lastUpdatedAtMs: BASE_MS,
      },
      resultNotes: '',
      startedAt: BASE_ISO,
      completedAt: null,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };

    const running = startDevTimer(dev, BASE_MS, BASE_ISO);
    const after60m = computeTimerSnapshot(running, BASE_MS + 3_600_000);
    expect(Math.abs(after60m.elapsedMs - 3_600_000)).toBeLessThanOrEqual(1000);
    expect(after60m.remainingMs).toBe(0);
    expect(computeAgitationStatus(0, 3_600_000, dev.steps[0]!.agitationConfig).isAgitating).toBe(true);

    const timerViewSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/ui/views/DevTimerView.tsx'),
      'utf8',
    );
    const match = /TIMER_REPAINT_INTERVAL_MS\s*=\s*(\d+)/.exec(timerViewSrc);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeLessThanOrEqual(250);
  });

  it('NFR-005: commitBatch revierte todo ante violación de índice único en segundo store', async () => {
    const env = createTestDeps();
    const seed = createSeedDataset(BASE_ISO);
    await env.repository.ensureSeeded(seed, BASE_ISO);

    const r1 = createFilmRoll(
      'r1',
      {
        filmStockId: 'seed-stock-kodak-trix-400',
        formatId: 'seed-format-35mm-ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: seed.filmStocks,
        formats: seed.negativeFormats,
        sequences: [],
        year: 2026,
      },
      BASE_ISO,
    ).roll;
    await env.repository.commitBatch({ filmRolls: [r1] });

    const rDup: FilmRoll = { ...r1, id: 'r2' };
    await expect(
      env.repository.commitBatch({
        lensMounts: [
          {
            id: 'mount-should-rollback',
            name: 'Debe Revertirse',
            notes: '',
            status: 'Activo',
            createdAt: BASE_ISO,
            updatedAt: BASE_ISO,
          },
        ],
        filmRolls: [rDup],
      }),
    ).rejects.toThrow();

    const loaded = await env.repository.loadDataset();
    expect(
      loaded.lensMounts.some((m) => m.id === 'mount-should-rollback'),
    ).toBe(false);
    expect(loaded.filmRolls).toHaveLength(1);
  });

  it('NFR-006: privacidad local garantizada sin telemetría, auth ni endpoints externos', () => {
    const srcFiles = collectSourceFiles(path.join(PROJECT_ROOT, 'src'), [
      '.ts',
      '.tsx',
    ]);
    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      expect(text, file).not.toMatch(/sendBeacon|gtag|analytics|telemetry/i);
    }
  });

  it('NFR-007: exportación e importación validada JSON de 1,000 sesiones y 20,000 exposiciones en <= 3,000 ms', () => {
    const seed = createSeedDataset(BASE_ISO);
    const body: CameraBody = {
      id: 'b-0',
      brand: 'Fujifilm',
      model: 'X-T5',
      nickname: '',
      serialNumber: '',
      cameraType: 'Mirrorless',
      technology: 'Digital',
      compatibleFormatIds: ['seed-format-digital-apsc'],
      interchangeableLens: true,
      mountId: 'seed-mount-fujifilm-x',
      fixedLens: null,
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };
    const lens: Lens = {
      id: 'l-0',
      brand: 'Fujinon',
      model: '35mm',
      focalLengthMinMm: 35,
      focalLengthMaxMm: 35,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: 'seed-mount-fujifilm-x',
      focusType: 'AF',
      filterDiameterMm: 52,
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };
    const kit: Kit = {
      id: 'k-0',
      name: 'Kit',
      bodyId: body.id,
      defaultLensId: lens.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
      status: 'Activo',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    };
    const sessions: PhotoSession[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `s-${i}`,
      title: `Sesión ${i}`,
      type: 'Digital',
      kitId: kit.id,
      bodyId: body.id,
      filmRollId: null,
      frameFormatId: 'seed-format-digital-apsc',
      location: 'Ciudad',
      notes: '',
      status: 'Finalizada',
      startedAt: BASE_ISO,
      finishedAt: BASE_ISO,
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const exposures: Exposure[] = Array.from({ length: 20_000 }, (_, i) => ({
      id: `e-${i}`,
      sessionId: `s-${i % 1000}`,
      frameNumber: Math.floor(i / 1000) + 1,
      takenAt: BASE_ISO,
      lensId: lens.id,
      effectiveIso: 400,
      shutterSpeed: '1/250',
      aperture: 'f/5.6',
      exposureCompensation: '',
      filter: '',
      notes: '',
      status: 'Activa',
      createdAt: BASE_ISO,
      updatedAt: BASE_ISO,
    }));
    const large: CameraStudioDataset = {
      ...seed,
      cameraBodies: [body],
      lenses: [lens],
      kits: [kit],
      photoSessions: sessions,
      exposures,
    };

    const t0 = performance.now();
    const json = serializeBackupFile(createBackupFile(large, BASE_ISO));
    const exportMs = performance.now() - t0;

    const t1 = performance.now();
    const parsed = parseAndValidateBackupJson(json);
    const importMs = performance.now() - t1;

    console.info(
      `[NFR-007 ms] export=${exportMs.toFixed(2)} importValidate=${importMs.toFixed(2)} sizeMB=${(json.length / (1024 * 1024)).toFixed(2)}`,
    );

    expect(parsed.valid).toBe(true);
    expect(exportMs).toBeLessThanOrEqual(3000);
    expect(importMs).toBeLessThanOrEqual(3000);
  });

  it('NFR-008: interfaz declarada en español (lang=es) y errores de dominio en español', () => {
    const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
    expect(html).toContain('lang="es"');
    const err = new DuplicateNameError('Monturas', 'Nikon F');
    expect(err.message).toMatch(/Ya existe/i);
  });

  it('NFR-009: todas las marcas temporales del respaldo usan formato ISO 8601 UTC (Z)', () => {
    const seed = createSeedDataset(BASE_ISO);
    const backup = createBackupFile(seed, BASE_ISO);
    expect(backup.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(
      backup.data.negativeFormats.every((f) =>
        f.createdAt.endsWith('Z') && f.updatedAt.endsWith('Z'),
      ),
    ).toBe(true);
  });

  it('EXC-001..EXC-007: no existen APIs prohibidas ni capacidades excluidas del MVP', () => {
    const srcFiles = collectSourceFiles(path.join(PROJECT_ROOT, 'src'), [
      '.ts',
      '.tsx',
    ]);
    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/navigator\.geolocation/i);
      expect(text, file).not.toMatch(/getUserMedia/i);
      expect(text, file).not.toMatch(/accept=["']image/i);
      expect(text, file).not.toMatch(/\breciprocity\b|\breciprocidad\b/i);
      expect(text, file).not.toMatch(/\bexpiry\b|\bcaducidad\b/i);
    }
  });
});
