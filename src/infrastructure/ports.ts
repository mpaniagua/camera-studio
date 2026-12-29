// src/infrastructure/ports.ts

import type {
  CameraStudioDataset,
  DatasetEntityKey,
  EntityId,
  IsoTimestamp,
} from '../domain/types';

/**
 * Nombres de los object stores de colecciones de dominio.
 * @see REQ-007, NFR-005
 */
export type EntityStoreName = DatasetEntityKey;

/**
 * Nombres de todos los object stores en IndexedDB (colecciones de dominio + `appMeta`).
 * @see REQ-007, NFR-005
 */
export type StoreName = EntityStoreName | 'appMeta';

/**
 * Lote parcial de escritura atómica multi-store sobre las colecciones de dominio.
 * @see REQ-007, NFR-005
 */
export type WriteBatch = {
  readonly [K in EntityStoreName]?: readonly CameraStudioDataset[K][number][];
};

/**
 * Puerto de persistencia local atómica.
 * Invariante estructural (INV-07): no expone métodos `deleteRecord` ni `removeById`.
 * El único vaciado permitido ocurre dentro de `replaceAllData` tras validación integral
 * y confirmación explícita de respaldo JSON (INV-09).
 * @see REQ-007, REQ-042, REQ-043, NFR-005
 */
export interface StorageRepositoryPort {
  ensureSeeded(seedDataset: CameraStudioDataset, nowIso: IsoTimestamp): Promise<boolean>;
  loadDataset(): Promise<CameraStudioDataset>;
  /** Escribe atómicamente todos los registros del lote en una única transacción readwrite */
  commitBatch(batch: WriteBatch): Promise<void>;
  /** Reemplazo atómico total exclusivo para restauración de respaldo validado (INV-09) */
  replaceAllData(dataset: CameraStudioDataset, nowIso: IsoTimestamp): Promise<void>;
  close(): void;
}

/**
 * Puerto de reloj inyectable para determinismo temporal (ISO 8601 UTC y epoch ms).
 * @see REQ-038, NFR-005
 */
export interface ClockPort {
  nowMs(): number;
  nowIso(): IsoTimestamp;
  currentLocalYear(): number;
}

/**
 * Puerto generador de identificadores únicos de entidad.
 * @see NFR-005
 */
export interface IdGeneratorPort {
  generateId(): EntityId;
}

/**
 * Puerto de alertas sonoras y hápticas para cuarto oscuro.
 * @see REQ-038
 */
export interface AudioAlertPort {
  playAgitationStart(): void;
  playAgitationEnd(): void;
  playStepComplete(): void;
  vibrate(pattern: number | readonly number[]): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

/**
 * Puerto de transferencia de archivos locales para exportación/importación JSON.
 * @see REQ-042, REQ-043
 */
export interface FileTransferPort {
  downloadJson(filename: string, content: string): void;
  readTextFile(file: File): Promise<string>;
}

/**
 * Puerto de bloqueo de pantalla (Screen Wake Lock API) con degradación elegante.
 * @see REQ-038
 */
export interface WakeLockPort {
  acquire(): Promise<void>;
  release(): Promise<void>;
}
