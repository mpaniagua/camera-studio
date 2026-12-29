import { describe, expect, it } from 'vitest';
import { InvalidStateTransitionError, ValidationError } from './errors';
import {
  advanceDevTimerStep,
  computeAgitationStatus,
  computeTimerSnapshot,
  pauseDevTimer,
  resumeDevTimer,
  skipDevTimerStep,
  startDevTimer,
} from './timerEngine';
import type { AgitationConfig, DevSession, DevSessionStep } from './types';

const T0 = 1_700_000_000_000;
const isoAt = (ms: number): string => new Date(ms).toISOString();

function makeSteps(): readonly DevSessionStep[] {
  return [
    {
      id: 'step-1',
      order: 1,
      name: 'Pre-lavado',
      plannedDurationSeconds: 60,
      actualDurationMs: 0,
      agitationNotes: 'Suave continua',
      agitationConfig: null,
      status: 'Pendiente',
    },
    {
      id: 'step-2',
      order: 2,
      name: 'Revelado',
      plannedDurationSeconds: 600,
      actualDurationMs: 0,
      agitationNotes: '30 s inicial, luego 10 s cada 60 s',
      agitationConfig: {
        initialSeconds: 30,
        intervalSeconds: 60,
        durationSeconds: 10,
      },
      status: 'Pendiente',
    },
    {
      id: 'step-3',
      order: 3,
      name: 'Fijado',
      plannedDurationSeconds: 300,
      actualDurationMs: 0,
      agitationNotes: '30 s inicial',
      agitationConfig: {
        initialSeconds: 30,
        intervalSeconds: 0,
        durationSeconds: 0,
      },
      status: 'Pendiente',
    },
  ];
}

function makeSession(overrides: Partial<DevSession> = {}): DevSession {
  const steps = overrides.steps ?? makeSteps();
  return {
    id: 'dev-1',
    mode: 'Temporizador',
    status: 'Pausada',
    filmRollIds: ['roll-1'],
    processId: 'proc-bn',
    formulaId: 'form-d76',
    dilution: '1+1',
    actualTempC: 20,
    pushPullStops: 0,
    chemistryPrepNotes: '',
    crossProcessConfirmed: false,
    steps,
    timerState: {
      activeStepIndex: 0,
      segmentStartedAtMs: null,
      accumulatedBeforeSegmentMs: 0,
      lastUpdatedAtMs: T0,
    },
    resultNotes: '',
    startedAt: isoAt(T0),
    completedAt: null,
    createdAt: isoAt(T0),
    updatedAt: isoAt(T0),
    ...overrides,
  };
}

describe('timerEngine', () => {
  describe('AC-037.1 — Pausa y reanudación con duración real exacta', () => {
    it('calcula exactamente 600_000 ms excluyendo 30 s de pausa y no muta el estado previo', () => {
      const base = makeSession({
        timerState: {
          activeStepIndex: 1,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: T0,
        },
      });
      const snapshotBefore = structuredClone(base);

      const started = startDevTimer(base, T0, isoAt(T0));
      expect(base).toEqual(snapshotBefore);
      expect(started.status).toBe('En curso');
      expect(started.steps[1]?.status).toBe('En curso');
      expect(started.timerState?.segmentStartedAtMs).toBe(T0);

      const paused = pauseDevTimer(started, T0 + 120_000, isoAt(T0 + 120_000));
      expect(paused.status).toBe('Pausada');
      expect(paused.steps[1]?.actualDurationMs).toBe(120_000);
      expect(paused.timerState?.accumulatedBeforeSegmentMs).toBe(120_000);
      expect(paused.timerState?.segmentStartedAtMs).toBeNull();

      const resumed = resumeDevTimer(paused, T0 + 150_000, isoAt(T0 + 150_000));
      expect(resumed.status).toBe('En curso');
      expect(resumed.timerState?.segmentStartedAtMs).toBe(T0 + 150_000);
      expect(resumed.timerState?.accumulatedBeforeSegmentMs).toBe(120_000);

      const advanced = advanceDevTimerStep(resumed, T0 + 630_000, isoAt(T0 + 630_000));
      expect(advanced.steps[1]?.status).toBe('Completado');
      expect(advanced.steps[1]?.actualDurationMs).toBe(600_000);
      expect(advanced.timerState?.activeStepIndex).toBe(2);
      expect(advanced.steps[2]?.status).toBe('En curso');
      expect(advanced.status).toBe('En curso');
      expect(advanced.timerState?.segmentStartedAtMs).toBe(T0 + 630_000);
      expect(advanced.timerState?.accumulatedBeforeSegmentMs).toBe(0);
    });
  });

  describe('AC-037.2 & NFR-003 — Suspensión prolongada y deriva 0 ms', () => {
    it('mantiene deriva exacta tras 185 s de suspensión en paso de 300 s (AC-037.2)', () => {
      const base = makeSession({
        timerState: {
          activeStepIndex: 2,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: T0,
        },
      });
      const started = startDevTimer(base, T0, isoAt(T0));
      const snap = computeTimerSnapshot(started, T0 + 185_000);

      expect(snap.isRunning).toBe(true);
      expect(snap.elapsedMs).toBe(185_000);
      expect(snap.remainingMs).toBe(115_000);
      expect(snap.isStepOvertime).toBe(false);
    });

    it('mantiene deriva 0 ms y marca overtime tras suspensión de 60 minutos (NFR-003)', () => {
      const base = makeSession({
        timerState: {
          activeStepIndex: 1,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: T0,
        },
      });
      const started = startDevTimer(base, T0, isoAt(T0));
      const sixtyMinutesMs = 3_600_000;
      const snap = computeTimerSnapshot(started, T0 + sixtyMinutesMs);

      expect(snap.elapsedMs).toBe(sixtyMinutesMs);
      expect(snap.remainingMs).toBe(0);
      expect(snap.isStepOvertime).toBe(true);
      expect(snap.agitation).toEqual({
        isAgitating: false,
        phase: 'none',
        secondsUntilNextTransition: null,
      });
    });
  });

  describe('AC-038.1 — Cálculo de fases de agitación', () => {
    const config: AgitationConfig = {
      initialSeconds: 30,
      intervalSeconds: 60,
      durationSeconds: 10,
    };
    const plannedMs = 600_000;

    it('resuelve correctamente las ventanas inicial, reposo y recurrente', () => {
      expect(computeAgitationStatus(0, plannedMs, config)).toEqual({
        isAgitating: true,
        phase: 'initial',
        secondsUntilNextTransition: 30,
      });
      expect(computeAgitationStatus(29_000, plannedMs, config)).toEqual({
        isAgitating: true,
        phase: 'initial',
        secondsUntilNextTransition: 1,
      });
      expect(computeAgitationStatus(30_000, plannedMs, config)).toEqual({
        isAgitating: false,
        phase: 'rest',
        secondsUntilNextTransition: 30,
      });
      expect(computeAgitationStatus(60_000, plannedMs, config)).toEqual({
        isAgitating: true,
        phase: 'recurring',
        secondsUntilNextTransition: 10,
      });
      expect(computeAgitationStatus(69_000, plannedMs, config)).toEqual({
        isAgitating: true,
        phase: 'recurring',
        secondsUntilNextTransition: 1,
      });
      expect(computeAgitationStatus(70_000, plannedMs, config)).toEqual({
        isAgitating: false,
        phase: 'rest',
        secondsUntilNextTransition: 50,
      });
      expect(computeAgitationStatus(120_000, plannedMs, config)).toEqual({
        isAgitating: true,
        phase: 'recurring',
        secondsUntilNextTransition: 10,
      });
    });

    it('retorna none al alcanzar el fin del paso, con config null o tras agitación inicial sin recurrencia', () => {
      expect(computeAgitationStatus(600_000, plannedMs, config)).toEqual({
        isAgitating: false,
        phase: 'none',
        secondsUntilNextTransition: null,
      });
      expect(computeAgitationStatus(10_000, plannedMs, null)).toEqual({
        isAgitating: false,
        phase: 'none',
        secondsUntilNextTransition: null,
      });

      const initialOnly: AgitationConfig = {
        initialSeconds: 30,
        intervalSeconds: 0,
        durationSeconds: 0,
      };
      expect(computeAgitationStatus(15_000, plannedMs, initialOnly)).toEqual({
        isAgitating: true,
        phase: 'initial',
        secondsUntilNextTransition: 15,
      });
      expect(computeAgitationStatus(30_000, plannedMs, initialOnly)).toEqual({
        isAgitating: false,
        phase: 'none',
        secondsUntilNextTransition: null,
      });
    });
  });

  describe('AC-039.1 — Persistencia y reanudación tras recarga', () => {
    it('recupera exactamente 135_000 ms en el paso 2 tras serializar/deserializar JSON y preserva el paso 1', () => {
      const started = startDevTimer(makeSession(), T0, isoAt(T0));
      const step2Started = advanceDevTimerStep(started, T0 + 60_000, isoAt(T0 + 60_000));

      // 90s después de iniciar el paso 2 se persiste/serializa la sesión
      const persistedJson = JSON.stringify(step2Started);
      const restored = JSON.parse(persistedJson) as DevSession;

      // Se recarga la app 45s más tarde (total 135s en paso 2)
      const snapAfterReload = computeTimerSnapshot(restored, T0 + 60_000 + 90_000 + 45_000);

      expect(restored.steps[0]?.status).toBe('Completado');
      expect(restored.steps[0]?.actualDurationMs).toBe(60_000);
      expect(snapAfterReload.activeStepIndex).toBe(1);
      expect(snapAfterReload.stepName).toBe('Revelado');
      expect(snapAfterReload.elapsedMs).toBe(135_000);
      expect(snapAfterReload.remainingMs).toBe(465_000);
      expect(snapAfterReload.isRunning).toBe(true);
    });
  });

  describe('skipDevTimerStep y último paso', () => {
    it('salta paso en ejecución manteniendo la ejecución y salta paso pausado manteniéndose pausado', () => {
      const running = startDevTimer(makeSession(), T0, isoAt(T0));
      const skippedWhileRunning = skipDevTimerStep(running, T0 + 15_000, isoAt(T0 + 15_000));

      expect(skippedWhileRunning.steps[0]?.status).toBe('Saltado');
      expect(skippedWhileRunning.steps[0]?.actualDurationMs).toBe(15_000);
      expect(skippedWhileRunning.timerState?.activeStepIndex).toBe(1);
      expect(skippedWhileRunning.status).toBe('En curso');
      expect(skippedWhileRunning.timerState?.segmentStartedAtMs).toBe(T0 + 15_000);

      const paused = pauseDevTimer(
        skippedWhileRunning,
        T0 + 45_000,
        isoAt(T0 + 45_000),
      );
      const skippedWhilePaused = skipDevTimerStep(paused, T0 + 60_000, isoAt(T0 + 60_000));

      expect(skippedWhilePaused.steps[1]?.status).toBe('Saltado');
      expect(skippedWhilePaused.steps[1]?.actualDurationMs).toBe(30_000);
      expect(skippedWhilePaused.timerState?.activeStepIndex).toBe(2);
      expect(skippedWhilePaused.status).toBe('Pausada');
      expect(skippedWhilePaused.timerState?.segmentStartedAtMs).toBeNull();
    });

    it('al avanzar o saltar el último paso deja la sesión en Pausada sin autocompletarla', () => {
      const onLastRunning = startDevTimer(
        makeSession({
          timerState: {
            activeStepIndex: 2,
            segmentStartedAtMs: null,
            accumulatedBeforeSegmentMs: 0,
            lastUpdatedAtMs: T0,
          },
        }),
        T0,
        isoAt(T0),
      );

      const afterAdvance = advanceDevTimerStep(onLastRunning, T0 + 300_000, isoAt(T0 + 300_000));
      expect(afterAdvance.status).toBe('Pausada');
      expect(afterAdvance.completedAt).toBeNull();
      expect(afterAdvance.steps[2]?.status).toBe('Completado');
      expect(afterAdvance.steps[2]?.actualDurationMs).toBe(300_000);
      expect(afterAdvance.timerState?.segmentStartedAtMs).toBeNull();
      expect(afterAdvance.timerState?.accumulatedBeforeSegmentMs).toBe(300_000);

      const afterSkip = skipDevTimerStep(onLastRunning, T0 + 100_000, isoAt(T0 + 100_000));
      expect(afterSkip.status).toBe('Pausada');
      expect(afterSkip.completedAt).toBeNull();
      expect(afterSkip.steps[2]?.status).toBe('Saltado');
      expect(afterSkip.steps[2]?.actualDurationMs).toBe(100_000);
      expect(afterSkip.timerState?.segmentStartedAtMs).toBeNull();
      expect(afterSkip.timerState?.accumulatedBeforeSegmentMs).toBe(100_000);
    });
  });

  describe('Validaciones y transiciones inválidas', () => {
    it('lanza InvalidStateTransitionError en modo Manual o sesión Completada', () => {
      const manual = makeSession({ mode: 'Manual', timerState: null });
      const completed = makeSession({ status: 'Completada', completedAt: isoAt(T0), timerState: null });

      expect(() => computeTimerSnapshot(manual, T0)).toThrow(InvalidStateTransitionError);
      expect(() => startDevTimer(manual, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => pauseDevTimer(manual, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => resumeDevTimer(manual, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => advanceDevTimerStep(manual, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => skipDevTimerStep(manual, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);

      expect(() => startDevTimer(completed, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => advanceDevTimerStep(completed, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
      expect(() => skipDevTimerStep(completed, T0, isoAt(T0))).toThrow(InvalidStateTransitionError);
    });

    it('lanza InvalidStateTransitionError ante doble start, pause en pausa o resume en ejecución', () => {
      const paused = makeSession();
      const running = startDevTimer(paused, T0, isoAt(T0));

      expect(() => startDevTimer(running, T0 + 1_000, isoAt(T0 + 1_000))).toThrow(
        InvalidStateTransitionError,
      );
      expect(() => pauseDevTimer(paused, T0 + 1_000, isoAt(T0 + 1_000))).toThrow(
        InvalidStateTransitionError,
      );
      expect(() => resumeDevTimer(running, T0 + 1_000, isoAt(T0 + 1_000))).toThrow(
        InvalidStateTransitionError,
      );
    });

    it('lanza ValidationError si activeStepIndex está fuera de rango', () => {
      const invalidIndex = makeSession({
        timerState: {
          activeStepIndex: 99,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: T0,
        },
      });
      expect(() => computeTimerSnapshot(invalidIndex, T0)).toThrow(ValidationError);
    });
  });
});
