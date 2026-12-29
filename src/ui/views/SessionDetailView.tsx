import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Camera,
  CheckCircle2,
  Pencil,
  Plus,
} from 'lucide-react';
import { selectSessionExposures } from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import type { CameraBody, EntityId, Exposure, Lens } from '../../domain/types';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  StatusBadge,
} from '../components/Primitives';
import { ExposureFormModal } from './ExposureFormModal';

/**
 * Propiedades de la vista de detalle de sesión fotográfica.
 * @see REQ-029..REQ-032 (AC-029.1..AC-032.2), NFR-004, NFR-008
 */
export interface SessionDetailViewProps {
  readonly sessionId: EntityId;
}

function formatBodyName(body: CameraBody | undefined): string {
  if (!body) {
    return 'Cuerpo no encontrado';
  }
  const nickname = body.nickname.trim().length > 0 ? ` (${body.nickname})` : '';
  return `${body.brand} ${body.model}${nickname}`;
}

function formatExposureLens(
  exposure: Exposure,
  body: CameraBody | undefined,
  lensById: ReadonlyMap<EntityId, Lens>,
): string {
  if (exposure.lensId === null) {
    if (body && !body.interchangeableLens && body.fixedLens !== null) {
      return `Integrado ${body.fixedLens.focalLengthMm} mm f/${body.fixedLens.maxAperture}`;
    }
    return 'Lente integrado';
  }
  const lens = lensById.get(exposure.lensId);
  if (!lens) {
    return 'Lente no encontrado';
  }
  const focal =
    lens.focalLengthMinMm === lens.focalLengthMaxMm
      ? `${lens.focalLengthMinMm} mm`
      : `${lens.focalLengthMinMm}-${lens.focalLengthMaxMm} mm`;
  return `${lens.brand} ${lens.model} (${focal})`;
}

/**
 * Vista de detalle operativo de una sesión fotográfica (analógica o digital).
 * Permite registrar, editar y anular exposiciones sin renumeración (INV-07),
 * aplicar el límite estricto de 1 toma activa en Gran Formato (INV-03),
 * mostrar advertencias no bloqueantes en rollos (REQ-030, AC-030.3) y
 * finalizar la sesión con transición atómica del rollo/placa (REQ-032).
 * @see REQ-029..REQ-032 (AC-029.1..AC-032.2), NFR-004, NFR-008
 */
export function SessionDetailView({ sessionId }: SessionDetailViewProps) {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const openSessionDetail = useCameraStudioStore(
    (state) => state.openSessionDetail,
  );
  const finishPhotoSession = useCameraStudioStore(
    (state) => state.finishPhotoSession,
  );
  const annulExposure = useCameraStudioStore((state) => state.annulExposure);

  const [exposureModalOpen, setExposureModalOpen] = useState<boolean>(false);
  const [editingExposure, setEditingExposure] = useState<Exposure | null>(null);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState<boolean>(false);
  const [annulTarget, setAnnulTarget] = useState<Exposure | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const session = useMemo(
    () => dataset.photoSessions.find((item) => item.id === sessionId) ?? null,
    [dataset.photoSessions, sessionId],
  );

  const kit = useMemo(
    () =>
      session
        ? (dataset.kits.find((item) => item.id === session.kitId) ?? null)
        : null,
    [dataset.kits, session],
  );

  const body = useMemo(
    () =>
      session
        ? (dataset.cameraBodies.find((item) => item.id === session.bodyId) ??
          null)
        : null,
    [dataset.cameraBodies, session],
  );

  const roll = useMemo(
    () =>
      session && session.filmRollId !== null
        ? (dataset.filmRolls.find((item) => item.id === session.filmRollId) ??
          null)
        : null,
    [dataset.filmRolls, session],
  );

  const frameFormat = useMemo(
    () =>
      session && session.frameFormatId !== null
        ? (dataset.negativeFormats.find(
            (item) => item.id === session.frameFormatId,
          ) ?? null)
        : null,
    [dataset.negativeFormats, session],
  );

  const lensById = useMemo(() => {
    const map = new Map<EntityId, Lens>();
    for (const lens of dataset.lenses) {
      map.set(lens.id, lens);
    }
    return map;
  }, [dataset.lenses]);

  const { exposures, activeCount, annulledCount } = useMemo(
    () => selectSessionExposures(dataset, sessionId),
    [dataset, sessionId],
  );

  const lastDigitalIso = useMemo(() => {
    if (!session || session.type !== 'Digital' || exposures.length === 0) {
      return null;
    }
    const lastActive = [...exposures]
      .reverse()
      .find((item) => item.status === 'Activa');
    const target = lastActive ?? exposures[exposures.length - 1];
    return target ? target.effectiveIso : null;
  }, [session, exposures]);

  if (!session) {
    return (
      <section className="space-y-4">
        <Button
          variant="secondary"
          onClick={() => openSessionDetail(null)}
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          Volver a Sesiones
        </Button>
        <EmptyState
          icon={<Camera className="h-6 w-6" aria-hidden="true" />}
          title="Sesión no encontrada"
          description="El registro solicitado no existe o no está disponible en los datos locales."
          action={
            <Button
              variant="primary"
              onClick={() => openSessionDetail(null)}
            >
              Volver a Sesiones
            </Button>
          }
        />
      </section>
    );
  }

  const isInProgress = session.status === 'En curso';
  const canEditExposures =
    session.status === 'En curso' || session.status === 'Finalizada';
  const isPlateLimitReached =
    session.type === 'Analógica' &&
    roll?.modality === 'Placa/Chasis' &&
    activeCount >= 1;
  const isRollCapacityReached =
    session.type === 'Analógica' &&
    roll?.modality === 'Rollo' &&
    activeCount >= roll.expectedExposures;
  const canOpenExposureModal = kit !== null && body !== null;

  const handleOpenNewExposure = () => {
    if (!canOpenExposureModal || isPlateLimitReached) {
      return;
    }
    setActionError(null);
    setEditingExposure(null);
    setExposureModalOpen(true);
  };

  const handleOpenEditExposure = (exposure: Exposure) => {
    if (!canOpenExposureModal) {
      return;
    }
    setActionError(null);
    setEditingExposure(exposure);
    setExposureModalOpen(true);
  };

  const handleCloseExposureModal = () => {
    setExposureModalOpen(false);
    setEditingExposure(null);
  };

  const handleConfirmFinish = async () => {
    setActionError(null);
    setActionLoading(true);
    try {
      await finishPhotoSession(session.id);
      setFinishConfirmOpen(false);
    } catch (error) {
      setFinishConfirmOpen(false);
      setActionError(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'No se pudo finalizar la sesión fotográfica.',
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmAnnul = async () => {
    if (!annulTarget) {
      return;
    }
    setActionError(null);
    setActionLoading(true);
    try {
      await annulExposure(annulTarget.id);
      setAnnulTarget(null);
    } catch (error) {
      setAnnulTarget(null);
      setActionError(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'No se pudo anular la exposición.',
      );
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="secondary"
          onClick={() => openSessionDetail(null)}
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          Volver a Sesiones
        </Button>

        {isInProgress ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setActionError(null);
                setFinishConfirmOpen(true);
              }}
              disabled={actionLoading}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Finalizar sesión
            </Button>
            <Button
              variant="primary"
              onClick={handleOpenNewExposure}
              disabled={!canOpenExposureModal || isPlateLimitReached}
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Nueva exposición
            </Button>
          </div>
        ) : null}
      </div>

      {actionError ? (
        <ErrorBanner
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      ) : null}

      <header className="rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold text-slate-50 sm:text-2xl break-words">
              {session.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={session.status} />
              <StatusBadge status={session.type} />
              {roll ? <StatusBadge status={roll.status} /> : null}
            </div>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Kit
            </dt>
            <dd className="mt-0.5 text-slate-100 break-words">
              {kit ? kit.name : 'Kit no encontrado'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Cuerpo
            </dt>
            <dd className="mt-0.5 text-slate-100 break-words">
              {formatBodyName(body ?? undefined)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Formato de cuadro
            </dt>
            <dd className="mt-0.5 text-slate-100 break-words">
              {frameFormat ? frameFormat.name : 'Sin especificar'}
            </dd>
          </div>
          {session.type === 'Analógica' ? (
            <div className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Rollo / Placa
              </dt>
              <dd className="mt-0.5 font-mono text-amber-200 break-words">
                {roll
                  ? `${roll.code} · ${roll.modality}`
                  : 'No encontrado'}
              </dd>
            </div>
          ) : null}
          {session.location.trim().length > 0 ? (
            <div className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Ubicación
              </dt>
              <dd className="mt-0.5 text-slate-100 break-words">
                {session.location}
              </dd>
            </div>
          ) : null}
          {session.notes.trim().length > 0 ? (
            <div className="min-w-0 sm:col-span-2 lg:col-span-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Notas
              </dt>
              <dd className="mt-0.5 text-slate-200 whitespace-pre-wrap break-words">
                {session.notes}
              </dd>
            </div>
          ) : null}
        </dl>
      </header>

      <div
        className={[
          'grid gap-3',
          roll ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2',
        ].join(' ')}
      >
        <div className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Exposiciones activas
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Anuladas
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-200">
            {annulledCount}
          </p>
        </div>
        {roll ? (
          <div className="col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 sm:col-span-1">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Capacidad esperada
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-amber-300">
              {roll.expectedExposures}
            </p>
          </div>
        ) : null}
      </div>

      {isInProgress && isPlateLimitReached ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-500/70 bg-amber-950/80 px-4 py-3 text-amber-100"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-300"
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 text-sm leading-5 break-words">
            Esta placa o chasis de Gran Formato ya tiene 1 exposición activa
            (límite máximo). Para registrar otra toma debes anular la exposición
            actual primero.
          </p>
        </div>
      ) : null}

      {isInProgress && isRollCapacityReached && roll ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-500/60 bg-amber-950/60 px-4 py-3 text-amber-100"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-300"
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 text-sm leading-5 break-words">
            Se alcanzó o superó la capacidad esperada del rollo (
            {roll.expectedExposures} exposiciones). Puedes seguir agregando
            fotogramas adicionales o finalizar la sesión cuando termines.
          </p>
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-100">
            Exposiciones ({exposures.length})
          </h2>
        </div>

        {exposures.length === 0 ? (
          <EmptyState
            icon={<Camera className="h-6 w-6" aria-hidden="true" />}
            title="Sin exposiciones registradas"
            description={
              isInProgress
                ? 'Registra la primera exposición de esta sesión o finalízala si no hubo tomas.'
                : 'Esta sesión se finalizó sin exposiciones registradas.'
            }
            action={
              isInProgress ? (
                <Button
                  variant="primary"
                  onClick={handleOpenNewExposure}
                  disabled={!canOpenExposureModal || isPlateLimitReached}
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Nueva exposición
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ol className="space-y-3">
            {exposures.map((exposure) => {
              const isAnnulled = exposure.status === 'Anulada';
              return (
                <li
                  key={exposure.id}
                  className={[
                    'rounded-xl border p-4 transition-colors',
                    isAnnulled
                      ? 'border-slate-800 bg-slate-900/50 text-slate-400 opacity-80'
                      : 'border-slate-700 bg-slate-900 text-slate-100',
                  ].join(' ')}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={[
                            'font-mono text-base font-bold tabular-nums',
                            isAnnulled
                              ? 'text-slate-400 line-through'
                              : 'text-amber-300',
                          ].join(' ')}
                        >
                          #{exposure.frameNumber}
                        </span>
                        <StatusBadge status={exposure.status} />
                        <span className="text-sm font-medium break-words">
                          {formatExposureLens(
                            exposure,
                            body ?? undefined,
                            lensById,
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
                        <span>
                          <strong className="font-semibold text-slate-300">
                            ISO:
                          </strong>{' '}
                          {exposure.effectiveIso}
                        </span>
                        {exposure.shutterSpeed.trim().length > 0 ? (
                          <span>
                            <strong className="font-semibold text-slate-300">
                              Obturador:
                            </strong>{' '}
                            {exposure.shutterSpeed}
                          </span>
                        ) : null}
                        {exposure.aperture.trim().length > 0 ? (
                          <span>
                            <strong className="font-semibold text-slate-300">
                              Apertura:
                            </strong>{' '}
                            {exposure.aperture}
                          </span>
                        ) : null}
                        {exposure.exposureCompensation.trim().length > 0 ? (
                          <span>
                            <strong className="font-semibold text-slate-300">
                              EV:
                            </strong>{' '}
                            {exposure.exposureCompensation}
                          </span>
                        ) : null}
                        {exposure.filter.trim().length > 0 ? (
                          <span className="break-words">
                            <strong className="font-semibold text-slate-300">
                              Filtro:
                            </strong>{' '}
                            {exposure.filter}
                          </span>
                        ) : null}
                      </div>

                      {exposure.notes.trim().length > 0 ? (
                        <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">
                          {exposure.notes}
                        </p>
                      ) : null}
                    </div>

                    {canEditExposures || !isAnnulled ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {canEditExposures ? (
                          <Button
                            variant="secondary"
                            onClick={() => handleOpenEditExposure(exposure)}
                            disabled={!canOpenExposureModal || actionLoading}
                            aria-label={`Editar exposición #${exposure.frameNumber}`}
                          >
                            <Pencil
                              className="h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            Editar
                          </Button>
                        ) : null}
                        {!isAnnulled ? (
                          <Button
                            variant="danger"
                            onClick={() => {
                              setActionError(null);
                              setAnnulTarget(exposure);
                            }}
                            disabled={actionLoading}
                            aria-label={`Anular exposición #${exposure.frameNumber}`}
                          >
                            <Ban
                              className="h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            Anular
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {kit && body ? (
        <ExposureFormModal
          open={exposureModalOpen}
          session={session}
          kit={kit}
          body={body}
          roll={roll}
          activeCount={activeCount}
          lastDigitalIso={lastDigitalIso}
          editingExposure={editingExposure}
          onClose={handleCloseExposureModal}
        />
      ) : null}

      <ConfirmDialog
        open={finishConfirmOpen}
        title="Finalizar sesión fotográfica"
        confirmLabel="Finalizar sesión"
        cancelLabel="Cancelar"
        confirmVariant="primary"
        loading={actionLoading}
        onCancel={() => setFinishConfirmOpen(false)}
        onConfirm={handleConfirmFinish}
        message={
          <div className="space-y-2">
            <p>
              ¿Confirmas que deseas finalizar la sesión{' '}
              <strong>&ldquo;{session.title}&rdquo;</strong>?
            </p>
            {session.type === 'Analógica' && roll ? (
              <p>
                El rollo o placa{' '}
                <strong className="font-mono text-amber-200">
                  {roll.code}
                </strong>{' '}
                pasará automáticamente al estado{' '}
                <strong>Expuesto (Por revelar)</strong>.
              </p>
            ) : (
              <p>
                La sesión digital pasará a estado <strong>Finalizada</strong> y
                se conservarán todas sus exposiciones.
              </p>
            )}
            {activeCount === 0 ? (
              <p className="text-amber-200">
                Nota: esta sesión no tiene exposiciones activas registradas, pero
                igualmente puede finalizarse.
              </p>
            ) : null}
          </div>
        }
      />

      <ConfirmDialog
        open={annulTarget !== null}
        title="Anular exposición"
        confirmLabel="Anular exposición"
        cancelLabel="Cancelar"
        confirmVariant="danger"
        loading={actionLoading}
        onCancel={() => setAnnulTarget(null)}
        onConfirm={handleConfirmAnnul}
        message={
          annulTarget ? (
            <p>
              ¿Deseas marcar la exposición{' '}
              <strong className="font-mono">
                #{annulTarget.frameNumber}
              </strong>{' '}
              como <strong>Anulada</strong>? Seguirá visible en el historial y
              los demás fotogramas no se renumerarán.
            </p>
          ) : null
        }
      />
    </section>
  );
}
