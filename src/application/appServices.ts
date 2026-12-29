// src/application/appServices.ts

import {
  BrowserFileTransferAdapter,
  BrowserWakeLockAdapter,
  CryptoIdGenerator,
  SystemClock,
  WebAudioAlertAdapter,
} from '../infrastructure/browser/browserAdapters';
import { IndexedDbRepository } from '../infrastructure/db/indexedDbRepository';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  IdGeneratorPort,
  StorageRepositoryPort,
  WakeLockPort,
} from '../infrastructure/ports';

/**
 * Contenedor de dependencias hexagonales inyectadas en la capa de aplicación.
 * Permite sustituir adaptadores de navegador por dobles de prueba sin acoplar
 * casos de uso ni el store a APIs del entorno.
 *
 * @see NFR-001, NFR-006
 */
export interface AppDependencies {
  readonly repository: StorageRepositoryPort;
  readonly clock: ClockPort;
  readonly idGenerator: IdGeneratorPort;
  readonly audioAlert: AudioAlertPort;
  readonly fileTransfer: FileTransferPort;
  readonly wakeLock: WakeLockPort;
}

/**
 * Crea el conjunto de dependencias de producción respaldado exclusivamente por
 * almacenamiento y APIs locales del navegador (sin backend ni red).
 *
 * @see NFR-001, NFR-006
 */
export function createBrowserDependencies(): AppDependencies {
  return {
    repository: new IndexedDbRepository(),
    clock: new SystemClock(),
    idGenerator: new CryptoIdGenerator(),
    audioAlert: new WebAudioAlertAdapter(),
    fileTransfer: new BrowserFileTransferAdapter(),
    wakeLock: new BrowserWakeLockAdapter(),
  };
}
