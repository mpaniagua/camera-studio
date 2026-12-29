// src/ui/views/DevTimerView.tsx

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Pause,
  Play,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCameraStudioStore } from '../../application/store';
import { computeTimerSnapshot } from '../../domain/timerEngine';
import type { DevSessionStep, EntityId } from '../../domain/types';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';

const TIMER_REPAINT_INTERVAL_MS = 200;

interface TimerTransitionRef {
  readonly devSessionId: EntityId;
  readonly activeStepIndex: number;
  readonly isAgitating: boolean;
  readonly isStepOvertime: boolean;
  readonly isRunning: boolean;
}

/**
 * Propiedades de `DevTimerView`.
 * @see REQ-037, REQ-038, REQ-039, REQ-041, NFR-003, NFR-004, NFR-008
 */
export interface DevTimerViewProps {
  readonly devSessionId: EntityId;
}

function formatDurationMs(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatPlannedSeconds(seconds: number): string {
  return formatDurationMs(seconds * 1000);
}

/**
 * Vista interactiva del temporizador determinista de revelado casero para
 * entornos de cuarto oscuro.
 * @see REQ-037..REQ-039, REQ-041 (AC-037.1, AC-037.2, AC-038.1, AC-039.1, AC-041.1), NFR-003, NFR-004, NFR-008
 */
export function DevTimerView({ devSessionId }: DevTimerViewProps) {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const deps = useCameraStudioStore((state) => state.deps);
  const audioMuted = useCameraStudioStore((state) => state.audioMuted);
  const errorMessage = useCameraStudioStore((state) => state.errorMessage);
  const clearError = useCameraStudioStore((state) => state.clearError);
  const setAudioMuted = useCameraStudioStore((state) => state.setAudioMuted);
  const setActiveTab = useCameraStudioStore((state) => state.setActiveTab);
  const openDevTimer = useCameraStudioStore((state) => state.openDevTimer);
  const startDevTimer = useCameraStudioStore((state) => state.startDevTimer);
  const pauseDevTimer = useCameraStudioStore((state) => state.pauseDevTimer);
  const resumeDevTimer = useCameraStudioStore((state) => state.resumeDevTimer);
  const advanceDevTimerStep = useCameraStudioStore(
    (state) => state.advanceDevTimerStep,
  );
  const skipDevTimerStep = useCameraStudioStore((state) => state.skipDevTimerStep);
  const completeDevSession = useCameraStudioStore(
    (state) => state.completeDevSession,
  );

  const [nowMs, setNowMs] = useState<number>(() => deps.clock.nowMs());
  const [pendingAction, setPendingAction] = useState(false);
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [resultNotes, setResultNotes] = useState('');

  const prevTransitionRef = useRef<TimerTransitionRef | null>(null);

  const devSession = useMemo(
    () => dataset.devSessions.find((session) => session.id === devSessionId) ?? null,
    [dataset.devSessions, devSessionId],
  );

  const formula = useMemo(
    () =>
      devSession !== null
        ? dataset.devFormulas.find((item) => item.id === devSession.formulaId) ?? null
        : null,
    [dataset.devFormulas, devSession],
  );

  const process = useMemo(
    () =>
      devSession !== null
        ? dataset.devProcesses.find((item) => item.id === devSession.processId) ?? null
        : null,
    [dataset.devProcesses, devSession],
  );

  const batchRollCodes = useMemo(() => {
    if (devSession === null) {
      return [];
    }
    const rollById = new Map(dataset.filmRolls.map((roll) => [roll.id, roll]));
    return devSession.filmRollIds.map((rollId) => rollById.get(rollId)?.code ?? rollId);
  }, [dataset.filmRolls, devSession]);

  const isValidActiveTimer =
    devSession !== null &&
    devSession.mode === 'Temporizador' &&
    devSession.status !== 'Completada' &&
    devSession.timerState !== null;

  const syncClock = useCallback(() => {
    setNowMs(deps.clock.nowMs());
  }, [deps]);

  useEffect(() => {
    if (!isValidActiveTimer) {
      return;
    }

    syncClock();
    const intervalId = window.setInterval(syncClock, TIMER_REPAINT_INTERVAL_MS);
    const handleVisibilityChange = () => {
      syncClock();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isValidActiveTimer, syncClock]);

  const snapshot = useMemo(() => {
    if (!isValidActiveTimer || devSession === null) {
      return null;
    }
    return computeTimerSnapshot(devSession, nowMs);
  }, [devSession, isValidActiveTimer, nowMs]);

  useEffect(() => {
    if (!isValidActiveTimer || devSession === null || snapshot === null) {
      prevTransitionRef.current = null;
      return;
    }

    const previous = prevTransitionRef.current;
    const isSameStep =
      previous !== null &&
      previous.devSessionId === devSession.id &&
      previous.activeStepIndex === snapshot.activeStepIndex;

    if (previous !== null && isSameStep) {
      if (!previous.isStepOvertime && snapshot.isStepOvertime) {
        deps.audioAlert.playStepComplete();
        deps.audioAlert.vibrate([300, 150, 300]);
      } else if (snapshot.isRunning) {
        if (
          snapshot.agitation.isAgitating &&
          !snapshot.isStepOvertime &&
          (!previous.isAgitating || !previous.isRunning)
        ) {
          deps.audioAlert.playAgitationStart();
          deps.audioAlert.vibrate([200, 100, 200]);
        } else if (
          previous.isAgitating &&
          !snapshot.agitation.isAgitating &&
          !snapshot.isStepOvertime
        ) {
          deps.audioAlert.playAgitationEnd();
          deps.audioAlert.vibrate(150);
        }
      }
    } else if (
      previous !== null &&
      !isSameStep &&
      snapshot.isRunning &&
      snapshot.agitation.isAgitating &&
      !snapshot.isStepOvertime
    ) {
      deps.audioAlert.playAgitationStart();
      deps.audioAlert.vibrate([200, 100, 200]);
    }

    prevTransitionRef.current = {
      devSessionId: devSession.id,
      activeStepIndex: snapshot.activeStepIndex,
      isAgitating: snapshot.agitation.isAgitating,
      isStepOvertime: snapshot.isStepOvertime,
      isRunning: snapshot.isRunning,
    };
  }, [deps, devSession, isValidActiveTimer, snapshot]);

  const handleBackToDeveloping = useCallback(() => {
    openDevTimer(null);
    setActiveTab('developing');
  }, [openDevTimer, setActiveTab]);

  const runAction = useCallback(
    async (action: () => Promise<unknown>) => {
      if (pendingAction) {
        return;
      }
      setPendingAction(true);
      try {
        await action();
        syncClock();
      } catch {
        // El error se propaga y muestra desde errorMessage en el store.
      } finally {
        setPendingAction(false);
      }
    },
    [pendingAction, syncClock],
  );

  const handleToggleMute = useCallback(() => {
    setAudioMuted(!audioMuted);
  }, [audioMuted, setAudioMuted]);

  const handleConfirmComplete = useCallback(async () => {
    if (devSession === null || pendingAction) {
      return;
    }
    setPendingAction(true);
    try {
      await completeDevSession(devSession.id, resultNotes.trim());
      setFinishModalOpen(false);
      setResultNotes('');
      openDevTimer(null);
      setActiveTab('developing');
    } catch {
      // El store actualiza errorMessage para retroalimentación al usuario.
    } finally {
      setPendingAction(false);
    }
  }, [
    completeDevSession,
    devSession,
    openDevTimer,
    pendingAction,
    resultNotes,
    setActiveTab,
  ]);

  if (!isValidActiveTimer || devSession === null || snapshot === null) {
    const isCompleted = devSession?.status === 'Completada';
    return (
      <section className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <EmptyState
          icon={<Timer className="h-6 w-6" aria-hidden="true" />}
          title={
            isCompleted
              ? 'Esta sesión de revelado ya fue completada'
              : 'No hay un temporizador activo seleccionado'
          }
          description={
            isCompleted
              ? 'Los resultados y tiempos reales quedaron registrados en el historial de Revelado.'
              : 'Selecciona o inicia una sesión de revelado en modo Temporizador para continuar.'
          }
          action={
            <Button variant="primary" onClick={handleBackToDeveloping}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver a Revelado
            </Button>
          }
        />
      </section>
    );
  }

  const activeStep: DevSessionStep | undefined =
    devSession.steps[snapshot.activeStepIndex];
  const totalSteps = devSession.steps.length;
  const isInitialPending =
    !snapshot.isRunning &&
    activeStep?.status === 'Pendiente' &&
    snapshot.elapsedMs === 0;
  const overtimeMs = Math.max(0, snapshot.elapsedMs - snapshot.plannedDurationMs);
  const countdownText = snapshot.isStepOvertime
    ? `+${formatDurationMs(overtimeMs)}`
    : formatDurationMs(snapshot.remainingMs);
  const elapsedText = formatDurationMs(snapshot.elapsedMs);
  const plannedText = formatDurationMs(snapshot.plannedDurationMs);
  const isLastStep = snapshot.activeStepIndex >= totalSteps - 1;
  const progressPercent =
    snapshot.plannedDurationMs > 0
      ? Math.min(100, Math.round((snapshot.elapsedMs / snapshot.plannedDurationMs) * 100))
      : 0;

  return (
    <section
      className="mx-auto flex w-full max-w-4xl flex-col gap-4 overflow-x-hidden px-3 py-4 sm:gap-5 sm:px-6 sm:py-6"
      aria-label="Temporizador interactivo de revelado"
    >
      {/* Cabecera de navegación y control de audio */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="secondary"
          onClick={handleBackToDeveloping}
          className="shrink-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Volver a Revelado
        </Button>

        <Button
          variant={audioMuted ? 'danger' : 'secondary'}
          onClick={handleToggleMute}
          aria-pressed={audioMuted}
          className="shrink-0"
        >
          {audioMuted ? (
            <>
              <VolumeX className="h-4 w-4" aria-hidden="true" />
              Activar sonido
            </>
          ) : (
            <>
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Silenciar
            </>
          )}
        </Button>
      </header>

      {errorMessage ? (
        <ErrorBanner message={errorMessage} onDismiss={clearError} />
      ) : null}

      {/* Contexto de la tanda */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FlaskConical
                className="h-5 w-5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <h1 className="text-lg font-semibold text-slate-50 sm:text-xl break-words">
                {formula?.name ?? 'Fórmula de revelado'}
              </h1>
              <StatusBadge status={devSession.status} />
            </div>
            <p className="mt-1.5 text-sm text-slate-300 break-words">
              {process?.name ?? 'Proceso'} · Dilución:{' '}
              <span className="font-medium text-slate-100">{devSession.dilution}</span>{' '}
              · Temperatura:{' '}
              <span className="font-medium text-slate-100">
                {devSession.actualTempC} °C
              </span>
            </p>
          </div>
          <p className="text-sm font-medium text-amber-300 whitespace-nowrap">
            Paso {snapshot.activeStepIndex + 1} de {totalSteps}
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Tanda:
          </span>
          {batchRollCodes.map((code) => (
            <span
              key={code}
              className="inline-flex items-center rounded-md border border-slate-600 bg-slate-800 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-100"
            >
              {code}
            </span>
          ))}
        </div>
      </div>

      {/* Panel principal de cuenta regresiva de cuarto oscuro */}
      <div
        className={[
          'flex flex-col items-center gap-4 rounded-2xl border-2 px-4 py-6 text-center shadow-lg sm:px-6 sm:py-8',
          snapshot.isStepOvertime
            ? 'border-red-500 bg-red-950/60'
            : snapshot.isRunning
              ? 'border-amber-500/80 bg-slate-950'
              : 'border-slate-700 bg-slate-900',
        ].join(' ')}
      >
        <p className="text-base font-semibold tracking-wide text-amber-300 sm:text-lg break-words">
          {snapshot.stepName}
        </p>

        <div
          data-testid="timer-countdown"
          role="timer"
          aria-live="off"
          className={[
            'font-mono text-6xl font-bold leading-none tracking-tight tabular-nums sm:text-8xl',
            snapshot.isStepOvertime ? 'text-red-300' : 'text-slate-50',
          ].join(' ')}
        >
          {countdownText}
        </div>

        <div className="w-full max-w-md">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={[
                'h-full transition-all duration-150',
                snapshot.isStepOvertime ? 'bg-red-500' : 'bg-amber-400',
              ].join(' ')}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-sm text-slate-300 tabular-nums">
            <span>Transcurrido: {elapsedText}</span>
            <span>Planificado: {plannedText}</span>
          </div>
        </div>

        {snapshot.isStepOvertime ? (
          <p className="rounded-lg border border-red-400/70 bg-red-900/60 px-3 py-1.5 text-sm font-semibold text-red-100">
            Tiempo excedido — avanza al siguiente paso o finaliza el revelado
          </p>
        ) : null}

        {/* Banner de agitación */}
        <div
          data-testid="agitation-banner"
          className={[
            'w-full max-w-lg rounded-xl border-2 px-4 py-3 text-center transition-colors',
            snapshot.agitation.isAgitating
              ? 'border-amber-300 bg-amber-500 text-slate-950'
              : 'border-slate-600 bg-slate-800/90 text-slate-100',
          ].join(' ')}
        >
          <p className="text-xl font-bold tracking-wide sm:text-2xl">
            {snapshot.agitation.isAgitating ? 'Agitar ahora' : 'Reposo'}
          </p>
          {snapshot.agitation.secondsUntilNextTransition !== null ? (
            <p
              className={[
                'mt-1 text-sm font-semibold tabular-nums',
                snapshot.agitation.isAgitating ? 'text-slate-950' : 'text-slate-200',
              ].join(' ')}
            >
              {snapshot.agitation.isAgitating
                ? `Detener agitación en ${snapshot.agitation.secondsUntilNextTransition} s`
                : `Próxima agitación en ${snapshot.agitation.secondsUntilNextTransition} s`}
            </p>
          ) : null}
          {activeStep?.agitationNotes ? (
            <p
              className={[
                'mt-1.5 text-sm break-words',
                snapshot.agitation.isAgitating ? 'text-slate-900' : 'text-slate-300',
              ].join(' ')}
            >
              {activeStep.agitationNotes}
            </p>
          ) : null}
        </div>

        {/* Controles táctiles principales (>= 44x44 px) */}
        <div className="mt-2 grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
          {snapshot.isRunning ? (
            <Button
              variant="secondary"
              size="lg"
              disabled={pendingAction}
              onClick={() => runAction(() => pauseDevTimer(devSession.id))}
              className="w-full"
            >
              <Pause className="h-5 w-5" aria-hidden="true" />
              Pausar
            </Button>
          ) : isInitialPending ? (
            <Button
              variant="primary"
              size="lg"
              disabled={pendingAction}
              onClick={() => runAction(() => startDevTimer(devSession.id))}
              className="w-full"
            >
              <Play className="h-5 w-5" aria-hidden="true" />
              Iniciar
            </Button>
          ) : (
            <Button
              variant="primary"
              size="lg"
              disabled={pendingAction}
              onClick={() => runAction(() => resumeDevTimer(devSession.id))}
              className="w-full"
            >
              <Play className="h-5 w-5" aria-hidden="true" />
              Reanudar
            </Button>
          )}

          <Button
            variant={isLastStep ? 'secondary' : 'primary'}
            size="lg"
            disabled={pendingAction}
            onClick={() => runAction(() => advanceDevTimerStep(devSession.id))}
            className="w-full"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            Siguiente paso
          </Button>

          <Button
            variant="secondary"
            size="lg"
            disabled={pendingAction}
            onClick={() => runAction(() => skipDevTimerStep(devSession.id))}
            className="w-full"
          >
            <SkipForward className="h-5 w-5" aria-hidden="true" />
            Saltar paso
          </Button>

          <Button
            variant="danger"
            size="lg"
            disabled={pendingAction}
            onClick={() => setFinishModalOpen(true)}
            className="w-full"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            Finalizar revelado
          </Button>
        </div>
      </div>

      {/* Lista completa de pasos */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Pasos del proceso
        </h2>
        <ul className="mt-3 divide-y divide-slate-800">
          {devSession.steps.map((step, index) => {
            const isActive = index === snapshot.activeStepIndex;
            const displayedActualMs = isActive
              ? snapshot.elapsedMs
              : step.actualDurationMs;
            return (
              <li
                key={step.id}
                className={[
                  'flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between',
                  isActive
                    ? 'rounded-lg bg-amber-950/30 px-3 -mx-3 border border-amber-700/50'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-100 break-words">
                      {step.order}. {step.name}
                    </span>
                    <StatusBadge status={step.status} />
                  </div>
                  {step.agitationNotes ? (
                    <p className="mt-1 text-xs text-slate-300 break-words">
                      {step.agitationNotes}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs text-slate-300 tabular-nums sm:text-sm">
                  <span>Plan: {formatPlannedSeconds(step.plannedDurationSeconds)}</span>
                  <span>Real: {formatDurationMs(displayedActualMs)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Modal de confirmación para finalizar revelado */}
      <Modal
        open={finishModalOpen}
        title="Finalizar revelado"
        description="Los rollos o placas de esta tanda pasarán al estado Revelado de forma definitiva."
        onClose={() => {
          if (!pendingAction) {
            setFinishModalOpen(false);
          }
        }}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={pendingAction}
              onClick={() => setFinishModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={pendingAction}
              onClick={handleConfirmComplete}
            >
              {pendingAction ? 'Finalizando…' : 'Confirmar y finalizar'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label
            htmlFor="dev-result-notes"
            className="text-sm font-medium text-slate-200"
          >
            Notas del resultado (opcional)
          </label>
          <textarea
            id="dev-result-notes"
            rows={4}
            value={resultNotes}
            onChange={(event) => setResultNotes(event.target.value)}
            placeholder="Ej. Contraste equilibrado, grano fino, sin marcas de secado."
            className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          />
        </div>
      </Modal>
    </section>
  );
}
