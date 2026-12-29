// src/application/gearUseCases.ts

import { setMasterRecordStatus } from '../domain/catalogRules';
import { EntityNotFoundError } from '../domain/errors';
import {
  createAccessory,
  createCameraBody,
  createLens,
  updateAccessory,
  updateCameraBody,
  updateLens,
  type AccessoryInput,
  type CameraBodyInput,
  type LensInput,
} from '../domain/gearRules';
import { createKit, updateKit, type KitInput } from '../domain/kitRules';
import type {
  Accessory,
  CameraBody,
  CameraStudioDataset,
  EntityId,
  Kit,
  Lens,
  RecordStatus,
} from '../domain/types';
import type { AppDependencies } from './appServices';

/**
 * Claves de colecciones de inventario de equipo y Kits gestionadas por este módulo.
 * @see REQ-008..REQ-018 (AC-008.1..AC-018.1)
 */
export type GearOrKitKey = 'cameraBodies' | 'lenses' | 'accessories' | 'kits';

/**
 * Resultado inmutable devuelto tras validar y persistir un registro de equipo o Kit.
 * @see REQ-008..REQ-018 (AC-008.1..AC-018.1)
 */
export interface GearSaveResult<T> {
  readonly record: T;
  readonly dataset: CameraStudioDataset;
}

const GEAR_OR_KIT_LABELS: Readonly<Record<GearOrKitKey, string>> = {
  cameraBodies: 'Cuerpo / Cámara',
  lenses: 'Lente',
  accessories: 'Accesorio',
  kits: 'Kit',
};

function upsertById<T extends { readonly id: EntityId }>(
  items: readonly T[],
  record: T,
): readonly T[] {
  const index = items.findIndex((item) => item.id === record.id);
  if (index === -1) {
    return [...items, record];
  }
  const next = items.slice();
  next[index] = record;
  return next;
}

/**
 * Crea o actualiza un Cuerpo / Cámara validando compatibilidad de formatos, tecnología,
 * especificaciones de lente y bloqueo estructural antes de persistir atómicamente.
 * @see REQ-008, REQ-009, REQ-010, REQ-013 (AC-008.1, AC-008.2, AC-009.1, AC-009.2, AC-010.1, AC-010.2, AC-013.1)
 */
export async function saveCameraBody(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: CameraBodyInput,
  existingId?: EntityId,
): Promise<GearSaveResult<CameraBody>> {
  const nowIso = deps.clock.nowIso();
  let record: CameraBody;

  if (existingId !== undefined) {
    const current = dataset.cameraBodies.find((item) => item.id === existingId);
    if (!current) {
      throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.cameraBodies, existingId);
    }
    record = updateCameraBody(
      current,
      input,
      {
        formats: dataset.negativeFormats,
        mounts: dataset.lensMounts,
        kits: dataset.kits,
        sessions: dataset.photoSessions,
      },
      nowIso,
    );
  } else {
    record = createCameraBody(
      deps.idGenerator.generateId(),
      input,
      {
        formats: dataset.negativeFormats,
        mounts: dataset.lensMounts,
      },
      nowIso,
    );
  }

  await deps.repository.commitBatch({ cameraBodies: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      cameraBodies: upsertById(dataset.cameraBodies, record),
    },
  };
}

/**
 * Crea o actualiza un Lente validando rangos focales, aperturas, montura activa
 * y bloqueo estructural antes de persistir atómicamente.
 * @see REQ-010, REQ-011, REQ-013 (AC-010.3, AC-011.1, AC-011.2, AC-013.1)
 */
export async function saveLens(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: LensInput,
  existingId?: EntityId,
): Promise<GearSaveResult<Lens>> {
  const nowIso = deps.clock.nowIso();
  let record: Lens;

  if (existingId !== undefined) {
    const current = dataset.lenses.find((item) => item.id === existingId);
    if (!current) {
      throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.lenses, existingId);
    }
    record = updateLens(
      current,
      input,
      {
        mounts: dataset.lensMounts,
        kits: dataset.kits,
        exposures: dataset.exposures,
      },
      nowIso,
    );
  } else {
    record = createLens(
      deps.idGenerator.generateId(),
      input,
      {
        mounts: dataset.lensMounts,
      },
      nowIso,
    );
  }

  await deps.repository.commitBatch({ lenses: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      lenses: upsertById(dataset.lenses, record),
    },
  };
}

/**
 * Crea o actualiza un Accesorio validando tipo de accesorio y lista explícita
 * de cuerpos compatibles antes de persistir atómicamente.
 * @see REQ-012, REQ-013 (AC-012.1, AC-013.1)
 */
export async function saveAccessory(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: AccessoryInput,
  existingId?: EntityId,
): Promise<GearSaveResult<Accessory>> {
  const nowIso = deps.clock.nowIso();
  let record: Accessory;

  if (existingId !== undefined) {
    const current = dataset.accessories.find((item) => item.id === existingId);
    if (!current) {
      throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.accessories, existingId);
    }
    record = updateAccessory(
      current,
      input,
      {
        accessoryTypes: dataset.accessoryTypes,
        bodies: dataset.cameraBodies,
      },
      nowIso,
    );
  } else {
    record = createAccessory(
      deps.idGenerator.generateId(),
      input,
      {
        accessoryTypes: dataset.accessoryTypes,
        bodies: dataset.cameraBodies,
      },
      nowIso,
    );
  }

  await deps.repository.commitBatch({ accessories: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      accessories: upsertById(dataset.accessories, record),
    },
  };
}

/**
 * Crea o actualiza un Kit validando estrictamente compatibilidad de monturas,
 * accesorios y bloqueos por historial antes de persistir atómicamente.
 * @see REQ-014, REQ-015, REQ-016, REQ-017, REQ-018 (AC-014.1, AC-015.1, AC-015.2, AC-015.3, AC-016.1, AC-017.1, AC-017.2, AC-018.1)
 */
export async function saveKit(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: KitInput,
  existingId?: EntityId,
): Promise<GearSaveResult<Kit>> {
  const nowIso = deps.clock.nowIso();
  let record: Kit;

  if (existingId !== undefined) {
    const current = dataset.kits.find((item) => item.id === existingId);
    if (!current) {
      throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.kits, existingId);
    }
    record = updateKit(
      current,
      input,
      {
        bodies: dataset.cameraBodies,
        lenses: dataset.lenses,
        accessories: dataset.accessories,
        sessions: dataset.photoSessions,
        exposures: dataset.exposures,
      },
      nowIso,
    );
  } else {
    record = createKit(
      deps.idGenerator.generateId(),
      input,
      {
        bodies: dataset.cameraBodies,
        lenses: dataset.lenses,
        accessories: dataset.accessories,
      },
      nowIso,
    );
  }

  await deps.repository.commitBatch({ kits: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      kits: upsertById(dataset.kits, record),
    },
  };
}

/**
 * Archiva o reactiva un registro de equipo o Kit (prohibido borrado físico, INV-07)
 * actualizando su estado y marca temporal de forma atómica.
 * @see REQ-008..REQ-018 (AC-013.1, AC-008.1..AC-018.1)
 */
export async function toggleGearOrKitStatus(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  key: GearOrKitKey,
  id: EntityId,
  nextStatus: RecordStatus,
): Promise<GearSaveResult<CameraBody | Lens | Accessory | Kit>> {
  const nowIso = deps.clock.nowIso();

  switch (key) {
    case 'cameraBodies': {
      const current = dataset.cameraBodies.find((item) => item.id === id);
      if (!current) {
        throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.cameraBodies, id);
      }
      const record = setMasterRecordStatus(current, nextStatus, nowIso);
      await deps.repository.commitBatch({ cameraBodies: [record] });
      return {
        record,
        dataset: {
          ...dataset,
          cameraBodies: upsertById(dataset.cameraBodies, record),
        },
      };
    }
    case 'lenses': {
      const current = dataset.lenses.find((item) => item.id === id);
      if (!current) {
        throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.lenses, id);
      }
      const record = setMasterRecordStatus(current, nextStatus, nowIso);
      await deps.repository.commitBatch({ lenses: [record] });
      return {
        record,
        dataset: {
          ...dataset,
          lenses: upsertById(dataset.lenses, record),
        },
      };
    }
    case 'accessories': {
      const current = dataset.accessories.find((item) => item.id === id);
      if (!current) {
        throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.accessories, id);
      }
      const record = setMasterRecordStatus(current, nextStatus, nowIso);
      await deps.repository.commitBatch({ accessories: [record] });
      return {
        record,
        dataset: {
          ...dataset,
          accessories: upsertById(dataset.accessories, record),
        },
      };
    }
    case 'kits': {
      const current = dataset.kits.find((item) => item.id === id);
      if (!current) {
        throw new EntityNotFoundError(GEAR_OR_KIT_LABELS.kits, id);
      }
      const record = setMasterRecordStatus(current, nextStatus, nowIso);
      await deps.repository.commitBatch({ kits: [record] });
      return {
        record,
        dataset: {
          ...dataset,
          kits: upsertById(dataset.kits, record),
        },
      };
    }
  }
}
