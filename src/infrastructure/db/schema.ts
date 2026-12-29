import type { DatasetEntityKey } from '../../domain/types';

/**
 * Nombre oficial de la base de datos IndexedDB de Camera Studio.
 * @see REQ-001, REQ-020, NFR-002, NFR-005
 */
export const DB_NAME = 'camera-studio-db' as const;

/**
 * Versión actual del esquema IndexedDB.
 * @see REQ-001, REQ-020, REQ-045, NFR-002, NFR-005
 */
export const DB_VERSION = 2 as const;

/**
 * Las 17 colecciones de dominio persistidas en IndexedDB.
 * @see REQ-001, REQ-020, REQ-045, NFR-002, NFR-005
 */
export const ENTITY_STORE_NAMES = [
  'negativeFormats',
  'lensMounts',
  'accessoryTypes',
  'filmManufacturers',
  'filmStocks',
  'devProcesses',
  'devFormulas',
  'suppliers',
  'cameraBodies',
  'lenses',
  'accessories',
  'kits',
  'codeSequences',
  'filmRolls',
  'photoSessions',
  'exposures',
  'devSessions',
] as const satisfies readonly DatasetEntityKey[];

/**
 * Todos los 18 objectStores de la base de datos (`appMeta` + 17 colecciones de dominio).
 * @see REQ-001, REQ-020, REQ-045, NFR-002, NFR-005
 */
export const STORE_NAMES = ['appMeta', ...ENTITY_STORE_NAMES] as const;

type StoreName = (typeof STORE_NAMES)[number];

interface IndexDefinition {
  readonly name: string;
  readonly keyPath: string | string[];
  readonly options?: IDBIndexParameters;
}

interface StoreDefinition {
  readonly keyPath: string;
  readonly indexes: readonly IndexDefinition[];
}

const STORE_DEFINITIONS: Readonly<Record<StoreName, StoreDefinition>> = {
  appMeta: {
    keyPath: 'key',
    indexes: [],
  },
  negativeFormats: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_category', keyPath: 'category' },
    ],
  },
  lensMounts: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status' }],
  },
  accessoryTypes: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status' }],
  },
  filmManufacturers: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status' }],
  },
  filmStocks: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_manufacturer', keyPath: 'manufacturerId' },
      { name: 'by_process', keyPath: 'recommendedProcessId' },
    ],
  },
  devProcesses: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status' }],
  },
  devFormulas: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_process', keyPath: 'processId' },
    ],
  },
  suppliers: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status' }],
  },
  cameraBodies: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_technology', keyPath: 'technology' },
      { name: 'by_mount', keyPath: 'mountId' },
    ],
  },
  lenses: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_mount', keyPath: 'mountId' },
    ],
  },
  accessories: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_type', keyPath: 'accessoryTypeId' },
      { name: 'by_compatible_body', keyPath: 'compatibleBodyIds', options: { multiEntry: true } },
    ],
  },
  kits: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_body', keyPath: 'bodyId' },
    ],
  },
  codeSequences: {
    keyPath: 'key',
    indexes: [],
  },
  filmRolls: {
    keyPath: 'id',
    indexes: [
      { name: 'by_code', keyPath: 'code', options: { unique: true } },
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_stock', keyPath: 'filmStockId' },
      { name: 'by_category', keyPath: 'formatCategory' },
      { name: 'by_session', keyPath: 'sessionId' },
    ],
  },
  photoSessions: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_type', keyPath: 'type' },
      { name: 'by_kit', keyPath: 'kitId' },
      { name: 'by_started_at', keyPath: 'startedAt' },
    ],
  },
  exposures: {
    keyPath: 'id',
    indexes: [
      { name: 'by_session', keyPath: 'sessionId' },
      { name: 'by_session_frame', keyPath: ['sessionId', 'frameNumber'], options: { unique: true } },
      { name: 'by_lens', keyPath: 'lensId' },
    ],
  },
  devSessions: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status' },
      { name: 'by_process', keyPath: 'processId' },
      { name: 'by_started_at', keyPath: 'startedAt' },
    ],
  },
};

/**
 * Crea o actualiza de forma idempotente los 18 objectStores y todos sus índices
 * según la especificación congelada en `specs/03-design.md §6.1`.
 * @see REQ-001, REQ-020, REQ-045, NFR-002, NFR-005
 */
export function upgradeCameraStudioDb(db: IDBDatabase): void {
  for (const storeName of STORE_NAMES) {
    if (!db.objectStoreNames.contains(storeName)) {
      const definition = STORE_DEFINITIONS[storeName];
      const store = db.createObjectStore(storeName, { keyPath: definition.keyPath });

      for (const index of definition.indexes) {
        store.createIndex(index.name, index.keyPath, index.options);
      }
    }
  }
}
