import {
  createAccessoryType,
  createDevFormula,
  createDevProcess,
  createFilmManufacturer,
  createFilmStock,
  createLensMount,
  createNegativeFormat,
  createSupplier,
  setMasterRecordStatus,
  updateAccessoryType,
  updateDevFormula,
  updateDevProcess,
  updateFilmManufacturer,
  updateFilmStock,
  updateLensMount,
  updateNegativeFormat,
  updateSupplier,
  type DevFormulaInput,
  type FilmStockInput,
  type NegativeFormatInput,
  type SimpleCatalogInput,
  type SupplierInput,
} from '../domain/catalogRules';
import { DuplicateNameError, EntityNotFoundError } from '../domain/errors';
import type {
  AccessoryType,
  CameraStudioDataset,
  DevFormula,
  DevProcess,
  EntityId,
  FilmManufacturer,
  FilmStock,
  LensMount,
  NegativeFormat,
  RecordStatus,
  Supplier,
} from '../domain/types';
import type { WriteBatch } from '../infrastructure/ports';
import type { AppDependencies } from './appServices';

/**
 * Claves de los 8 catálogos maestros del dataset de Camera Studio.
 * @see REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-045
 */
export type MasterCatalogKey =
  | 'negativeFormats'
  | 'lensMounts'
  | 'accessoryTypes'
  | 'filmManufacturers'
  | 'filmStocks'
  | 'devProcesses'
  | 'devFormulas'
  | 'suppliers';

/**
 * Unión de todos los tipos de registro pertenecientes a los catálogos maestros.
 * @see REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-045
 */
export type MasterCatalogRecord = CameraStudioDataset[MasterCatalogKey][number];

/**
 * Resultado inmutable de una operación de guardado atómico sobre el dataset.
 * @see REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-045, NFR-005
 */
export interface SaveResult<T> {
  readonly record: T;
  readonly dataset: CameraStudioDataset;
}

const CATALOG_LABELS: Readonly<Record<MasterCatalogKey, string>> = {
  negativeFormats: 'Formatos de Negativo / Sensor',
  lensMounts: 'Monturas de Lente',
  accessoryTypes: 'Tipos de Accesorios',
  filmManufacturers: 'Fabricantes de Película',
  filmStocks: 'Tipos de Película',
  devProcesses: 'Procesos de Revelado',
  devFormulas: 'Fórmulas de Revelado',
  suppliers: 'Proveedores',
};

function upsertRecord<T extends { readonly id: EntityId }>(
  items: readonly T[],
  record: T,
  isUpdate: boolean,
): readonly T[] {
  if (!isUpdate) {
    return [...items, record];
  }
  return items.map((item) => (item.id === record.id ? record : item));
}

function findRequiredRecord<T extends { readonly id: EntityId }>(
  items: readonly T[],
  id: EntityId,
  catalogLabel: string,
): T {
  const existing = items.find((item) => item.id === id);
  if (existing === undefined) {
    throw new EntityNotFoundError(catalogLabel, id);
  }
  return existing;
}

/**
 * Crea o actualiza un Formato de Negativo / Sensor validando reglas de dominio
 * y persistiendo atómicamente en IndexedDB antes de retornar el dataset actualizado.
 * @see REQ-002 (AC-002.1, AC-002.2), REQ-007 (AC-007.1)
 */
export async function saveNegativeFormat(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: NegativeFormatInput,
  existingId?: EntityId,
): Promise<SaveResult<NegativeFormat>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateNegativeFormat(
        findRequiredRecord(
          dataset.negativeFormats,
          existingId,
          CATALOG_LABELS.negativeFormats,
        ),
        input,
        dataset.negativeFormats,
        nowIso,
      )
    : createNegativeFormat(
        deps.idGenerator.generateId(),
        input,
        dataset.negativeFormats,
        nowIso,
      );

  await deps.repository.commitBatch({ negativeFormats: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      negativeFormats: upsertRecord(dataset.negativeFormats, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza una Montura de Lente validando unicidad de nombre activo
 * y persistiendo atómicamente en IndexedDB.
 * @see REQ-003 (AC-003.1), REQ-007 (AC-007.1)
 */
export async function saveLensMount(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: SimpleCatalogInput,
  existingId?: EntityId,
): Promise<SaveResult<LensMount>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateLensMount(
        findRequiredRecord(dataset.lensMounts, existingId, CATALOG_LABELS.lensMounts),
        input,
        dataset.lensMounts,
        nowIso,
      )
    : createLensMount(
        deps.idGenerator.generateId(),
        input,
        dataset.lensMounts,
        nowIso,
      );

  await deps.repository.commitBatch({ lensMounts: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      lensMounts: upsertRecord(dataset.lensMounts, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza un Tipo de Accesorio validando unicidad de nombre activo
 * y persistiendo atómicamente en IndexedDB.
 * @see REQ-003 (AC-003.1), REQ-007 (AC-007.1)
 */
export async function saveAccessoryType(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: SimpleCatalogInput,
  existingId?: EntityId,
): Promise<SaveResult<AccessoryType>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateAccessoryType(
        findRequiredRecord(
          dataset.accessoryTypes,
          existingId,
          CATALOG_LABELS.accessoryTypes,
        ),
        input,
        dataset.accessoryTypes,
        nowIso,
      )
    : createAccessoryType(
        deps.idGenerator.generateId(),
        input,
        dataset.accessoryTypes,
        nowIso,
      );

  await deps.repository.commitBatch({ accessoryTypes: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      accessoryTypes: upsertRecord(dataset.accessoryTypes, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza un Fabricante de Película validando unicidad de nombre activo
 * y persistiendo atómicamente en IndexedDB.
 * @see REQ-003 (AC-003.1), REQ-007 (AC-007.1)
 */
export async function saveFilmManufacturer(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: SimpleCatalogInput,
  existingId?: EntityId,
): Promise<SaveResult<FilmManufacturer>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateFilmManufacturer(
        findRequiredRecord(
          dataset.filmManufacturers,
          existingId,
          CATALOG_LABELS.filmManufacturers,
        ),
        input,
        dataset.filmManufacturers,
        nowIso,
      )
    : createFilmManufacturer(
        deps.idGenerator.generateId(),
        input,
        dataset.filmManufacturers,
        nowIso,
      );

  await deps.repository.commitBatch({ filmManufacturers: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      filmManufacturers: upsertRecord(dataset.filmManufacturers, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza un Tipo de Película validando ISO nominal, referencias activas
 * y categorías analógicas antes de persistir atómicamente en IndexedDB.
 * @see REQ-004 (AC-004.1, AC-004.2), REQ-007 (AC-007.1)
 */
export async function saveFilmStock(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: FilmStockInput,
  existingId?: EntityId,
): Promise<SaveResult<FilmStock>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const ctx = {
    existingStocks: dataset.filmStocks,
    manufacturers: dataset.filmManufacturers,
    processes: dataset.devProcesses,
  };
  const record = isUpdate
    ? updateFilmStock(
        findRequiredRecord(dataset.filmStocks, existingId, CATALOG_LABELS.filmStocks),
        input,
        ctx,
        nowIso,
      )
    : createFilmStock(deps.idGenerator.generateId(), input, ctx, nowIso);

  await deps.repository.commitBatch({ filmStocks: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      filmStocks: upsertRecord(dataset.filmStocks, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza un Proceso de Revelado validando unicidad de nombre activo
 * y persistiendo atómicamente en IndexedDB.
 * @see REQ-005 (AC-005.1), REQ-003 (AC-003.1), REQ-007 (AC-007.1)
 */
export async function saveDevProcess(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: SimpleCatalogInput,
  existingId?: EntityId,
): Promise<SaveResult<DevProcess>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateDevProcess(
        findRequiredRecord(dataset.devProcesses, existingId, CATALOG_LABELS.devProcesses),
        input,
        dataset.devProcesses,
        nowIso,
      )
    : createDevProcess(
        deps.idGenerator.generateId(),
        input,
        dataset.devProcesses,
        nowIso,
      );

  await deps.repository.commitBatch({ devProcesses: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      devProcesses: upsertRecord(dataset.devProcesses, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza una Fórmula de Revelado generando IDs para los pasos que no
 * incluyan un identificador explícito y persistiendo atómicamente en IndexedDB.
 * @see REQ-005 (AC-005.1, AC-005.2), REQ-007 (AC-007.1)
 */
export async function saveDevFormula(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: DevFormulaInput,
  existingId?: EntityId,
): Promise<SaveResult<DevFormula>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const stepIds = input.steps
    .filter((step) => step.id === undefined || step.id.trim().length === 0)
    .map(() => deps.idGenerator.generateId());
  const ctx = {
    existingFormulas: dataset.devFormulas,
    processes: dataset.devProcesses,
  };
  const record = isUpdate
    ? updateDevFormula(
        findRequiredRecord(dataset.devFormulas, existingId, CATALOG_LABELS.devFormulas),
        input,
        stepIds,
        ctx,
        nowIso,
      )
    : createDevFormula(deps.idGenerator.generateId(), input, stepIds, ctx, nowIso);

  await deps.repository.commitBatch({ devFormulas: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      devFormulas: upsertRecord(dataset.devFormulas, record, isUpdate),
    },
  };
}

/**
 * Crea o actualiza un Proveedor validando unicidad de nombre activo y categorías
 * permitidas antes de persistir atómicamente en IndexedDB.
 * @see REQ-045 (AC-045.1, AC-045.2)
 */
export async function saveSupplier(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: SupplierInput,
  existingId?: EntityId,
): Promise<SaveResult<Supplier>> {
  const nowIso = deps.clock.nowIso();
  const isUpdate = existingId !== undefined;
  const record = isUpdate
    ? updateSupplier(
        findRequiredRecord(dataset.suppliers, existingId, CATALOG_LABELS.suppliers),
        input,
        dataset.suppliers,
        nowIso,
      )
    : createSupplier(
        deps.idGenerator.generateId(),
        input,
        dataset.suppliers,
        nowIso,
      );

  await deps.repository.commitBatch({ suppliers: [record] });

  return {
    record,
    dataset: {
      ...dataset,
      suppliers: upsertRecord(dataset.suppliers, record, isUpdate),
    },
  };
}

function buildStatusBatch(
  catalogKey: MasterCatalogKey,
  record: MasterCatalogRecord,
): WriteBatch {
  switch (catalogKey) {
    case 'negativeFormats':
      return { negativeFormats: [record as NegativeFormat] };
    case 'lensMounts':
      return { lensMounts: [record as LensMount] };
    case 'accessoryTypes':
      return { accessoryTypes: [record as AccessoryType] };
    case 'filmManufacturers':
      return { filmManufacturers: [record as FilmManufacturer] };
    case 'filmStocks':
      return { filmStocks: [record as FilmStock] };
    case 'devProcesses':
      return { devProcesses: [record as DevProcess] };
    case 'devFormulas':
      return { devFormulas: [record as DevFormula] };
    case 'suppliers':
      return { suppliers: [record as Supplier] };
  }
}

function replaceRecordInCatalog(
  dataset: CameraStudioDataset,
  catalogKey: MasterCatalogKey,
  record: MasterCatalogRecord,
): CameraStudioDataset {
  switch (catalogKey) {
    case 'negativeFormats':
      return {
        ...dataset,
        negativeFormats: upsertRecord(
          dataset.negativeFormats,
          record as NegativeFormat,
          true,
        ),
      };
    case 'lensMounts':
      return {
        ...dataset,
        lensMounts: upsertRecord(dataset.lensMounts, record as LensMount, true),
      };
    case 'accessoryTypes':
      return {
        ...dataset,
        accessoryTypes: upsertRecord(
          dataset.accessoryTypes,
          record as AccessoryType,
          true,
        ),
      };
    case 'filmManufacturers':
      return {
        ...dataset,
        filmManufacturers: upsertRecord(
          dataset.filmManufacturers,
          record as FilmManufacturer,
          true,
        ),
      };
    case 'filmStocks':
      return {
        ...dataset,
        filmStocks: upsertRecord(dataset.filmStocks, record as FilmStock, true),
      };
    case 'devProcesses':
      return {
        ...dataset,
        devProcesses: upsertRecord(dataset.devProcesses, record as DevProcess, true),
      };
    case 'devFormulas':
      return {
        ...dataset,
        devFormulas: upsertRecord(dataset.devFormulas, record as DevFormula, true),
      };
    case 'suppliers':
      return {
        ...dataset,
        suppliers: upsertRecord(dataset.suppliers, record as Supplier, true),
      };
  }
}

/**
 * Archiva o reactiva un registro de cualquiera de los 8 catálogos maestros.
 * Impide reactivar cuando otro registro activo del mismo catálogo comparte el
 * mismo nombre (sin distinción de mayúsculas/minúsculas).
 * @see REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), REQ-045 (AC-045.2, AC-045.3)
 */
export async function toggleMasterCatalogStatus(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  catalogKey: MasterCatalogKey,
  id: EntityId,
  nextStatus: RecordStatus,
): Promise<SaveResult<MasterCatalogRecord>> {
  const catalogLabel = CATALOG_LABELS[catalogKey];
  const records: readonly MasterCatalogRecord[] = dataset[catalogKey];
  const existing = findRequiredRecord(records, id, catalogLabel);

  if (nextStatus === 'Activo') {
    const normalizedName = existing.name.trim().toLowerCase();
    const duplicate = records.find(
      (record) =>
        record.status === 'Activo' &&
        record.id !== existing.id &&
        record.name.trim().toLowerCase() === normalizedName,
    );
    if (duplicate !== undefined) {
      throw new DuplicateNameError(catalogLabel, existing.name);
    }
  }

  const updated = setMasterRecordStatus(existing, nextStatus, deps.clock.nowIso());
  await deps.repository.commitBatch(buildStatusBatch(catalogKey, updated));

  return {
    record: updated,
    dataset: replaceRecordInCatalog(dataset, catalogKey, updated),
  };
}
