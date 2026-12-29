import { InvalidStateTransitionError, ValidationError } from './errors';
import type {
  AgitationConfig,
  AgitationStatus,
  DevSession,
  DevSessionStep,
  DevTimerState,
  IsoTimestamp,
  TimerSnapshot,
} from './types';

function assertTimerSession(session: DevSession): DevTimerState {
  if (session.mode !== 'Temporizador') {
    throw new InvalidStateTransitionError(
      session.mode,
      'Temporizador',
      'La sesión de revelado no está en modo Temporizador.',
    );
  }
  if (session.timerState === null) {
    throw new InvalidStateTransitionError(
      session.status,
      'Temporizador',
      'La sesión de revelado no tiene un estado de temporizador inicializado.',
    );
  }
  return session.timerState;
}

function getActiveStep(session: DevSession, activeStepIndex: number): DevSessionStep {
  const step = session.steps[activeStepIndex];
  if (step === undefined) {
    throw new ValidationError(
      `El índice de paso activo (${activeStepIndex}) está fuera de rango.`,
      { activeStepIndex, stepsCount: session.steps.length },
    );
  }
  return step;
}

function computeElapsedMs(session: DevSession, timerState: DevTimerState, nowMs: number): number {
  const isRunning = session.status === 'En curso' && timerState.segmentStartedAtMs !== null;
  if (isRunning && timerState.segmentStartedAtMs !== null) {
    return (
      timerState.accumulatedBeforeSegmentMs +
      Math.max(0, nowMs - timerState.segmentStartedAtMs)
    );
  }
  return timerState.accumulatedBeforeSegmentMs;
}

function replaceStep(
  steps: readonly DevSessionStep[],
  index: number,
  updatedStep: DevSessionStep,
): readonly DevSessionStep[] {
  return steps.map((step, i) => (i === index ? updatedStep : step));
}

function transitionDevTimerStep(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
  targetStatus: 'Completado' | 'Saltado',
): DevSession {
  if (session.status === 'Completada') {
    throw new InvalidStateTransitionError(
      session.status,
      targetStatus,
      'No se puede avanzar ni saltar pasos en una sesión de revelado ya completada.',
    );
  }

  const timerState = assertTimerSession(session);
  const { activeStepIndex } = timerState;
  const currentStep = getActiveStep(session, activeStepIndex);
  const isRunning = session.status === 'En curso' && timerState.segmentStartedAtMs !== null;
  const elapsedMs = computeElapsedMs(session, timerState, nowMs);

  let updatedSteps = replaceStep(session.steps, activeStepIndex, {
    ...currentStep,
    status: targetStatus,
    actualDurationMs: elapsedMs,
  });

  const nextStepIndex = activeStepIndex + 1;
  const nextStep = updatedSteps[nextStepIndex];

  if (nextStep !== undefined) {
    updatedSteps = replaceStep(updatedSteps, nextStepIndex, {
      ...nextStep,
      status: 'En curso',
    });

    return {
      ...session,
      steps: updatedSteps,
      timerState: {
        activeStepIndex: nextStepIndex,
        segmentStartedAtMs: isRunning ? nowMs : null,
        accumulatedBeforeSegmentMs: 0,
        lastUpdatedAtMs: nowMs,
      },
      updatedAt: nowIso,
    };
  }

  return {
    ...session,
    status: 'Pausada',
    steps: updatedSteps,
    timerState: {
      activeStepIndex,
      segmentStartedAtMs: null,
      accumulatedBeforeSegmentMs: elapsedMs,
      lastUpdatedAtMs: nowMs,
    },
    updatedAt: nowIso,
  };
}

/**
 * Calcula el estado determinista de agitación para un tiempo transcurrido dado.
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function computeAgitationStatus(
  elapsedMs: number,
  plannedDurationMs: number,
  config: AgitationConfig | null,
): AgitationStatus {
  if (
    config === null ||
    plannedDurationMs <= 0 ||
    elapsedMs >= plannedDurationMs ||
    (config.initialSeconds <= 0 && (config.intervalSeconds <= 0 || config.durationSeconds <= 0))
  ) {
    return {
      isAgitating: false,
      phase: 'none',
      secondsUntilNextTransition: null,
    };
  }

  const t = Math.max(0, elapsedMs) / 1000;
  const initialSeconds = config.initialSeconds;
  const intervalSeconds = config.intervalSeconds;
  const durationSeconds = config.durationSeconds;
  const hasRecurring = intervalSeconds > 0 && durationSeconds > 0;

  if (initialSeconds > 0 && t < initialSeconds) {
    return {
      isAgitating: true,
      phase: 'initial',
      secondsUntilNextTransition: Math.max(0, Math.ceil(initialSeconds - t)),
    };
  }

  if (hasRecurring && t >= intervalSeconds) {
    const cycleOffset = t % intervalSeconds;
    if (cycleOffset < durationSeconds) {
      return {
        isAgitating: true,
        phase: 'recurring',
        secondsUntilNextTransition: Math.max(0, Math.ceil(durationSeconds - cycleOffset)),
      };
    }
    return {
      isAgitating: false,
      phase: 'rest',
      secondsUntilNextTransition: Math.max(0, Math.ceil(intervalSeconds - cycleOffset)),
    };
  }

  if (hasRecurring && t < intervalSeconds) {
    return {
      isAgitating: false,
      phase: 'rest',
      secondsUntilNextTransition: Math.max(0, Math.ceil(intervalSeconds - t)),
    };
  }

  return {
    isAgitating: false,
    phase: 'none',
    secondsUntilNextTransition: null,
  };
}

/**
 * Calcula una instantánea determinista del temporizador de una sesión de revelado
 * en función de la marca temporal actual del reloj.
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function computeTimerSnapshot(session: DevSession, nowMs: number): TimerSnapshot {
  const timerState = assertTimerSession(session);
  const step = getActiveStep(session, timerState.activeStepIndex);
  const isRunning = session.status === 'En curso' && timerState.segmentStartedAtMs !== null;
  const elapsedMs = computeElapsedMs(session, timerState, nowMs);
  const plannedDurationMs = step.plannedDurationSeconds * 1000;
  const remainingMs = Math.max(0, plannedDurationMs - elapsedMs);
  const isStepOvertime = elapsedMs > plannedDurationMs;
  const agitation = computeAgitationStatus(elapsedMs, plannedDurationMs, step.agitationConfig);

  return {
    activeStepIndex: timerState.activeStepIndex,
    stepName: step.name,
    plannedDurationMs,
    elapsedMs,
    remainingMs,
    isStepOvertime,
    isRunning,
    agitation,
  };
}

/**
 * Inicia el temporizador de una sesión de revelado en el paso activo.
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function startDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession {
  if (session.status === 'Completada') {
    throw new InvalidStateTransitionError(
      session.status,
      'En curso',
      'No se puede iniciar el temporizador de una sesión completada.',
    );
  }

  const timerState = assertTimerSession(session);

  if (session.status === 'En curso' && timerState.segmentStartedAtMs !== null) {
    throw new InvalidStateTransitionError(
      session.status,
      'En curso',
      'El temporizador ya se encuentra en ejecución.',
    );
  }

  const activeStep = getActiveStep(session, timerState.activeStepIndex);
  const updatedSteps =
    activeStep.status === 'Pendiente'
      ? replaceStep(session.steps, timerState.activeStepIndex, {
          ...activeStep,
          status: 'En curso',
        })
      : session.steps;

  return {
    ...session,
    status: 'En curso',
    steps: updatedSteps,
    timerState: {
      ...timerState,
      segmentStartedAtMs: nowMs,
      lastUpdatedAtMs: nowMs,
    },
    updatedAt: nowIso,
  };
}

/**
 * Pausa el temporizador de una sesión de revelado en ejecución y acumula
 * los milisegundos transcurridos en el paso activo.
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function pauseDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession {
  if (session.mode !== 'Temporizador') {
    throw new InvalidStateTransitionError(
      session.mode,
      'Pausada',
      'Solo se puede pausar una sesión en modo Temporizador.',
    );
  }
  if (session.status !== 'En curso') {
    throw new InvalidStateTransitionError(
      session.status,
      'Pausada',
      'Solo se puede pausar un temporizador que está en ejecución.',
    );
  }

  const timerState = assertTimerSession(session);
  if (timerState.segmentStartedAtMs === null) {
    throw new InvalidStateTransitionError(
      session.status,
      'Pausada',
      'El temporizador no tiene un segmento en ejecución para pausar.',
    );
  }

  const activeStep = getActiveStep(session, timerState.activeStepIndex);
  const elapsedMs = computeElapsedMs(session, timerState, nowMs);
  const updatedSteps = replaceStep(session.steps, timerState.activeStepIndex, {
    ...activeStep,
    actualDurationMs: elapsedMs,
  });

  return {
    ...session,
    status: 'Pausada',
    steps: updatedSteps,
    timerState: {
      ...timerState,
      segmentStartedAtMs: null,
      accumulatedBeforeSegmentMs: elapsedMs,
      lastUpdatedAtMs: nowMs,
    },
    updatedAt: nowIso,
  };
}

/**
 * Reanuda el temporizador de una sesión de revelado que se encuentra pausada.
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function resumeDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession {
  if (session.mode !== 'Temporizador') {
    throw new InvalidStateTransitionError(
      session.mode,
      'En curso',
      'Solo se puede reanudar una sesión en modo Temporizador.',
    );
  }
  if (session.status !== 'Pausada') {
    throw new InvalidStateTransitionError(
      session.status,
      'En curso',
      'Solo se puede reanudar un temporizador en estado Pausada.',
    );
  }

  const timerState = assertTimerSession(session);
  const activeStep = getActiveStep(session, timerState.activeStepIndex);
  const updatedSteps =
    activeStep.status !== 'En curso'
      ? replaceStep(session.steps, timerState.activeStepIndex, {
          ...activeStep,
          status: 'En curso',
        })
      : session.steps;

  return {
    ...session,
    status: 'En curso',
    steps: updatedSteps,
    timerState: {
      ...timerState,
      segmentStartedAtMs: nowMs,
      lastUpdatedAtMs: nowMs,
    },
    updatedAt: nowIso,
  };
}

/**
 * Marca el paso activo como Completado con su duración real acumulada y avanza
 * al siguiente paso (o pausa en el último paso sin autocompletar la sesión).
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function advanceDevTimerStep(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession {
  return transitionDevTimerStep(session, nowMs, nowIso, 'Completado');
}

/**
 * Marca el paso activo como Saltado con su duración real acumulada y avanza
 * al siguiente paso (o pausa en el último paso sin autocompletar la sesión).
 * @see REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1), NFR-003
 */
export function skipDevTimerStep(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession {
  return transitionDevTimerStep(session, nowMs, nowIso, 'Saltado');
}
