import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';

import { StorageTransactionError } from '../../domain/errors';
import { createEmptyDataset, createSeedDataset } from '../../domain/seedData';
import type {
  CameraStudioDataset,
  FilmRoll,
  PhotoSession,
} from '../../domain/types';
import { IndexedDbRepository } from './indexedDbRepository';

const NOW = '2026-12-29T05:00:00.000Z';
const LATER = '2026-12-29T06:00:00.000Z';

function sortById<T extends { readonly id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function makeFilmRoll(overrides: Partial<FilmRoll> = {}): FilmRoll {
  return {
    id: 'roll-1',
    code: '35-2026-001',
    filmStockId: 'seed-stock-kodak-trix-400',
    formatId: 'seed-format-35mm-ff',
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

function makePhotoSession(overrides: Partial<PhotoSession> = {}): PhotoSession {
  return {
    id: 'session-1',
    title: 'Sesión de prueba',
    type: 'Analógica',
    kitId: 'kit-1',
    bodyId: 'body-1',
    filmRollId: 'roll-1',
    frameFormatId: 'seed-format-35mm-ff',
    location: 'Centro histórico',
    notes: '',
    status: 'En curso',
    startedAt: NOW,
    finishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('IndexedDbRepository', () => {
  let repo: IndexedDbRepository | null = null;

  afterEach(() => {
    repo?.close();
    repo = null;
  });

  it('AC-001.1: ensureSeeded siembra una base vacía, devuelve true y loadDataset coincide con los datos semilla', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-seed-initial', idbFactory: factory });
    const seed = createSeedDataset(NOW);

    const wasSeeded = await repo.ensureSeeded(seed, NOW);
    const loaded = await repo.loadDataset();

    expect(wasSeeded).toBe(true);
    expect(sortById(loaded.negativeFormats)).toEqual(sortById(seed.negativeFormats));
    expect(sortById(loaded.lensMounts)).toEqual(sortById(seed.lensMounts));
    expect(sortById(loaded.accessoryTypes)).toEqual(sortById(seed.accessoryTypes));
    expect(sortById(loaded.filmManufacturers)).toEqual(sortById(seed.filmManufacturers));
    expect(sortById(loaded.filmStocks)).toEqual(sortById(seed.filmStocks));
    expect(sortById(loaded.devProcesses)).toEqual(sortById(seed.devProcesses));
    expect(sortById(loaded.devFormulas)).toEqual(sortById(seed.devFormulas));
    expect(loaded.filmRolls).toEqual([]);
    expect(loaded.photoSessions).toEqual([]);
  });

  it('AC-001.2: un segundo ensureSeeded devuelve false, no duplica registros y preserva cambios y archivados del usuario', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-seed-idempotent', idbFactory: factory });
    const seed = createSeedDataset(NOW);

    expect(await repo.ensureSeeded(seed, NOW)).toBe(true);

    const firstMount = seed.lensMounts[0];
    expect(firstMount).toBeDefined();
    if (!firstMount) {
      throw new Error('Se esperaba al menos una montura en datos semilla.');
    }

    const archivedMount = {
      ...firstMount,
      name: 'Nikon F Modificada',
      status: 'Archivado' as const,
      updatedAt: LATER,
    };

    await repo.commitBatch({ lensMounts: [archivedMount] });

    const secondRun = await repo.ensureSeeded(seed, LATER);
    const loaded = await repo.loadDataset();

    expect(secondRun).toBe(false);
    expect(loaded.lensMounts).toHaveLength(seed.lensMounts.length);
    const storedMount = loaded.lensMounts.find((m) => m.id === firstMount.id);
    expect(storedMount?.name).toBe('Nikon F Modificada');
    expect(storedMount?.status).toBe('Archivado');
  });

  it('persiste atómicamente múltiples stores en un único commitBatch', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-batch-multi', idbFactory: factory });
    await repo.ensureSeeded(createSeedDataset(NOW), NOW);

    const roll = makeFilmRoll({ id: 'roll-batch-1', code: '35-2026-001', status: 'Cargado', sessionId: 'session-batch-1' });
    const session = makePhotoSession({ id: 'session-batch-1', filmRollId: 'roll-batch-1' });

    await repo.commitBatch({
      filmRolls: [roll],
      photoSessions: [session],
    });

    const loaded = await repo.loadDataset();
    expect(loaded.filmRolls).toEqual([roll]);
    expect(loaded.photoSessions).toEqual([session]);
  });

  it('NFR-005: revierte todo el commitBatch si hay colisión única en by_code de filmRolls', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-batch-rollback', idbFactory: factory });
    await repo.ensureSeeded(createSeedDataset(NOW), NOW);

    const existingRoll = makeFilmRoll({ id: 'roll-existing', code: '35-2026-001' });
    await repo.commitBatch({ filmRolls: [existingRoll] });

    const collidingRoll = makeFilmRoll({ id: 'roll-colliding', code: '35-2026-001' });
    const sessionInSameBatch = makePhotoSession({ id: 'session-should-rollback', filmRollId: 'roll-colliding' });

    await expect(
      repo.commitBatch({
        photoSessions: [sessionInSameBatch],
        filmRolls: [collidingRoll],
      }),
    ).rejects.toBeInstanceOf(StorageTransactionError);

    const loaded = await repo.loadDataset();
    expect(loaded.filmRolls).toEqual([existingRoll]);
    expect(loaded.photoSessions).toEqual([]);
  });

  it('AC-043.1: replaceAllData reemplaza los datos previos y mantiene seedInitialized = true', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-replace-ok', idbFactory: factory });
    const seed = createSeedDataset(NOW);
    await repo.ensureSeeded(seed, NOW);

    await repo.commitBatch({
      filmRolls: [makeFilmRoll({ id: 'old-roll', code: '35-2025-099' })],
      photoSessions: [makePhotoSession({ id: 'old-session', filmRollId: 'old-roll' })],
    });

    const replacement: CameraStudioDataset = {
      ...createEmptyDataset(),
      lensMounts: seed.lensMounts.slice(0, 2),
      filmRolls: [makeFilmRoll({ id: 'new-roll', code: '120-2026-001', formatCategory: 'Formato Medio 120' })],
    };

    await repo.replaceAllData(replacement, LATER);

    const loaded = await repo.loadDataset();
    expect(loaded.filmRolls.map((r) => r.id)).toEqual(['new-roll']);
    expect(loaded.photoSessions).toEqual([]);
    expect(sortById(loaded.lensMounts)).toEqual(sortById(replacement.lensMounts));

    // Como seedInitialized se mantiene en true, ensureSeeded no debe sobreescribir el respaldo restaurado.
    expect(await repo.ensureSeeded(seed, LATER)).toBe(false);
    const afterSeedCheck = await repo.loadDataset();
    expect(sortById(afterSeedCheck.lensMounts)).toEqual(sortById(replacement.lensMounts));
  });

  it('AC-043.1 / NFR-005: revierte replaceAllData ante colisión de índice único by_code y conserva 100% de datos previos', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-replace-rollback', idbFactory: factory });
    const seed = createSeedDataset(NOW);
    await repo.ensureSeeded(seed, NOW);

    const priorRoll = makeFilmRoll({ id: 'prior-roll', code: '35-2026-010' });
    const priorSession = makePhotoSession({ id: 'prior-session', filmRollId: 'prior-roll' });
    await repo.commitBatch({
      filmRolls: [priorRoll],
      photoSessions: [priorSession],
    });

    const invalidReplacement: CameraStudioDataset = {
      ...createEmptyDataset(),
      filmRolls: [
        makeFilmRoll({ id: 'dup-a', code: '35-2026-777' }),
        makeFilmRoll({ id: 'dup-b', code: '35-2026-777' }),
      ],
    };

    await expect(
      repo.replaceAllData(invalidReplacement, LATER),
    ).rejects.toBeInstanceOf(StorageTransactionError);

    const loaded = await repo.loadDataset();
    expect(sortById(loaded.negativeFormats)).toEqual(sortById(seed.negativeFormats));
    expect(loaded.filmRolls).toEqual([priorRoll]);
    expect(loaded.photoSessions).toEqual([priorSession]);
  });

  it('AC-007.1: el prototipo de IndexedDbRepository no expone deleteRecord ni removeById', () => {
    const prototypeRecord = IndexedDbRepository.prototype as unknown as Record<string, unknown>;
    expect(prototypeRecord.deleteRecord).toBeUndefined();
    expect(prototypeRecord.removeById).toBeUndefined();
    expect(Object.getOwnPropertyNames(IndexedDbRepository.prototype)).not.toContain('deleteRecord');
    expect(Object.getOwnPropertyNames(IndexedDbRepository.prototype)).not.toContain('removeById');
  });

  it('close() y reapertura con una nueva instancia sobre el mismo IDBFactory conserva los datos persistidos', async () => {
    const factory = new IDBFactory();
    const dbName = 'test-reopen';

    const firstRepo = new IndexedDbRepository({ dbName, idbFactory: factory });
    await firstRepo.ensureSeeded(createSeedDataset(NOW), NOW);
    const savedRoll = makeFilmRoll({ id: 'reopen-roll', code: '4X5-2026-001', formatCategory: 'Gran Formato', modality: 'Placa/Chasis', expectedExposures: 1 });
    await firstRepo.commitBatch({ filmRolls: [savedRoll] });
    firstRepo.close();

    repo = new IndexedDbRepository({ dbName, idbFactory: factory });
    const loaded = await repo.loadDataset();
    expect(loaded.filmRolls).toEqual([savedRoll]);
  });

  it('commitBatch vacío es un no-op seguro', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDbRepository({ dbName: 'test-empty-batch', idbFactory: factory });
    await expect(repo.commitBatch({})).resolves.toBeUndefined();
    await expect(repo.commitBatch({ filmRolls: [], photoSessions: [] })).resolves.toBeUndefined();
  });
});
