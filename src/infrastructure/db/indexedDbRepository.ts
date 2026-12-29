import { StorageTransactionError } from '../../domain/errors';
import { createEmptyDataset } from '../../domain/seedData';
import type {
  AppMetaRecord,
  CameraStudioDataset,
  IsoTimestamp,
} from '../../domain/types';
import type {
  EntityStoreName,
  StorageRepositoryPort,
  WriteBatch,
} from '../ports';
import {
  DB_NAME,
  DB_VERSION,
  ENTITY_STORE_NAMES,
  STORE_NAMES,
  upgradeCameraStudioDb,
} from './schema';

const SEED_META_KEY = 'seedInitialized' as const;

type MutableDataset = {
  -readonly [K in EntityStoreName]: CameraStudioDataset[K][number][];
};

/**
 * Opciones de configuración para {@link IndexedDbRepository}.
 * @see REQ-001 (AC-001.1, AC-001.2), REQ-007 (AC-007.1), REQ-043 (AC-043.1), NFR-005, NFR-006
 */
export interface IndexedDbRepositoryOptions {
  readonly dbName?: string;
  readonly idbFactory?: IDBFactory;
}

function getErrorMessage(error: DOMException | null | undefined): string {
  if (error && error.message) {
    return error.message;
  }
  return 'Error desconocido en la base de datos local.';
}

function createMutableEmptyDataset(): MutableDataset {
  const empty = createEmptyDataset();
  return {
    negativeFormats: [...empty.negativeFormats],
    lensMounts: [...empty.lensMounts],
    accessoryTypes: [...empty.accessoryTypes],
    filmManufacturers: [...empty.filmManufacturers],
    filmStocks: [...empty.filmStocks],
    devProcesses: [...empty.devProcesses],
    devFormulas: [...empty.devFormulas],
    suppliers: [...empty.suppliers],
    cameraBodies: [...empty.cameraBodies],
    lenses: [...empty.lenses],
    accessories: [...empty.accessories],
    kits: [...empty.kits],
    codeSequences: [...empty.codeSequences],
    filmRolls: [...empty.filmRolls],
    photoSessions: [...empty.photoSessions],
    exposures: [...empty.exposures],
    devSessions: [...empty.devSessions],
  };
}

function writeDatasetToTransaction(
  tx: IDBTransaction,
  dataset: CameraStudioDataset,
  onRequestError: (error: DOMException | null) => void,
): void {
  for (const storeName of ENTITY_STORE_NAMES) {
    const store = tx.objectStore(storeName);
    const records: readonly unknown[] = dataset[storeName];
    for (const record of records) {
      const putReq = store.put(record);
      putReq.onerror = () => {
        onRequestError(putReq.error);
      };
    }
  }
}

/**
 * Implementación nativa de {@link StorageRepositoryPort} sobre IndexedDB.
 * Garantiza escrituras atómicas multi-store en un único turno del bucle de eventos
 * y no expone operaciones de borrado físico individual (INV-07).
 * @see REQ-001 (AC-001.1, AC-001.2), REQ-007 (AC-007.1), REQ-043 (AC-043.1), NFR-005, NFR-006
 */
export class IndexedDbRepository implements StorageRepositoryPort {
  private readonly dbName: string;
  private readonly idbFactory: IDBFactory | undefined;
  private openPromise: Promise<IDBDatabase> | null = null;
  private db: IDBDatabase | null = null;

  constructor(options: IndexedDbRepositoryOptions = {}) {
    this.dbName = options.dbName ?? DB_NAME;
    this.idbFactory =
      options.idbFactory ??
      (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
  }

  private getDatabase(): Promise<IDBDatabase> {
    if (this.openPromise !== null) {
      return this.openPromise;
    }

    const factory = this.idbFactory;
    if (!factory) {
      return Promise.reject(
        new StorageTransactionError(
          'IndexedDB no está disponible en este navegador o entorno.',
          { dbName: this.dbName },
        ),
      );
    }

    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(this.dbName, DB_VERSION);
      } catch (cause) {
        this.openPromise = null;
        reject(
          new StorageTransactionError(
            'No se pudo iniciar la apertura de la base de datos local.',
            {
              dbName: this.dbName,
              cause: cause instanceof Error ? cause.message : String(cause),
            },
          ),
        );
        return;
      }

      request.onupgradeneeded = () => {
        upgradeCameraStudioDb(request.result);
      };

      request.onsuccess = () => {
        const database = request.result;
        if (this.openPromise !== promise) {
          database.close();
          reject(
            new StorageTransactionError(
              'La conexión a la base de datos local fue cerrada antes de completarse.',
              { dbName: this.dbName },
            ),
          );
          return;
        }
        this.db = database;
        resolve(database);
      };

      request.onerror = () => {
        this.openPromise = null;
        reject(
          new StorageTransactionError(
            `No se pudo abrir la base de datos local "${this.dbName}": ${getErrorMessage(request.error)}`,
            { dbName: this.dbName, errorName: request.error?.name },
          ),
        );
      };

      request.onblocked = () => {
        this.openPromise = null;
        reject(
          new StorageTransactionError(
            `La apertura de la base de datos local "${this.dbName}" está bloqueada por otra pestaña o ventana.`,
            { dbName: this.dbName },
          ),
        );
      };
    });

    this.openPromise = promise;
    return promise;
  }

  /**
   * Inicializa de forma idempotente los datos semilla en una única transacción `readwrite`
   * si aún no existe la marca `appMeta.seedInitialized === true`.
   * @see REQ-001 (AC-001.1, AC-001.2), NFR-005
   */
  async ensureSeeded(
    seedDataset: CameraStudioDataset,
    nowIso: IsoTimestamp,
  ): Promise<boolean> {
    const db = await this.getDatabase();

    return new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction([...STORE_NAMES], 'readwrite');
      let seeded = false;
      let settled = false;
      let lastRequestError: DOMException | null = null;

      const fail = (reason: string, error?: DOMException | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(
          new StorageTransactionError(reason, {
            dbName: this.dbName,
            operation: 'ensureSeeded',
            errorName: error?.name ?? lastRequestError?.name,
          }),
        );
      };

      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve(seeded);
        }
      };

      tx.onerror = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Falló la inicialización de los datos semilla en almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      tx.onabort = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Se revirtió la inicialización de los datos semilla en almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      const metaStore = tx.objectStore('appMeta');
      const metaReq = metaStore.get(SEED_META_KEY);

      metaReq.onerror = () => {
        lastRequestError = metaReq.error;
      };

      metaReq.onsuccess = () => {
        const existing = metaReq.result as AppMetaRecord | undefined;
        if (existing?.value === true) {
          seeded = false;
          return;
        }

        writeDatasetToTransaction(tx, seedDataset, (err) => {
          lastRequestError = err;
        });

        const metaRecord: AppMetaRecord = {
          key: SEED_META_KEY,
          value: true,
          initializedAt: nowIso,
        };
        const metaPutReq = metaStore.put(metaRecord);
        metaPutReq.onerror = () => {
          lastRequestError = metaPutReq.error;
        };
        seeded = true;
      };
    });
  }

  /**
   * Carga las 17 colecciones de dominio en una única transacción `readonly` multi-store.
   * @see REQ-001 (AC-001.1, AC-001.2), REQ-045, NFR-002, NFR-005
   */
  async loadDataset(): Promise<CameraStudioDataset> {
    const db = await this.getDatabase();

    return new Promise<CameraStudioDataset>((resolve, reject) => {
      const tx = db.transaction([...ENTITY_STORE_NAMES], 'readonly');
      const builder = createMutableEmptyDataset();
      let settled = false;
      let lastRequestError: DOMException | null = null;

      const fail = (reason: string, error?: DOMException | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(
          new StorageTransactionError(reason, {
            dbName: this.dbName,
            operation: 'loadDataset',
            errorName: error?.name ?? lastRequestError?.name,
          }),
        );
      };

      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve(builder);
        }
      };

      tx.onerror = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `No se pudieron cargar los datos desde el almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      tx.onabort = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Se canceló la lectura del almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      for (const storeName of ENTITY_STORE_NAMES) {
        const req = tx.objectStore(storeName).getAll();
        req.onerror = () => {
          lastRequestError = req.error;
        };
        req.onsuccess = () => {
          const result: unknown = req.result;
          if (Array.isArray(result)) {
            (builder as Record<EntityStoreName, unknown[]>)[storeName] = result;
          }
        };
      }
    });
  }

  /**
   * Persiste atómicamente todos los registros del lote en una única transacción `readwrite`
   * que abarca exclusivamente los objectStores modificados.
   * @see REQ-007 (AC-007.1), NFR-005
   */
  async commitBatch(batch: WriteBatch): Promise<void> {
    const touchedStores: EntityStoreName[] = [];
    for (const storeName of ENTITY_STORE_NAMES) {
      const records = batch[storeName];
      if (records !== undefined && records.length > 0) {
        touchedStores.push(storeName);
      }
    }

    if (touchedStores.length === 0) {
      return;
    }

    const db = await this.getDatabase();

    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(touchedStores, 'readwrite');
      let settled = false;
      let lastRequestError: DOMException | null = null;

      const fail = (reason: string, error?: DOMException | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(
          new StorageTransactionError(reason, {
            dbName: this.dbName,
            operation: 'commitBatch',
            stores: touchedStores,
            errorName: error?.name ?? lastRequestError?.name,
          }),
        );
      };

      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      tx.onerror = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Falló la escritura atómica en el almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      tx.onabort = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Se revirtió la transacción en el almacenamiento local; no se guardó ningún cambio: ${getErrorMessage(error)}`,
          error,
        );
      };

      for (const storeName of touchedStores) {
        const records = batch[storeName];
        if (!records || records.length === 0) {
          continue;
        }
        const store = tx.objectStore(storeName);
        for (const record of records) {
          const putReq = store.put(record);
          putReq.onerror = () => {
            lastRequestError = putReq.error;
          };
        }
      }
    });
  }

  /**
   * Reemplaza atómicamente todas las colecciones locales con el dataset validado de un respaldo
   * y actualiza la marca `appMeta.seedInitialized = true`. Ante cualquier error se revierte por completo.
   * @see REQ-043 (AC-043.1), NFR-005, NFR-006
   */
  async replaceAllData(
    dataset: CameraStudioDataset,
    nowIso: IsoTimestamp,
  ): Promise<void> {
    const db = await this.getDatabase();

    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([...STORE_NAMES], 'readwrite');
      let settled = false;
      let lastRequestError: DOMException | null = null;

      const fail = (reason: string, error?: DOMException | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(
          new StorageTransactionError(reason, {
            dbName: this.dbName,
            operation: 'replaceAllData',
            errorName: error?.name ?? lastRequestError?.name,
          }),
        );
      };

      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      tx.onerror = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Falló el reemplazo atómico del respaldo en el almacenamiento local: ${getErrorMessage(error)}`,
          error,
        );
      };

      tx.onabort = () => {
        const error = tx.error ?? lastRequestError;
        fail(
          `Se revirtió la restauración del respaldo; los datos locales anteriores se conservaron intactos: ${getErrorMessage(error)}`,
          error,
        );
      };

      for (const storeName of ENTITY_STORE_NAMES) {
        const clearReq = tx.objectStore(storeName).clear();
        clearReq.onerror = () => {
          lastRequestError = clearReq.error;
        };
      }

      writeDatasetToTransaction(tx, dataset, (err) => {
        lastRequestError = err;
      });

      const metaRecord: AppMetaRecord = {
        key: SEED_META_KEY,
        value: true,
        initializedAt: nowIso,
      };
      const metaPutReq = tx.objectStore('appMeta').put(metaRecord);
      metaPutReq.onerror = () => {
        lastRequestError = metaPutReq.error;
      };
    });
  }

  /**
   * Cierra la conexión abierta con IndexedDB y reinicia la promesa en caché.
   * @see REQ-001, NFR-005
   */
  close(): void {
    this.openPromise = null;
    if (this.db !== null) {
      this.db.close();
      this.db = null;
    }
  }
}
