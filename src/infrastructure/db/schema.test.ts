import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  DB_NAME,
  DB_VERSION,
  ENTITY_STORE_NAMES,
  STORE_NAMES,
  upgradeCameraStudioDb,
} from './schema';

interface ExpectedIndex {
  readonly name: string;
  readonly keyPath: string | readonly string[];
  readonly unique: boolean;
  readonly multiEntry: boolean;
}

interface ExpectedStore {
  readonly keyPath: string;
  readonly indexes: readonly ExpectedIndex[];
}

const EXPECTED_SCHEMA: Readonly<Record<(typeof STORE_NAMES)[number], ExpectedStore>> = {
  appMeta: {
    keyPath: 'key',
    indexes: [],
  },
  negativeFormats: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_category', keyPath: 'category', unique: false, multiEntry: false },
    ],
  },
  lensMounts: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status', unique: false, multiEntry: false }],
  },
  accessoryTypes: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status', unique: false, multiEntry: false }],
  },
  filmManufacturers: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status', unique: false, multiEntry: false }],
  },
  filmStocks: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_manufacturer', keyPath: 'manufacturerId', unique: false, multiEntry: false },
      { name: 'by_process', keyPath: 'recommendedProcessId', unique: false, multiEntry: false },
    ],
  },
  devProcesses: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status', unique: false, multiEntry: false }],
  },
  devFormulas: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_process', keyPath: 'processId', unique: false, multiEntry: false },
    ],
  },
  suppliers: {
    keyPath: 'id',
    indexes: [{ name: 'by_status', keyPath: 'status', unique: false, multiEntry: false }],
  },
  cameraBodies: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_technology', keyPath: 'technology', unique: false, multiEntry: false },
      { name: 'by_mount', keyPath: 'mountId', unique: false, multiEntry: false },
    ],
  },
  lenses: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_mount', keyPath: 'mountId', unique: false, multiEntry: false },
    ],
  },
  accessories: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_type', keyPath: 'accessoryTypeId', unique: false, multiEntry: false },
      { name: 'by_compatible_body', keyPath: 'compatibleBodyIds', unique: false, multiEntry: true },
    ],
  },
  kits: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_body', keyPath: 'bodyId', unique: false, multiEntry: false },
    ],
  },
  codeSequences: {
    keyPath: 'key',
    indexes: [],
  },
  filmRolls: {
    keyPath: 'id',
    indexes: [
      { name: 'by_code', keyPath: 'code', unique: true, multiEntry: false },
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_stock', keyPath: 'filmStockId', unique: false, multiEntry: false },
      { name: 'by_category', keyPath: 'formatCategory', unique: false, multiEntry: false },
      { name: 'by_session', keyPath: 'sessionId', unique: false, multiEntry: false },
    ],
  },
  photoSessions: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_type', keyPath: 'type', unique: false, multiEntry: false },
      { name: 'by_kit', keyPath: 'kitId', unique: false, multiEntry: false },
      { name: 'by_started_at', keyPath: 'startedAt', unique: false, multiEntry: false },
    ],
  },
  exposures: {
    keyPath: 'id',
    indexes: [
      { name: 'by_session', keyPath: 'sessionId', unique: false, multiEntry: false },
      {
        name: 'by_session_frame',
        keyPath: ['sessionId', 'frameNumber'],
        unique: true,
        multiEntry: false,
      },
      { name: 'by_lens', keyPath: 'lensId', unique: false, multiEntry: false },
    ],
  },
  devSessions: {
    keyPath: 'id',
    indexes: [
      { name: 'by_status', keyPath: 'status', unique: false, multiEntry: false },
      { name: 'by_process', keyPath: 'processId', unique: false, multiEntry: false },
      { name: 'by_started_at', keyPath: 'startedAt', unique: false, multiEntry: false },
    ],
  },
};

function openDb(
  factory: IDBFactory,
  version: number = DB_VERSION,
  onUpgrade: (db: IDBDatabase) => void = upgradeCameraStudioDb,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, version);
    request.onupgradeneeded = () => {
      onUpgrade(request.result);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function awaitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

describe('IndexedDB schema (schema.ts)', () => {
  it('exports frozen database name, version, and 18 store names', () => {
    expect(DB_NAME).toBe('camera-studio-db');
    expect(DB_VERSION).toBe(2);
    expect(ENTITY_STORE_NAMES).toHaveLength(17);
    expect(STORE_NAMES).toHaveLength(18);
    expect(STORE_NAMES[0]).toBe('appMeta');
    expect(ENTITY_STORE_NAMES).toContain('suppliers');
  });

  it('creates all 18 objectStores with exact keyPaths and indexes', async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);

    try {
      expect(db.name).toBe(DB_NAME);
      expect(db.version).toBe(DB_VERSION);
      expect(db.objectStoreNames.length).toBe(18);

      const tx = db.transaction([...STORE_NAMES], 'readonly');

      for (const storeName of STORE_NAMES) {
        expect(db.objectStoreNames.contains(storeName)).toBe(true);
        const store = tx.objectStore(storeName);
        const expected = EXPECTED_SCHEMA[storeName];

        expect(store.keyPath).toBe(expected.keyPath);
        expect(store.indexNames.length).toBe(expected.indexes.length);

        for (const expectedIndex of expected.indexes) {
          expect(store.indexNames.contains(expectedIndex.name)).toBe(true);
          const idx = store.index(expectedIndex.name);
          expect(idx.name).toBe(expectedIndex.name);
          expect(idx.keyPath).toEqual(expectedIndex.keyPath);
          expect(idx.unique).toBe(expectedIndex.unique);
          expect(idx.multiEntry).toBe(expectedIndex.multiEntry);
        }
      }

      await awaitTx(tx);
    } finally {
      db.close();
    }
  });

  it('rejects duplicate filmRoll codes via unique by_code index', async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);

    try {
      const tx1 = db.transaction('filmRolls', 'readwrite');
      tx1.objectStore('filmRolls').add({
        id: 'roll-1',
        code: '35-2026-001',
        status: 'En Stock',
        filmStockId: 'stock-1',
        formatCategory: '35mm',
        sessionId: null,
      });
      await awaitTx(tx1);

      const tx2 = db.transaction('filmRolls', 'readwrite');
      const addReq = tx2.objectStore('filmRolls').add({
        id: 'roll-2',
        code: '35-2026-001',
        status: 'En Stock',
        filmStockId: 'stock-1',
        formatCategory: '35mm',
        sessionId: null,
      });

      await expect(requestToPromise(addReq)).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  it('rejects duplicate [sessionId, frameNumber] in exposures while allowing distinct frames or sessions', async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);

    try {
      const tx1 = db.transaction('exposures', 'readwrite');
      const store1 = tx1.objectStore('exposures');
      store1.add({ id: 'exp-1', sessionId: 'sess-1', frameNumber: 1, lensId: 'lens-1' });
      store1.add({ id: 'exp-2', sessionId: 'sess-1', frameNumber: 2, lensId: 'lens-1' });
      store1.add({ id: 'exp-3', sessionId: 'sess-2', frameNumber: 1, lensId: 'lens-1' });
      await awaitTx(tx1);

      const tx2 = db.transaction('exposures', 'readwrite');
      const dupReq = tx2.objectStore('exposures').add({
        id: 'exp-4',
        sessionId: 'sess-1',
        frameNumber: 1,
        lensId: 'lens-1',
      });

      await expect(requestToPromise(dupReq)).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  it('supports multiEntry lookup on accessories.by_compatible_body', async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);

    try {
      const txWrite = db.transaction('accessories', 'readwrite');
      const store = txWrite.objectStore('accessories');
      store.add({
        id: 'acc-1',
        name: 'Flash SB-28',
        accessoryTypeId: 'type-flash',
        compatibleBodyIds: ['body-a', 'body-b'],
        status: 'Activo',
      });
      store.add({
        id: 'acc-2',
        name: 'Motor MD-4',
        accessoryTypeId: 'type-motor',
        compatibleBodyIds: ['body-a'],
        status: 'Activo',
      });
      store.add({
        id: 'acc-3',
        name: 'Respaldo A12',
        accessoryTypeId: 'type-back',
        compatibleBodyIds: ['body-c'],
        status: 'Activo',
      });
      await awaitTx(txWrite);

      const txRead = db.transaction('accessories', 'readonly');
      const index = txRead.objectStore('accessories').index('by_compatible_body');

      const bodyAMatches = await requestToPromise(index.getAll('body-a'));
      const bodyBMatches = await requestToPromise(index.getAll('body-b'));
      const bodyCMatches = await requestToPromise(index.getAll('body-c'));

      expect(bodyAMatches.map((item) => item.id).sort()).toEqual(['acc-1', 'acc-2']);
      expect(bodyBMatches.map((item) => item.id)).toEqual(['acc-1']);
      expect(bodyCMatches.map((item) => item.id)).toEqual(['acc-3']);

      await awaitTx(txRead);
    } finally {
      db.close();
    }
  });

  it('is idempotent when upgradeCameraStudioDb is called again on an existing DB', async () => {
    const factory = new IDBFactory();
    const db1 = await openDb(factory, DB_VERSION);
    db1.close();

    const db2 = await openDb(factory, DB_VERSION + 1, (db) => {
      upgradeCameraStudioDb(db);
      upgradeCameraStudioDb(db);
    });

    try {
      expect(db2.objectStoreNames.length).toBe(18);
      for (const storeName of STORE_NAMES) {
        expect(db2.objectStoreNames.contains(storeName)).toBe(true);
      }
    } finally {
      db2.close();
    }
  });

  it('upgrades from v1 to v2 creating suppliers store with by_status index while preserving existing stores and data', async () => {
    const factory = new IDBFactory();
    const v1StoreNames = STORE_NAMES.filter((name) => name !== 'suppliers');

    const dbV1 = await openDb(factory, 1, (db) => {
      for (const storeName of v1StoreNames) {
        const expected = EXPECTED_SCHEMA[storeName];
        const store = db.createObjectStore(storeName, { keyPath: expected.keyPath });
        for (const index of expected.indexes) {
          store.createIndex(index.name, [...(Array.isArray(index.keyPath) ? index.keyPath : [])].length > 0 ? [...(index.keyPath as readonly string[])] : (index.keyPath as string), {
            unique: index.unique,
            multiEntry: index.multiEntry,
          });
        }
      }
    });

    try {
      expect(dbV1.version).toBe(1);
      expect(dbV1.objectStoreNames.length).toBe(17);
      expect(dbV1.objectStoreNames.contains('suppliers')).toBe(false);

      const txWrite = dbV1.transaction(['appMeta', 'lensMounts'], 'readwrite');
      txWrite.objectStore('appMeta').put({ key: 'seedInitialized', value: true });
      txWrite.objectStore('lensMounts').put({ id: 'mount-f', name: 'Nikon F', status: 'Activo' });
      await awaitTx(txWrite);
    } finally {
      dbV1.close();
    }

    const dbV2 = await openDb(factory, DB_VERSION, upgradeCameraStudioDb);

    try {
      expect(dbV2.version).toBe(2);
      expect(dbV2.objectStoreNames.length).toBe(18);

      for (const storeName of STORE_NAMES) {
        expect(dbV2.objectStoreNames.contains(storeName)).toBe(true);
      }

      const txRead = dbV2.transaction(['appMeta', 'lensMounts', 'suppliers'], 'readonly');
      const suppliersStore = txRead.objectStore('suppliers');
      expect(suppliersStore.keyPath).toBe('id');
      expect(suppliersStore.indexNames.length).toBe(1);
      expect(suppliersStore.indexNames.contains('by_status')).toBe(true);

      const byStatus = suppliersStore.index('by_status');
      expect(byStatus.keyPath).toBe('status');
      expect(byStatus.unique).toBe(false);
      expect(byStatus.multiEntry).toBe(false);

      const meta = await requestToPromise(txRead.objectStore('appMeta').get('seedInitialized'));
      const mount = await requestToPromise(txRead.objectStore('lensMounts').get('mount-f'));

      expect(meta).toEqual({ key: 'seedInitialized', value: true });
      expect(mount).toEqual({ id: 'mount-f', name: 'Nikon F', status: 'Activo' });

      await awaitTx(txRead);
    } finally {
      dbV2.close();
    }
  });
});
