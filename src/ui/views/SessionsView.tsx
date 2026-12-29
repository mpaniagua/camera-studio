import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Camera,
  Film,
  FolderOpen,
  Layers,
  MapPin,
  Plus,
  Search,
} from 'lucide-react';
import {
  selectSessionExposures,
  selectSortedSessions,
} from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import type {
  BodyTechnology,
  EntityId,
  PhotoSession,
  SessionStatus,
} from '../../domain/types';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  StatusBadge,
} from '../components/Primitives';
import { SessionStartModal } from './SessionStartModal';

const CONTROL_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Vista principal de entrada de Camera Studio con listado priorizado de
 * sesiones fotográficas (`En curso` arriba), filtros reactivos, creación con
 * Kits/Rollos al vuelo y archivado/restauración lógica (`INV-07`).
 * @see REQ-018, REQ-019, REQ-025..REQ-028, REQ-033, NFR-004, NFR-008
 */
export function SessionsView() {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const openSessionDetail = useCameraStudioStore(
    (state) => state.openSessionDetail,
  );
  const archivePhotoSession = useCameraStudioStore(
    (state) => state.archivePhotoSession,
  );

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<BodyTechnology | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<SessionStatus | 'all'>(
    'all',
  );
  const [kitFilter, setKitFilter] = useState<EntityId | 'all'>('all');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [startModalOpen, setStartModalOpen] = useState(false);
  const [pendingArchiveAction, setPendingArchiveAction] = useState<{
    readonly session: PhotoSession;
    readonly archived: boolean;
  } | null>(null);
  const [archiving, setArchiving] = useState(false);

  const kitById = useMemo(
    () => new Map(dataset.kits.map((kit) => [kit.id, kit])),
    [dataset.kits],
  );
  const bodyById = useMemo(
    () => new Map(dataset.cameraBodies.map((body) => [body.id, body])),
    [dataset.cameraBodies],
  );
  const rollById = useMemo(
    () => new Map(dataset.filmRolls.map((roll) => [roll.id, roll])),
    [dataset.filmRolls],
  );

  const sessions = useMemo(
    () =>
      selectSortedSessions(dataset, {
        query,
        type: typeFilter,
        status: statusFilter,
        kitId: kitFilter,
        includeArchived,
      }),
    [dataset, query, typeFilter, statusFilter, kitFilter, includeArchived],
  );

  const activeCount = useMemo(
    () =>
      dataset.photoSessions.filter((session) => session.status === 'En curso')
        .length,
    [dataset.photoSessions],
  );

  const handleConfirmArchive = async () => {
    if (!pendingArchiveAction) {
      return;
    }
    setArchiving(true);
    try {
      await archivePhotoSession(
        pendingArchiveAction.session.id,
        pendingArchiveAction.archived,
      );
      setPendingArchiveAction(null);
    } finally {
      setArchiving(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-50 sm:text-2xl">
            Sesiones fotográficas
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            {activeCount === 1
              ? '1 sesión en curso'
              : `${activeCount} sesiones en curso`}{' '}
            · {sessions.length}{' '}
            {sessions.length === 1 ? 'resultado visible' : 'resultados visibles'}
          </p>
        </div>

        <Button
          variant="primary"
          size="lg"
          onClick={() => setStartModalOpen(true)}
          className="w-full sm:w-auto"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Nueva sesión</span>
        </Button>
      </header>

      {/* Filtros y búsqueda */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <label htmlFor="sessions-search" className="sr-only">
              Buscar por título, ubicación o código de rollo
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="sessions-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar título, lugar o rollo…"
              className={[CONTROL_CLASS, 'pl-9'].join(' ')}
            />
          </div>

          <div>
            <label htmlFor="sessions-filter-type" className="sr-only">
              Filtrar por tipo de sesión
            </label>
            <select
              id="sessions-filter-type"
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as BodyTechnology | 'all')
              }
              className={CONTROL_CLASS}
            >
              <option value="all">Todos los tipos</option>
              <option value="Analógica">Analógica</option>
              <option value="Digital">Digital</option>
            </select>
          </div>

          <div>
            <label htmlFor="sessions-filter-status" className="sr-only">
              Filtrar por estado de sesión
            </label>
            <select
              id="sessions-filter-status"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as SessionStatus | 'all')
              }
              className={CONTROL_CLASS}
            >
              <option value="all">Todos los estados</option>
              <option value="En curso">En curso</option>
              <option value="Finalizada">Finalizada</option>
              <option value="Archivada">Archivada</option>
            </select>
          </div>

          <div>
            <label htmlFor="sessions-filter-kit" className="sr-only">
              Filtrar por kit
            </label>
            <select
              id="sessions-filter-kit"
              value={kitFilter}
              onChange={(event) => setKitFilter(event.target.value)}
              className={CONTROL_CLASS}
            >
              <option value="all">Todos los kits</option>
              {dataset.kits.map((kit) => (
                <option key={kit.id} value={kit.id}>
                  {kit.name}
                  {kit.status === 'Archivado' ? ' (Archivado)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-slate-200 select-none">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
            className="h-4 w-4 accent-amber-500"
          />
          <span>Mostrar archivadas</span>
        </label>
      </div>

      {/* Listado de sesiones */}
      {sessions.length === 0 ? (
        <EmptyState
          icon={<Camera className="h-6 w-6" aria-hidden="true" />}
          title="No hay sesiones para mostrar"
          description={
            dataset.photoSessions.length === 0
              ? 'Inicia tu primera sesión fotográfica para registrar equipo, rollo y exposiciones.'
              : 'Prueba ajustando la búsqueda o los filtros seleccionados.'
          }
          action={
            dataset.photoSessions.length === 0 ? (
              <Button
                variant="primary"
                onClick={() => setStartModalOpen(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva sesión</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sessions.map((session) => {
            const isInProgress = session.status === 'En curso';
            const kit = kitById.get(session.kitId);
            const body = bodyById.get(session.bodyId);
            const roll =
              session.filmRollId !== null
                ? rollById.get(session.filmRollId)
                : undefined;
            const exposureSummary = selectSessionExposures(dataset, session.id);

            return (
              <li
                key={session.id}
                className={[
                  'flex min-w-0 flex-col justify-between gap-4 rounded-xl border p-4 transition-colors',
                  isInProgress
                    ? 'border-amber-500/80 bg-slate-900 shadow-lg shadow-amber-950/20'
                    : 'border-slate-700/80 bg-slate-900/85',
                ].join(' ')}
              >
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="min-w-0 text-base font-semibold text-slate-50 break-words">
                      {session.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={session.status} />
                      <StatusBadge status={session.type} />
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 gap-2 text-sm text-slate-300 sm:grid-cols-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Camera
                        className="h-4 w-4 shrink-0 text-amber-400"
                        aria-hidden="true"
                      />
                      <dd className="min-w-0 truncate">
                        {kit?.name ?? 'Kit'}
                        {body ? ` · ${body.brand} ${body.model}` : ''}
                      </dd>
                    </div>

                    {roll ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <Film
                          className="h-4 w-4 shrink-0 text-amber-400"
                          aria-hidden="true"
                        />
                        <dd className="min-w-0 truncate font-mono text-slate-100">
                          {roll.code}
                        </dd>
                      </div>
                    ) : null}

                    <div className="flex min-w-0 items-center gap-2">
                      <Layers
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <dd className="min-w-0">
                        <span className="font-semibold text-slate-100">
                          {exposureSummary.activeCount}
                        </span>{' '}
                        {exposureSummary.activeCount === 1
                          ? 'exposición'
                          : 'exposiciones'}
                        {exposureSummary.annulledCount > 0
                          ? ` (${exposureSummary.annulledCount} anulada${exposureSummary.annulledCount === 1 ? '' : 's'})`
                          : ''}
                      </dd>
                    </div>

                    <div className="flex min-w-0 items-center gap-2">
                      <Calendar
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <dd className="min-w-0 truncate">
                        {formatSessionDate(session.startedAt)}
                      </dd>
                    </div>

                    {session.location.trim().length > 0 ? (
                      <div className="flex min-w-0 items-center gap-2 sm:col-span-2">
                        <MapPin
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <dd className="min-w-0 break-words">
                          {session.location}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                  {session.status === 'Finalizada' ? (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setPendingArchiveAction({
                          session,
                          archived: true,
                        })
                      }
                    >
                      <Archive className="h-4 w-4" aria-hidden="true" />
                      <span>Archivar</span>
                    </Button>
                  ) : null}

                  {session.status === 'Archivada' ? (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setPendingArchiveAction({
                          session,
                          archived: false,
                        })
                      }
                    >
                      <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                      <span>Restaurar</span>
                    </Button>
                  ) : null}

                  <Button
                    variant={isInProgress ? 'primary' : 'secondary'}
                    onClick={() => openSessionDetail(session.id)}
                  >
                    <FolderOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Abrir</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <SessionStartModal
        open={startModalOpen}
        onClose={() => setStartModalOpen(false)}
        onCreated={(sessionId) => openSessionDetail(sessionId)}
      />

      <ConfirmDialog
        open={pendingArchiveAction !== null}
        title={
          pendingArchiveAction?.archived
            ? 'Archivar sesión'
            : 'Restaurar sesión'
        }
        message={
          pendingArchiveAction?.archived ? (
            <p>
              La sesión{' '}
              <strong className="text-slate-50">
                {pendingArchiveAction.session.title}
              </strong>{' '}
              se ocultará de la vista principal, pero conservará intactas sus
              exposiciones y el estado de su rollo o placa. Podrás restaurarla
              cuando quieras.
            </p>
          ) : (
            <p>
              La sesión{' '}
              <strong className="text-slate-50">
                {pendingArchiveAction?.session.title}
              </strong>{' '}
              volverá al estado <strong>Finalizada</strong> y será visible en el
              listado principal.
            </p>
          )
        }
        confirmLabel={
          pendingArchiveAction?.archived ? 'Archivar' : 'Restaurar'
        }
        loading={archiving}
        onConfirm={handleConfirmArchive}
        onCancel={() => setPendingArchiveAction(null)}
      />
    </section>
  );
}
