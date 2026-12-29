import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ClipboardList,
  FlaskConical,
  Plus,
  Timer,
} from 'lucide-react';
import {
  selectActiveDevSession,
  selectPendingDevRolls,
} from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import type { EntityId } from '../../domain/types';
import {
  Button,
  EmptyState,
  StatusBadge,
} from '../components/Primitives';
import { DevSessionSetupModal } from './DevSessionSetupModal';

function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('es', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

function formatPushPull(stops: number): string {
  if (stops === 0) {
    return '0 EV';
  }
  return `${stops > 0 ? '+' : ''}${stops} EV`;
}

/**
 * Vista principal de Revelado Casero: tarjeta de reanudación de sesión activa,
 * cola de rollos y placas pendientes de revelado (solo analógicas expuestas),
 * acceso al modal de nueva tanda y bitácora histórica de revelados completados.
 * @see REQ-034 (AC-034.1), REQ-035 (AC-035.1), REQ-036 (AC-036.1), REQ-040 (AC-040.1), REQ-041, NFR-004, NFR-008
 */
export function DevelopingView() {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const openSessionDetail = useCameraStudioStore(
    (state) => state.openSessionDetail,
  );
  const openDevTimer = useCameraStudioStore((state) => state.openDevTimer);

  const [selectedRollIds, setSelectedRollIds] = useState<EntityId[]>([]);
  const [setupOpen, setSetupOpen] = useState(false);

  const activeDev = useMemo(() => selectActiveDevSession(dataset), [dataset]);
  const pendingRolls = useMemo(() => selectPendingDevRolls(dataset), [dataset]);

  const stockById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.filmStocks)[number]>();
    for (const stock of dataset.filmStocks) {
      map.set(stock.id, stock);
    }
    return map;
  }, [dataset.filmStocks]);

  const processById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.devProcesses)[number]>();
    for (const process of dataset.devProcesses) {
      map.set(process.id, process);
    }
    return map;
  }, [dataset.devProcesses]);

  const formulaById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.devFormulas)[number]>();
    for (const formula of dataset.devFormulas) {
      map.set(formula.id, formula);
    }
    return map;
  }, [dataset.devFormulas]);

  const rollById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.filmRolls)[number]>();
    for (const roll of dataset.filmRolls) {
      map.set(roll.id, roll);
    }
    return map;
  }, [dataset.filmRolls]);

  const completedDevSessions = useMemo(() => {
    return dataset.devSessions
      .filter((session) => session.status === 'Completada')
      .sort((a, b) => {
        const dateA = a.completedAt ?? a.startedAt;
        const dateB = b.completedAt ?? b.startedAt;
        if (dateA < dateB) {
          return 1;
        }
        if (dateA > dateB) {
          return -1;
        }
        return 0;
      });
  }, [dataset.devSessions]);

  const validSelectedRollIds = useMemo(() => {
    const pendingSet = new Set(pendingRolls.map((roll) => roll.id));
    return selectedRollIds.filter((id) => pendingSet.has(id));
  }, [selectedRollIds, pendingRolls]);

  const handleToggleQueueRoll = (rollId: EntityId) => {
    setSelectedRollIds((prev) =>
      prev.includes(rollId)
        ? prev.filter((id) => id !== rollId)
        : [...prev, rollId],
    );
  };

  const handleOpenSetup = () => {
    setSetupOpen(true);
  };

  const handleCloseSetup = () => {
    setSetupOpen(false);
    setSelectedRollIds([]);
  };

  const activeStepIndex = activeDev?.timerState?.activeStepIndex ?? 0;
  const activeStep = activeDev ? activeDev.steps[activeStepIndex] : undefined;

  return (
    <div className="space-y-8 pb-8">
      {/* Encabezado */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            Revelado casero
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Gestiona la cola de rollos y placas pendientes, conduce procesos con
            temporizador o consulta la bitácora de tandas completadas.
          </p>
        </div>

        <Button
          variant="primary"
          size="lg"
          onClick={handleOpenSetup}
          className="w-full shrink-0 sm:w-auto"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          Nueva tanda de revelado
          {validSelectedRollIds.length > 0
            ? ` (${validSelectedRollIds.length})`
            : ''}
        </Button>
      </div>

      {/* Tarjeta de reanudación de sesión activa */}
      {activeDev !== null ? (
        <section
          aria-label="Sesión de revelado activa"
          className="rounded-xl border border-amber-500/70 bg-amber-950/40 p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Timer className="h-5 w-5 text-amber-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-amber-100">
                  Temporizador activo
                </h2>
                <StatusBadge status={activeDev.status} />
              </div>

              <p className="text-sm text-slate-100 break-words">
                <span className="font-semibold">
                  {processById.get(activeDev.processId)?.name ?? 'Proceso'}
                </span>
                {' · '}
                {formulaById.get(activeDev.formulaId)?.name ?? 'Fórmula'}
                {activeStep !== undefined
                  ? ` — Paso ${activeStepIndex + 1}/${activeDev.steps.length}: ${activeStep.name}`
                  : ''}
              </p>

              <div className="flex flex-wrap gap-1.5">
                {activeDev.filmRollIds.map((rollId) => {
                  const roll = rollById.get(rollId);
                  return (
                    <span
                      key={rollId}
                      className="rounded-md border border-amber-600/60 bg-slate-950/70 px-2 py-0.5 font-mono text-xs font-semibold text-amber-200"
                    >
                      {roll?.code ?? rollId}
                    </span>
                  );
                })}
              </div>
            </div>

            <Button
              variant="primary"
              onClick={() => openDevTimer(activeDev.id)}
              className="w-full shrink-0 sm:w-auto"
            >
              <Timer className="h-4 w-4" aria-hidden="true" />
              Abrir temporizador
            </Button>
          </div>
        </section>
      ) : null}

      {/* Cola de rollos y placas pendientes */}
      <section aria-labelledby="pending-queue-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2
              id="pending-queue-heading"
              className="text-lg font-semibold text-slate-100"
            >
              Cola de pendientes
            </h2>
            <StatusBadge
              status={String(pendingRolls.length)}
              tone={pendingRolls.length > 0 ? 'warning' : 'neutral'}
            />
          </div>

          {pendingRolls.length > 0 && validSelectedRollIds.length > 0 ? (
            <Button
              variant="ghost"
              className="text-xs"
              onClick={() => setSelectedRollIds([])}
            >
              Limpiar selección ({validSelectedRollIds.length})
            </Button>
          ) : null}
        </div>

        {pendingRolls.length === 0 ? (
          <EmptyState
            icon={<FlaskConical className="h-6 w-6" aria-hidden="true" />}
            title="Sin rollos ni placas por revelar"
            description="Cuando finalices una sesión fotográfica analógica, su rollo o placa aparecerá automáticamente aquí para entrar en tanda de revelado."
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {pendingRolls.map((roll) => {
              const stock = stockById.get(roll.filmStockId);
              const recProcess =
                stock !== undefined
                  ? processById.get(stock.recommendedProcessId)
                  : undefined;
              const isSelected = validSelectedRollIds.includes(roll.id);

              return (
                <li
                  key={roll.id}
                  className={[
                    'flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors',
                    isSelected
                      ? 'border-amber-500/80 bg-amber-950/25'
                      : 'border-slate-800 bg-slate-900',
                  ].join(' ')}
                >
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleQueueRoll(roll.id)}
                      aria-label={`Seleccionar ${roll.code} para nueva tanda`}
                      className="mt-1 h-5 w-5 shrink-0 accent-amber-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-amber-300">
                          {roll.code}
                        </span>
                        <StatusBadge
                          status={`${roll.formatCategory} · ${roll.modality}`}
                          tone="neutral"
                        />
                      </div>

                      <p className="text-sm font-medium text-slate-100 break-words">
                        {stock?.name ?? 'Película desconocida'}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                        <span>
                          Proceso rec.:{' '}
                          <strong className="text-slate-100">
                            {recProcess?.name ?? '—'}
                          </strong>
                        </span>
                        <span>
                          ISO plan.:{' '}
                          <strong className="text-slate-100">
                            {roll.plannedEffectiveIso}
                          </strong>
                        </span>
                        {roll.holderLabel.trim().length > 0 ? (
                          <span>
                            Chasis:{' '}
                            <strong className="text-slate-100">
                              {roll.holderLabel}
                            </strong>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </label>

                  {roll.sessionId !== null ? (
                    <div className="flex justify-end border-t border-slate-800/80 pt-2">
                      <Button
                        variant="ghost"
                        onClick={() => openSessionDetail(roll.sessionId)}
                        className="text-xs text-amber-300 hover:text-amber-200"
                      >
                        Ver sesión de origen
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Historial de sesiones de revelado completadas */}
      <section aria-labelledby="completed-history-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <h2
            id="completed-history-heading"
            className="text-lg font-semibold text-slate-100"
          >
            Historial de revelados
          </h2>
          <StatusBadge
            status={String(completedDevSessions.length)}
            tone="neutral"
          />
        </div>

        {completedDevSessions.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="h-6 w-6" aria-hidden="true" />}
            title="Aún no hay revelados completados"
            description="Las tandas finalizadas con temporizador o registradas manualmente aparecerán aquí con sus tiempos reales y notas."
          />
        ) : (
          <div className="space-y-4">
            {completedDevSessions.map((devSession) => {
              const process = processById.get(devSession.processId);
              const formula = formulaById.get(devSession.formulaId);
              const displayDate = devSession.completedAt ?? devSession.startedAt;

              return (
                <article
                  key={devSession.id}
                  className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-50 break-words">
                          {process?.name ?? 'Proceso'} ·{' '}
                          {formula?.name ?? 'Fórmula'}
                        </h3>
                        <StatusBadge
                          status={devSession.mode}
                          tone={
                            devSession.mode === 'Temporizador' ? 'amber' : 'info'
                          }
                        />
                        {devSession.crossProcessConfirmed ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-600/80 bg-amber-950/80 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                            <AlertTriangle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Proceso cruzado
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-300">
                        {formatDateTime(displayDate)}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs text-slate-200">
                      <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1">
                        Dilución:{' '}
                        <strong className="text-slate-50">
                          {devSession.dilution || '—'}
                        </strong>
                      </span>
                      <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1">
                        Temp.:{' '}
                        <strong className="text-slate-50">
                          {devSession.actualTempC} °C
                        </strong>
                      </span>
                      <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1">
                        Push/Pull:{' '}
                        <strong className="text-slate-50">
                          {formatPushPull(devSession.pushPullStops)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Códigos de rollos/placas */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-400">
                      Lote:
                    </span>
                    {devSession.filmRollIds.map((rollId) => {
                      const roll = rollById.get(rollId);
                      return (
                        <span
                          key={rollId}
                          className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300"
                        >
                          {roll?.code ?? rollId}
                        </span>
                      );
                    })}
                  </div>

                  {/* Pasos planificado vs real */}
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full min-w-[320px] border-collapse text-left text-xs">
                      <thead className="bg-slate-950 text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">#</th>
                          <th className="px-3 py-2 font-semibold">Paso</th>
                          <th className="px-3 py-2 font-semibold">Estado</th>
                          <th className="px-3 py-2 text-right font-semibold">
                            Plan.
                          </th>
                          <th className="px-3 py-2 text-right font-semibold">
                            Real
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 bg-slate-900/60 text-slate-200">
                        {[...devSession.steps]
                          .sort((a, b) => a.order - b.order)
                          .map((step) => (
                            <tr key={step.id}>
                              <td className="px-3 py-2 font-mono text-slate-400">
                                {step.order}
                              </td>
                              <td className="px-3 py-2 break-words">
                                <p className="font-medium text-slate-100">
                                  {step.name}
                                </p>
                                {step.agitationNotes.trim().length > 0 ? (
                                  <p className="mt-0.5 text-slate-400">
                                    {step.agitationNotes}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                <StatusBadge status={step.status} />
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-slate-300 whitespace-nowrap">
                                {formatSeconds(step.plannedDurationSeconds)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-amber-200 whitespace-nowrap">
                                {formatSeconds(step.actualDurationMs / 1000)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Notas */}
                  {devSession.chemistryPrepNotes.trim().length > 0 ? (
                    <p className="text-xs leading-relaxed text-slate-300 break-words">
                      <span className="font-semibold text-slate-200">
                        Preparación química:
                      </span>{' '}
                      {devSession.chemistryPrepNotes}
                    </p>
                  ) : null}

                  {devSession.resultNotes.trim().length > 0 ? (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-sm text-slate-200 break-words">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Notas de resultado
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">
                        {devSession.resultNotes}
                      </p>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <DevSessionSetupModal
        open={setupOpen}
        onClose={handleCloseSetup}
        initialRollIds={validSelectedRollIds}
      />
    </div>
  );
}
