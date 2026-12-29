import { useId, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { useCameraStudioStore } from '../../application/store';
import type {
  BackupValidationResult,
  CameraStudioDataset,
  DatasetEntityKey,
  IsoTimestamp,
} from '../../domain/types';
import { Button, ConfirmDialog, ErrorBanner } from '../components/Primitives';

const COLLECTION_ORDER: readonly DatasetEntityKey[] = [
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
];

const COLLECTION_LABELS: Readonly<Record<DatasetEntityKey, string>> = {
  negativeFormats: 'Formatos de negativo / sensor',
  lensMounts: 'Monturas de lente',
  accessoryTypes: 'Tipos de accesorios',
  filmManufacturers: 'Fabricantes de película',
  filmStocks: 'Tipos de película',
  devProcesses: 'Procesos de revelado',
  devFormulas: 'Fórmulas de revelado',
  suppliers: 'Proveedores',
  cameraBodies: 'Cuerpos / cámaras',
  lenses: 'Lentes',
  accessories: 'Accesorios',
  kits: 'Kits',
  codeSequences: 'Secuencias de código',
  filmRolls: 'Rollos / placas',
  photoSessions: 'Sesiones fotográficas',
  exposures: 'Exposiciones',
  devSessions: 'Sesiones de revelado',
};

interface ExportFeedback {
  readonly filename: string;
  readonly exportedAt: IsoTimestamp;
  readonly totalRecords: number;
}

interface RestoreFeedback {
  readonly filename: string;
  readonly exportedAt: IsoTimestamp;
  readonly totalRecords: number;
}

function computeDatasetCounts(
  dataset: CameraStudioDataset,
): { readonly counts: Record<DatasetEntityKey, number>; readonly total: number } {
  const counts = {} as Record<DatasetEntityKey, number>;
  let total = 0;
  for (const key of COLLECTION_ORDER) {
    const length = dataset[key].length;
    counts[key] = length;
    total += length;
  }
  return { counts, total };
}

function formatUtcTimestamp(iso: IsoTimestamp): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Vista de exportación e importación atómica de respaldos locales en JSON.
 * No realiza sincronización en la nube ni llamadas de red.
 * @see REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), REQ-045 (AC-045.4), NFR-008
 */
export function BackupView() {
  const fileInputId = useId();
  const dataset = useCameraStudioStore((state) => state.dataset);
  const exportBackup = useCameraStudioStore((state) => state.exportBackup);
  const inspectBackupFile = useCameraStudioStore(
    (state) => state.inspectBackupFile,
  );
  const restoreBackup = useCameraStudioStore((state) => state.restoreBackup);

  const [exportFeedback, setExportFeedback] = useState<ExportFeedback | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);

  const [inspecting, setInspecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [validationResult, setValidationResult] =
    useState<BackupValidationResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [restoreFeedback, setRestoreFeedback] =
    useState<RestoreFeedback | null>(null);

  const localStats = useMemo(() => computeDatasetCounts(dataset), [dataset]);

  const handleExport = () => {
    setExportError(null);
    setExportFeedback(null);
    try {
      const result = exportBackup();
      setExportFeedback({
        filename: result.filename,
        exportedAt: result.backup.exportedAt,
        totalRecords: computeDatasetCounts(result.backup.data).total,
      });
    } catch (error) {
      setExportError(
        extractErrorMessage(error, 'No se pudo exportar el respaldo JSON.'),
      );
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Permite volver a seleccionar el mismo archivo tras una validación o cancelación.
    event.target.value = '';
    if (!file) {
      return;
    }

    setImportError(null);
    setRestoreFeedback(null);
    setValidationResult(null);
    setConfirmOpen(false);
    setSelectedFilename(file.name);
    setInspecting(true);

    try {
      const result = await inspectBackupFile(file);
      setValidationResult(result);
      if (result.valid && result.summary !== null) {
        setConfirmOpen(true);
      }
    } catch (error) {
      setImportError(
        extractErrorMessage(
          error,
          'No se pudo leer el archivo seleccionado. Tus datos locales no fueron modificados.',
        ),
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleCancelRestore = () => {
    if (restoring) {
      return;
    }
    setConfirmOpen(false);
    setValidationResult(null);
    setSelectedFilename(null);
  };

  const handleConfirmRestore = async () => {
    if (
      !validationResult ||
      !validationResult.valid ||
      validationResult.summary === null
    ) {
      return;
    }

    const summary = validationResult.summary;
    const filename = selectedFilename ?? 'respaldo.json';
    setRestoring(true);
    setImportError(null);

    try {
      await restoreBackup(validationResult);
      setConfirmOpen(false);
      setValidationResult(null);
      setSelectedFilename(null);
      setRestoreFeedback({
        filename,
        exportedAt: summary.exportedAt,
        totalRecords: summary.totalRecords,
      });
    } catch (error) {
      setConfirmOpen(false);
      setImportError(
        extractErrorMessage(
          error,
          'La restauración falló y tus datos locales permanecen intactos.',
        ),
      );
    } finally {
      setRestoring(false);
    }
  };

  const validSummary =
    validationResult && validationResult.valid
      ? validationResult.summary
      : null;

  return (
    <section
      aria-labelledby="backup-view-heading"
      className="mx-auto w-full max-w-5xl min-w-0 space-y-6"
    >
      <header className="space-y-2">
        <h1
          id="backup-view-heading"
          className="text-xl font-bold text-slate-50 sm:text-2xl break-words"
        >
          Respaldo y restauración local
        </h1>
        <p className="text-sm leading-relaxed text-slate-300 sm:text-base break-words">
          Todos los datos de Camera Studio se guardan únicamente en este
          dispositivo. Exporta una copia completa en formato JSON para
          conservar tu inventario o transferirla manualmente a otro navegador.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Tarjeta de exportación */}
        <article className="flex min-w-0 flex-col rounded-2xl border border-slate-700 bg-slate-900/90 p-4 shadow-sm sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-600/60 bg-amber-950/70 text-amber-300">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-50 break-words">
                Exportar respaldo JSON
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-300 break-words">
                Genera un archivo local con el 100 % de tus datos: catálogos
                maestros, equipo, kits, rollos/placas, sesiones, exposiciones,
                sesiones de revelado, registros archivados o anulados y las{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-amber-200">
                  codeSequences
                </code>
                .
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-200">
                <Database
                  className="h-4 w-4 text-amber-400"
                  aria-hidden="true"
                />
                Registros locales actuales
              </span>
              <span className="rounded-full border border-amber-600/60 bg-amber-950/80 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                {localStats.total} en total
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2 sm:text-sm">
              {COLLECTION_ORDER.map((key) => (
                <div
                  key={key}
                  className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-900 py-1"
                >
                  <dt className="min-w-0 truncate text-slate-300">
                    {COLLECTION_LABELS[key]}
                  </dt>
                  <dd className="shrink-0 font-mono font-semibold text-slate-100">
                    {localStats.counts[key]}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-5 flex flex-col gap-3">
            <Button
              variant="primary"
              size="lg"
              onClick={handleExport}
              className="w-full sm:w-auto sm:self-start"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              Exportar respaldo JSON
            </Button>

            {exportError ? (
              <ErrorBanner
                message={exportError}
                onDismiss={() => setExportError(null)}
              />
            ) : null}

            {exportFeedback ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-start gap-3 rounded-xl border border-emerald-700 bg-emerald-950/85 px-4 py-3 text-emerald-100"
              >
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold text-emerald-50">
                    Respaldo exportado correctamente
                  </p>
                  <p className="break-all text-emerald-200">
                    Archivo:{' '}
                    <span className="font-mono font-semibold text-white">
                      {exportFeedback.filename}
                    </span>
                  </p>
                  <p className="text-xs text-emerald-200/90 break-words">
                    Fecha: {formatUtcTimestamp(exportFeedback.exportedAt)} ·{' '}
                    {exportFeedback.totalRecords} registros incluidos
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </article>

        {/* Tarjeta de importación */}
        <article className="flex min-w-0 flex-col rounded-2xl border border-slate-700 bg-slate-900/90 p-4 shadow-sm sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-700/70 bg-sky-950/70 text-sky-300">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-50 break-words">
                Importar respaldo JSON
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-300 break-words">
                Selecciona un archivo{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200">
                  .json
                </code>{' '}
                exportado previamente por Camera Studio. Se validará por
                completo antes de solicitar tu confirmación para reemplazar los
                datos locales.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-amber-700/60 bg-amber-950/35 px-4 py-3 text-sm text-amber-100">
            <div className="flex items-start gap-2.5">
              <ShieldAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <p className="leading-relaxed break-words">
                Restaurar un respaldo válido{' '}
                <strong className="font-semibold text-amber-200">
                  reemplaza el 100 % de los datos locales
                </strong>{' '}
                en una única transacción atómica. Si el archivo tiene errores o
                cancelas la confirmación, tus datos actuales no se modificarán.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <input
                id={fileInputId}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                disabled={inspecting || restoring}
                className="sr-only"
                aria-label="Seleccionar archivo de respaldo JSON"
              />
              <label
                htmlFor={fileInputId}
                className={[
                  'inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border px-5 py-3 text-base font-medium transition-colors sm:w-auto',
                  'border-slate-500 bg-slate-800 text-slate-100 hover:bg-slate-700 active:bg-slate-700',
                  'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-400',
                  inspecting || restoring ? 'cursor-not-allowed opacity-60' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <FileJson className="h-5 w-5 text-amber-300" aria-hidden="true" />
                {inspecting
                  ? 'Validando archivo…'
                  : 'Seleccionar archivo JSON'}
              </label>
            </div>

            {importError ? (
              <ErrorBanner
                message={importError}
                onDismiss={() => setImportError(null)}
              />
            ) : null}

            {validationResult && !validationResult.valid ? (
              <div className="space-y-3 rounded-xl border border-red-500/70 bg-red-950/60 p-4">
                <ErrorBanner
                  message={
                    selectedFilename
                      ? `El archivo "${selectedFilename}" no es un respaldo válido. Tus datos locales NO fueron modificados.`
                      : 'El archivo seleccionado no es un respaldo válido. Tus datos locales NO fueron modificados.'
                  }
                />
                <div className="space-y-2 text-sm text-red-100">
                  <p className="font-semibold text-red-50">
                    Errores detectados ({validationResult.errors.length}):
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-red-100 break-words">
                    {validationResult.errors.map((err, index) => (
                      <li key={`${index}-${err}`}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            {validSummary ? (
              <div
                aria-label="Resumen del respaldo válido"
                className="space-y-3 rounded-xl border border-sky-700/80 bg-slate-950/80 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <h3 className="text-sm font-semibold text-sky-200 break-words">
                    Resumen previo del archivo válido
                  </h3>
                  <span className="rounded-full border border-sky-700 bg-sky-950 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
                    {validSummary.totalRecords} registros
                  </span>
                </div>
                <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 sm:text-sm">
                  <div>
                    <dt className="text-slate-400">Versión de esquema</dt>
                    <dd className="font-mono font-semibold text-slate-100">
                      v{validSummary.schemaVersion}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Fecha de exportación</dt>
                    <dd className="font-mono text-slate-100 break-words">
                      {formatUtcTimestamp(validSummary.exportedAt)}
                    </dd>
                  </div>
                </dl>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-slate-800 pt-2 text-xs sm:grid-cols-2">
                  {COLLECTION_ORDER.map((key) => (
                    <div
                      key={key}
                      className="flex min-w-0 items-center justify-between gap-2 py-0.5"
                    >
                      <dt className="min-w-0 truncate text-slate-300">
                        {COLLECTION_LABELS[key]}
                      </dt>
                      <dd className="shrink-0 font-mono font-semibold text-slate-100">
                        {validSummary.counts[key]}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="danger"
                    onClick={() => setConfirmOpen(true)}
                  >
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    Confirmar restauración
                  </Button>
                  <Button variant="secondary" onClick={handleCancelRestore}>
                    Cancelar importación
                  </Button>
                </div>
              </div>
            ) : null}

            {restoreFeedback ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-start gap-3 rounded-xl border border-emerald-700 bg-emerald-950/85 px-4 py-3 text-emerald-100"
              >
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold text-emerald-50">
                    Respaldo restaurado correctamente
                  </p>
                  <p className="break-all text-emerald-200">
                    Archivo:{' '}
                    <span className="font-mono font-semibold text-white">
                      {restoreFeedback.filename}
                    </span>
                  </p>
                  <p className="text-xs text-emerald-200/90 break-words">
                    {restoreFeedback.totalRecords} registros cargados ·
                    Exportado el {formatUtcTimestamp(restoreFeedback.exportedAt)}
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </article>
      </div>

      <ConfirmDialog
        open={confirmOpen && validSummary !== null}
        title="¿Reemplazar el 100 % de los datos locales?"
        confirmLabel="Sí, reemplazar todos los datos"
        cancelLabel="Cancelar y conservar datos"
        confirmVariant="danger"
        loading={restoring}
        onConfirm={() => {
          void handleConfirmRestore();
        }}
        onCancel={handleCancelRestore}
        message={
          validSummary ? (
            <div className="space-y-3">
              <p>
                Esta acción{' '}
                <strong className="font-semibold text-red-200">
                  reemplazará el 100 % de los datos locales
                </strong>{' '}
                por el contenido del respaldo{' '}
                <span className="font-mono font-semibold text-white break-all">
                  {selectedFilename ?? 'respaldo.json'}
                </span>
                .
              </p>
              <dl className="grid grid-cols-2 gap-2 rounded-lg border border-slate-700 bg-slate-950/80 p-3 text-xs">
                <div>
                  <dt className="text-slate-400">Esquema</dt>
                  <dd className="font-mono font-semibold text-slate-100">
                    v{validSummary.schemaVersion}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Total registros</dt>
                  <dd className="font-mono font-semibold text-amber-300">
                    {validSummary.totalRecords}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-400">Exportado el</dt>
                  <dd className="font-mono text-slate-100">
                    {formatUtcTimestamp(validSummary.exportedAt)}
                  </dd>
                </div>
              </dl>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs">
                <dl className="space-y-1">
                  {COLLECTION_ORDER.map((key) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2"
                    >
                      <dt className="min-w-0 truncate text-slate-300">
                        {COLLECTION_LABELS[key]}
                      </dt>
                      <dd className="shrink-0 font-mono font-semibold text-slate-100">
                        {validSummary.counts[key]}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="text-xs text-slate-300">
                Si cancelas, tus {localStats.total} registros locales actuales
                permanecerán sin cambios.
              </p>
            </div>
          ) : null
        }
      />
    </section>
  );
}
