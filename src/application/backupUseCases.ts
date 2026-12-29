// src/application/backupUseCases.ts

import {
  createBackupFile,
  parseAndValidateBackupJson,
  serializeBackupFile,
} from '../domain/backupValidator';
import { BackupValidationError } from '../domain/errors';
import type {
  BackupFile,
  BackupValidationResult,
  CameraStudioDataset,
} from '../domain/types';
import type { AppDependencies } from './appServices';

/**
 * Resultado de la exportación manual de un respaldo JSON completo.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1, AC-043.2), REQ-044 (AC-044.1), NFR-007
 */
export interface ExportBackupResult {
  readonly filename: string;
  readonly json: string;
  readonly backup: BackupFile;
}

/**
 * Exporta el 100 % del conjunto de datos local (incluyendo registros archivados,
 * anulados y `codeSequences`) en un archivo JSON descargable con marca temporal
 * ISO 8601 UTC.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1, AC-043.2), REQ-044 (AC-044.1), NFR-007
 */
export function exportBackupUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
): ExportBackupResult {
  const exportedAt = deps.clock.nowIso();
  const backup = createBackupFile(dataset, exportedAt);
  const json = serializeBackupFile(backup);
  const datePart = exportedAt.slice(0, 10);
  const filename = `camera-studio-backup-${datePart}.json`;

  deps.fileTransfer.downloadJson(filename, json);

  return { filename, json, backup };
}

/**
 * Lee y valida exhaustivamente un archivo de respaldo JSON sin modificar el
 * repositorio local. Permite mostrar el resumen previo o cancelar la operación
 * de forma segura antes de restaurar.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1, AC-043.2), REQ-044 (AC-044.1), NFR-007
 */
export async function inspectBackupFileUseCase(
  file: File,
  deps: AppDependencies,
): Promise<BackupValidationResult> {
  const rawText = await deps.fileTransfer.readTextFile(file);
  return parseAndValidateBackupJson(rawText);
}

/**
 * Valida (si se recibe texto JSON sin procesar) y restaura atómicamente todos
 * los datos del respaldo en IndexedDB mediante `replaceAllData`. Si la
 * validación falla, lanza `BackupValidationError` sin alterar la base actual.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1, AC-043.2), REQ-044 (AC-044.1), NFR-007
 */
export async function restoreBackupUseCase(
  rawJsonOrValidation: string | BackupValidationResult,
  deps: AppDependencies,
): Promise<CameraStudioDataset> {
  const validation =
    typeof rawJsonOrValidation === 'string'
      ? parseAndValidateBackupJson(rawJsonOrValidation)
      : rawJsonOrValidation;

  if (!validation.valid || validation.backup === null) {
    throw new BackupValidationError(validation.errors);
  }

  await deps.repository.replaceAllData(
    validation.backup.data,
    deps.clock.nowIso(),
  );

  return validation.backup.data;
}
