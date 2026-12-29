// src/application/gearUseCases.test.ts

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EntityNotFoundError,
  KitCompatibilityError,
  StructuralEditLockedError,
} from '../domain/errors';
import { createSeedDataset } from '../domain/seedData';
import type {
  CameraStudioDataset,
  Exposure,
  IsoTimestamp,
  PhotoSession,
} from '../domain/types';
import { IndexedDbRepository } from '../infrastructure/db/indexedDbRepository';
import type { AppDependencies } from './appServices';
import {
  saveAccessory,
  saveCameraBody,
  saveKit,
  saveLens,
  toggleGearOrKitStatus,
} from './gearUseCases';

const BASE_TIME: IsoTimestamp = '2026-06-01T10:00:00.000Z';
const UPDATED_TIME: IsoTimestamp = '2026-06-02T12:00:00.000Z';

let testCounter = 0;

function createTestEnv(): {
  deps: AppDependencies;
  setNowIso: (iso: IsoTimestamp) => void;
  cleanup: () => void;
} {
  testCounter += 1;
  const dbName = `camera-studio-gear-test-${testCounter}`;
  const idbFactory = new IDBFactory();
  const repository = new IndexedDbRepository({ dbName, idbFactory });

  let currentIso: IsoTimestamp = BASE_TIME;
  let idSeq = 0;

  const deps: AppDependencies = {
    repository,
    clock: {
      nowMs: () => Date.parse(currentIso),
      nowIso: () => currentIso,
      currentLocalYear: () => 2026,
    },
    idGenerator: {
      generateId: () => {
        idSeq += 1;
        return `gen-${idSeq}`;
      },
    },
    audioAlert: {
      playAgitationStart: vi.fn(),
      playAgitationEnd: vi.fn(),
      playStepComplete: vi.fn(),
      vibrate: vi.fn(),
      setMuted: vi.fn(),
      isMuted: () => false,
    },
    fileTransfer: {
      downloadJson: vi.fn(),
      readTextFile: vi.fn(),
    },
    wakeLock: {
      acquire: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
    },
  };

  return {
    deps,
    setNowIso: (iso) => {
      currentIso = iso;
    },
    cleanup: () => repository.close(),
  };
}

async function seedDataset(deps: AppDependencies): Promise<CameraStudioDataset> {
  const seed = createSeedDataset(BASE_TIME);
  await deps.repository.ensureSeeded(seed, BASE_TIME);
  return deps.repository.loadDataset();
}

function getIds(dataset: CameraStudioDataset) {
  const format35 = dataset.negativeFormats.find((f) => f.category === '35mm');
  const formatDigital = dataset.negativeFormats.find((f) => f.category === 'Digital');
  const mountNikonF = dataset.lensMounts.find((m) => m.name === 'Nikon F');
  const mountLeicaM = dataset.lensMounts.find((m) => m.name === 'Leica M');
  const accessoryType = dataset.accessoryTypes[0];

  if (!format35 || !formatDigital || !mountNikonF || !mountLeicaM || !accessoryType) {
    throw new Error('Seed data incompleto para pruebas de gearUseCases');
  }

  return {
    format35Id: format35.id,
    formatDigitalId: formatDigital.id,
    mountNikonFId: mountNikonF.id,
    mountLeicaMId: mountLeicaM.id,
    accessoryTypeId: accessoryType.id,
  };
}

describe('gearUseCases', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('crea y actualiza cuerpos intercambiables y de lente fijo (AC-008.1, AC-009.1)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const createdInterchangeable = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'FM2n',
      nickname: 'Titanio',
      serialNumber: 'N12345',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: 'Mecánica',
    });
    dataset = createdInterchangeable.dataset;
    expect(createdInterchangeable.record.status).toBe('Activo');
    expect(createdInterchangeable.record.mountId).toBe(ids.mountNikonFId);

    const createdFixed = await saveCameraBody(dataset, env.deps, {
      brand: 'Ricoh',
      model: 'GR1v',
      nickname: 'Bolsillo',
      serialNumber: 'R98765',
      cameraType: 'Point & Shoot',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: false,
      mountId: null,
      fixedLens: { focalLengthMm: 28, maxAperture: 2.8 },
      notes: 'Lente fijo',
    });
    dataset = createdFixed.dataset;
    expect(createdFixed.record.fixedLens).toEqual({ focalLengthMm: 28, maxAperture: 2.8 });

    env.setNowIso(UPDATED_TIME);
    const updatedFixed = await saveCameraBody(
      dataset,
      env.deps,
      {
        brand: 'Ricoh',
        model: 'GR1v',
        nickname: 'Calle',
        serialNumber: 'R98765',
        cameraType: 'Point & Shoot',
        technology: 'Analógica',
        compatibleFormatIds: [ids.format35Id],
        interchangeableLens: false,
        mountId: null,
        fixedLens: { focalLengthMm: 28, maxAperture: 2.8 },
        notes: 'Actualizada',
      },
      createdFixed.record.id,
    );
    expect(updatedFixed.record.nickname).toBe('Calle');
    expect(updatedFixed.record.updatedAt).toBe(UPDATED_TIME);

    const persisted = await env.deps.repository.loadDataset();
    expect(persisted.cameraBodies).toHaveLength(2);
    expect(
      persisted.cameraBodies.find((b) => b.id === createdFixed.record.id)?.nickname,
    ).toBe('Calle');
  });

  it('crea y actualiza lentes, accesorios y kits (AC-011.1, AC-012.1, AC-014.1, AC-018.1)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const bodyRes = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'F3HP',
      nickname: '',
      serialNumber: 'F3-01',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: '',
    });
    dataset = bodyRes.dataset;

    const lens1Res = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: 'Nikkor 50mm f/1.4 AI-S',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: 'Estándar',
    });
    dataset = lens1Res.dataset;

    const lens2Res = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: 'Nikkor 35mm f/2 AI-S',
      focalLengthMinMm: 35,
      focalLengthMaxMm: 35,
      maxAperture: 2,
      minAperture: 22,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: 'Angular',
    });
    dataset = lens2Res.dataset;

    const accRes = await saveAccessory(dataset, env.deps, {
      name: 'Empuñadura MD-4',
      accessoryTypeId: ids.accessoryTypeId,
      compatibleBodyIds: [bodyRes.record.id],
      notes: 'Motor',
    });
    dataset = accRes.dataset;

    const kitRes = await saveKit(dataset, env.deps, {
      name: 'Callejero F3',
      bodyId: bodyRes.record.id,
      defaultLensId: lens1Res.record.id,
      additionalLensIds: [lens2Res.record.id],
      accessoryIds: [accRes.record.id],
      notes: 'Kit principal',
    });
    dataset = kitRes.dataset;

    env.setNowIso(UPDATED_TIME);
    const accUpdated = await saveAccessory(
      dataset,
      env.deps,
      {
        name: 'Motor MD-4',
        accessoryTypeId: ids.accessoryTypeId,
        compatibleBodyIds: [bodyRes.record.id],
        notes: 'Con batería',
      },
      accRes.record.id,
    );
    dataset = accUpdated.dataset;

    const lensUpdated = await saveLens(
      dataset,
      env.deps,
      {
        brand: 'Nikon',
        model: 'Nikkor 50mm f/1.4 AI-S',
        focalLengthMinMm: 50,
        focalLengthMaxMm: 50,
        maxAperture: 1.4,
        minAperture: 16,
        mountId: ids.mountNikonFId,
        focusType: 'MF',
        filterDiameterMm: 52,
        notes: 'Revisado',
      },
      lens1Res.record.id,
    );
    dataset = lensUpdated.dataset;

    const persisted = await env.deps.repository.loadDataset();
    expect(persisted.lenses).toHaveLength(2);
    expect(persisted.lenses.find((l) => l.id === lens1Res.record.id)?.notes).toBe('Revisado');
    expect(persisted.accessories).toHaveLength(1);
    expect(persisted.accessories[0]?.name).toBe('Motor MD-4');
    expect(persisted.kits).toHaveLength(1);
    expect(persisted.kits[0]?.id).toBe(kitRes.record.id);
    expect(persisted.kits[0]?.defaultLensId).toBe(lens1Res.record.id);
  });

  it('rechaza ediciones estructurales bloqueadas en cuerpo, lente y kit sin tocar la BD (AC-010.1, AC-010.3, AC-017.1)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const body1 = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'FM2',
      nickname: '',
      serialNumber: '1',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: '',
    });
    dataset = body1.dataset;

    const body2 = await saveCameraBody(dataset, env.deps, {
      brand: 'Leica',
      model: 'M6',
      nickname: '',
      serialNumber: '2',
      cameraType: 'Rangefinder',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountLeicaMId,
      fixedLens: null,
      notes: '',
    });
    dataset = body2.dataset;

    const lens = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: '50mm f/1.8',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.8,
      minAperture: 22,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    dataset = lens.dataset;

    const kit = await saveKit(dataset, env.deps, {
      name: 'Kit Bloqueado',
      bodyId: body1.record.id,
      defaultLensId: lens.record.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });
    dataset = kit.dataset;

    const activeSession: PhotoSession = {
      id: 'sess-active-1',
      title: 'Prueba bloqueo',
      type: 'Analógica',
      kitId: kit.record.id,
      bodyId: body1.record.id,
      filmRollId: null,
      frameFormatId: ids.format35Id,
      location: 'Estudio',
      notes: '',
      status: 'En curso',
      startedAt: BASE_TIME,
      finishedAt: null,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };
    const activeExposure: Exposure = {
      id: 'exp-1',
      sessionId: activeSession.id,
      frameNumber: 1,
      takenAt: BASE_TIME,
      lensId: lens.record.id,
      effectiveIso: 400,
      shutterSpeed: '1/250',
      aperture: 'f/8',
      exposureCompensation: '0',
      filter: '',
      notes: '',
      status: 'Activa',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };
    await env.deps.repository.commitBatch({
      photoSessions: [activeSession],
      exposures: [activeExposure],
    });
    dataset = {
      ...dataset,
      photoSessions: [activeSession],
      exposures: [activeExposure],
    };

    const commitSpy = vi.spyOn(env.deps.repository, 'commitBatch');

    await expect(
      saveCameraBody(
        dataset,
        env.deps,
        {
          brand: 'Nikon',
          model: 'FM2',
          nickname: '',
          serialNumber: '1',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: [ids.format35Id],
          interchangeableLens: true,
          mountId: ids.mountLeicaMId,
          fixedLens: null,
          notes: '',
        },
        body1.record.id,
      ),
    ).rejects.toBeInstanceOf(StructuralEditLockedError);

    await expect(
      saveLens(
        dataset,
        env.deps,
        {
          brand: 'Nikon',
          model: '50mm f/1.8',
          focalLengthMinMm: 50,
          focalLengthMaxMm: 50,
          maxAperture: 1.8,
          minAperture: 22,
          mountId: ids.mountLeicaMId,
          focusType: 'MF',
          filterDiameterMm: 52,
          notes: '',
        },
        lens.record.id,
      ),
    ).rejects.toBeInstanceOf(StructuralEditLockedError);

    await expect(
      saveKit(
        dataset,
        env.deps,
        {
          name: 'Kit Bloqueado',
          bodyId: body2.record.id,
          defaultLensId: lens.record.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        kit.record.id,
      ),
    ).rejects.toBeInstanceOf(StructuralEditLockedError);

    expect(commitSpy).not.toHaveBeenCalled();
  });

  it('rechaza montura y accesorio incompatibles en Kit sin escribir en BD (AC-015.1, AC-016.1)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const body = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'FE2',
      nickname: '',
      serialNumber: 'FE-1',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: '',
    });
    dataset = body.dataset;

    const compatibleLens = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: '50mm f/1.4',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    dataset = compatibleLens.dataset;

    const wrongMountLens = await saveLens(dataset, env.deps, {
      brand: 'Leica',
      model: 'Summicron 35mm',
      focalLengthMinMm: 35,
      focalLengthMaxMm: 35,
      maxAperture: 2,
      minAperture: 16,
      mountId: ids.mountLeicaMId,
      focusType: 'MF',
      filterDiameterMm: 39,
      notes: '',
    });
    dataset = wrongMountLens.dataset;

    const incompatibleAcc = await saveAccessory(dataset, env.deps, {
      name: 'Empuñadura universal vacía',
      accessoryTypeId: ids.accessoryTypeId,
      compatibleBodyIds: [],
      notes: '',
    });
    dataset = incompatibleAcc.dataset;

    const commitSpy = vi.spyOn(env.deps.repository, 'commitBatch');

    await expect(
      saveKit(dataset, env.deps, {
        name: 'Kit Inválido Montura',
        bodyId: body.record.id,
        defaultLensId: wrongMountLens.record.id,
        additionalLensIds: [],
        accessoryIds: [],
        notes: '',
      }),
    ).rejects.toBeInstanceOf(KitCompatibilityError);

    await expect(
      saveKit(dataset, env.deps, {
        name: 'Kit Inválido Accesorio',
        bodyId: body.record.id,
        defaultLensId: compatibleLens.record.id,
        additionalLensIds: [],
        accessoryIds: [incompatibleAcc.record.id],
        notes: '',
      }),
    ).rejects.toBeInstanceOf(KitCompatibilityError);

    expect(commitSpy).not.toHaveBeenCalled();
    const persisted = await env.deps.repository.loadDataset();
    expect(persisted.kits).toHaveLength(0);
  });

  it('permite edición descriptiva en cuerpo bloqueado y agregar lente compatible en kit con sesión finalizada (AC-010.2, AC-017.2)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const body = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'F2',
      nickname: 'Viejo',
      serialNumber: 'F2-77',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: '',
    });
    dataset = body.dataset;

    const lens1 = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: '50mm f/1.4',
      focalLengthMinMm: 50,
      focalLengthMaxMm: 50,
      maxAperture: 1.4,
      minAperture: 16,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    dataset = lens1.dataset;

    const lens2 = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: '85mm f/1.8',
      focalLengthMinMm: 85,
      focalLengthMaxMm: 85,
      maxAperture: 1.8,
      minAperture: 22,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    dataset = lens2.dataset;

    const kit = await saveKit(dataset, env.deps, {
      name: 'Kit Retrato',
      bodyId: body.record.id,
      defaultLensId: lens1.record.id,
      additionalLensIds: [],
      accessoryIds: [],
      notes: '',
    });
    dataset = kit.dataset;

    const finishedSession: PhotoSession = {
      id: 'sess-fin-1',
      title: 'Sesión terminada',
      type: 'Analógica',
      kitId: kit.record.id,
      bodyId: body.record.id,
      filmRollId: null,
      frameFormatId: ids.format35Id,
      location: 'Parque',
      notes: '',
      status: 'Finalizada',
      startedAt: BASE_TIME,
      finishedAt: BASE_TIME,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };
    await env.deps.repository.commitBatch({ photoSessions: [finishedSession] });
    dataset = { ...dataset, photoSessions: [finishedSession] };

    env.setNowIso(UPDATED_TIME);
    const bodyUpdated = await saveCameraBody(
      dataset,
      env.deps,
      {
        brand: 'Nikon',
        model: 'F2',
        nickname: 'Clásico',
        serialNumber: 'F2-77',
        cameraType: 'SLR',
        technology: 'Analógica',
        compatibleFormatIds: [ids.format35Id],
        interchangeableLens: true,
        mountId: ids.mountNikonFId,
        fixedLens: null,
        notes: 'Sellos nuevos',
      },
      body.record.id,
    );
    dataset = bodyUpdated.dataset;
    expect(bodyUpdated.record.nickname).toBe('Clásico');
    expect(bodyUpdated.record.notes).toBe('Sellos nuevos');

    const kitUpdated = await saveKit(
      dataset,
      env.deps,
      {
        name: 'Kit Retrato Ampliado',
        bodyId: body.record.id,
        defaultLensId: lens1.record.id,
        additionalLensIds: [lens2.record.id],
        accessoryIds: [],
        notes: 'Con 85mm',
      },
      kit.record.id,
    );
    expect(kitUpdated.record.additionalLensIds).toEqual([lens2.record.id]);

    const persisted = await env.deps.repository.loadDataset();
    expect(persisted.kits[0]?.additionalLensIds).toEqual([lens2.record.id]);
    expect(persisted.cameraBodies[0]?.nickname).toBe('Clásico');
  });

  it('archiva y reactiva equipo y kits, y lanza EntityNotFoundError si no existe el ID (AC-013.1, REQ-018)', async () => {
    const env = createTestEnv();
    cleanups.push(env.cleanup);
    let dataset = await seedDataset(env.deps);
    const ids = getIds(dataset);

    const body = await saveCameraBody(dataset, env.deps, {
      brand: 'Nikon',
      model: 'FM3A',
      nickname: '',
      serialNumber: 'FM3A-1',
      cameraType: 'SLR',
      technology: 'Analógica',
      compatibleFormatIds: [ids.format35Id],
      interchangeableLens: true,
      mountId: ids.mountNikonFId,
      fixedLens: null,
      notes: '',
    });
    dataset = body.dataset;

    const lens = await saveLens(dataset, env.deps, {
      brand: 'Nikon',
      model: '45mm f/2.8P',
      focalLengthMinMm: 45,
      focalLengthMaxMm: 45,
      maxAperture: 2.8,
      minAperture: 22,
      mountId: ids.mountNikonFId,
      focusType: 'MF',
      filterDiameterMm: 52,
      notes: '',
    });
    dataset = lens.dataset;

    const acc = await saveAccessory(dataset, env.deps, {
      name: 'Correa',
      accessoryTypeId: ids.accessoryTypeId,
      compatibleBodyIds: [body.record.id],
      notes: '',
    });
    dataset = acc.dataset;

    const kit = await saveKit(dataset, env.deps, {
      name: 'Ligero',
      bodyId: body.record.id,
      defaultLensId: lens.record.id,
      additionalLensIds: [],
      accessoryIds: [acc.record.id],
      notes: '',
    });
    dataset = kit.dataset;

    env.setNowIso(UPDATED_TIME);
    for (const [key, id] of [
      ['cameraBodies', body.record.id],
      ['lenses', lens.record.id],
      ['accessories', acc.record.id],
      ['kits', kit.record.id],
    ] as const) {
      const archived = await toggleGearOrKitStatus(dataset, env.deps, key, id, 'Archivado');
      dataset = archived.dataset;
      expect(archived.record.status).toBe('Archivado');
      expect(archived.record.updatedAt).toBe(UPDATED_TIME);

      const reactivated = await toggleGearOrKitStatus(dataset, env.deps, key, id, 'Activo');
      dataset = reactivated.dataset;
      expect(reactivated.record.status).toBe('Activo');
    }

    await expect(
      saveCameraBody(
        dataset,
        env.deps,
        {
          brand: 'X',
          model: 'Y',
          nickname: '',
          serialNumber: '',
          cameraType: 'SLR',
          technology: 'Analógica',
          compatibleFormatIds: [ids.format35Id],
          interchangeableLens: true,
          mountId: ids.mountNikonFId,
          fixedLens: null,
          notes: '',
        },
        'missing-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      saveLens(
        dataset,
        env.deps,
        {
          brand: 'X',
          model: 'Y',
          focalLengthMinMm: 50,
          focalLengthMaxMm: 50,
          maxAperture: 2,
          minAperture: 16,
          mountId: ids.mountNikonFId,
          focusType: 'MF',
          filterDiameterMm: 52,
          notes: '',
        },
        'missing-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      saveAccessory(
        dataset,
        env.deps,
        {
          name: 'X',
          accessoryTypeId: ids.accessoryTypeId,
          compatibleBodyIds: [],
          notes: '',
        },
        'missing-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      saveKit(
        dataset,
        env.deps,
        {
          name: 'X',
          bodyId: body.record.id,
          defaultLensId: lens.record.id,
          additionalLensIds: [],
          accessoryIds: [],
          notes: '',
        },
        'missing-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      toggleGearOrKitStatus(dataset, env.deps, 'kits', 'missing-id', 'Archivado'),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });
});
