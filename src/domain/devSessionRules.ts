import {
  CrossProcessConfirmationError,
  EntityNotFoundError,
  InvalidStateTransitionError,
  RollAssignmentError,
  ValidationError,
} from './errors';
import { assertValidFilmRollTransition } from './filmRollRules';
import { computeTimerSnapshot } from './timerEngine';
import type {
  AgitationConfig,
  DevFormula,
  DevProcess,
  DevRecordMode,
  DevSession,
  DevSessionStep,
  EntityId,
  FilmRoll,
  FilmStock,
  IsoTimestamp,
} from './types';

/**
 * Datos de entrada para definir o ajustar un paso de una sesión de revelado.
 * @see REQ-034, REQ-035, REQ-040
 */
export interface DevSessionStepInput {
  readonly id?: EntityId;
  readonly name: string;
  readonly plannedDurationSeconds: number;
  readonly actualDurationSeconds?: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

/**
 * Datos de entrada para crear una nueva sesión de revelado casero.
 * @see REQ-034, REQ-035, REQ-036, REQ-040
 */
export interface CreateDevSessionInput {
  readonly mode: DevRecordMode;
  readonly filmRollIds: readonly EntityId[];
  readonly processId: EntityId;
  readonly formulaId: EntityId;
  readonly dilution: string;
  readonly actualTempC: number;
  readonly pushPullStops: number;
  readonly chemistryPrepNotes: string;
  readonly crossProcessConfirmed: boolean;
  readonly steps: readonly DevSessionStepInput[];
  readonly resultNotes: string;
}

function deduplicateIds(ids: readonly EntityId[]): readonly EntityId[] {
  const seen = new Set<EntityId>();
  const result: EntityId[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function validateAgitationConfig(
  config: AgitationConfig | null,
  stepName: string,
): void {
  if (config === null) {
    return;
  }

  if (
    !Number.isFinite(config.initialSeconds) ||
    config.initialSeconds < 0 ||
    !Number.isFinite(config.intervalSeconds) ||
    config.intervalSeconds < 0 ||
    !Number.isFinite(config.durationSeconds) ||
    config.durationSeconds < 0
  ) {
    throw new ValidationError(
      `La configuración de agitación del paso "${stepName}" contiene valores negativos o no válidos.`,
      { stepName, agitationConfig: config },
    );
  }

  if (config.intervalSeconds === 0 && config.durationSeconds !== 0) {
    throw new ValidationError(
      `En el paso "${stepName}", la duración de agitación recurrente debe ser 0 cuando el intervalo es 0.`,
      { stepName, agitationConfig: config },
    );
  }

  if (
    config.intervalSeconds > 0 &&
    config.durationSeconds > config.intervalSeconds
  ) {
    throw new ValidationError(
      `En el paso "${stepName}", la duración de agitación recurrente (${config.durationSeconds} s) no puede superar el intervalo (${config.intervalSeconds} s).`,
      { stepName, agitationConfig: config },
    );
  }
}

/**
 * Detecta los rollos o placas cuyo proceso recomendado difiere del proceso
 * químico seleccionado para la tanda de revelado (advertencia de proceso cruzado).
 * @see REQ-036 (AC-036.1)
 */
export function detectCrossProcessRolls(
  rollIds: readonly EntityId[],
  targetProcessId: EntityId,
  ctx: {
    readonly filmRolls: readonly FilmRoll[];
    readonly filmStocks: readonly FilmStock[];
  },
): readonly FilmRoll[] {
  const uniqueRollIds = deduplicateIds(rollIds);
  const mismatched: FilmRoll[] = [];

  for (const rollId of uniqueRollIds) {
    const roll = ctx.filmRolls.find((item) => item.id === rollId);
    if (roll === undefined) {
      continue;
    }
    const filmStock = ctx.filmStocks.find((item) => item.id === roll.filmStockId);
    if (
      filmStock !== undefined &&
      filmStock.recommendedProcessId !== targetProcessId
    ) {
      mismatched.push(roll);
    }
  }

  return mismatched;
}

/**
 * Crea una sesión de revelado casero validando elegibilidad de rollos/placas,
 * exclusividad frente a revelados activos, confirmación de proceso cruzado,
 * proceso/fórmula activos y estructura de pasos (INV-02).
 *
 * - En modo `'Manual'`, la sesión nace `'Completada'` y todos los rollos/placas
 *   transicionan atómicamente a `'Revelado'`.
 * - En modo `'Temporizador'`, la sesión nace `'Pausada'` con `timerState` en el
 *   paso 0 y los rollos/placas quedan vinculados manteniendo `'Expuesto (Por revelar)'`.
 *
 * @see REQ-034, REQ-035 (AC-035.1), REQ-036 (AC-036.1, AC-036.2), REQ-040 (AC-040.1), REQ-041 (AC-041.1)
 */
export function createDevSession(
  devSessionId: EntityId,
  input: CreateDevSessionInput,
  stepIds: readonly EntityId[],
  ctx: {
    readonly filmRolls: readonly FilmRoll[];
    readonly filmStocks: readonly FilmStock[];
    readonly processes: readonly DevProcess[];
    readonly formulas: readonly DevFormula[];
    readonly existingDevSessions: readonly DevSession[];
  },
  nowMs: number,
  nowIso: IsoTimestamp,
): { readonly devSession: DevSession; readonly updatedRolls: readonly FilmRoll[] } {
  const uniqueRollIds = deduplicateIds(input.filmRollIds);
  if (uniqueRollIds.length === 0) {
    throw new ValidationError(
      'Debes seleccionar al menos un rollo o placa para crear la sesión de revelado.',
    );
  }

  const process = ctx.processes.find((item) => item.id === input.processId);
  if (process === undefined) {
    throw new EntityNotFoundError('Proceso de revelado', input.processId);
  }
  if (process.status !== 'Activo') {
    throw new ValidationError(
      `El proceso de revelado "${process.name}" está archivado y no puede utilizarse en una nueva sesión.`,
      { processId: process.id, status: process.status },
    );
  }

  const formula = ctx.formulas.find((item) => item.id === input.formulaId);
  if (formula === undefined) {
    throw new EntityNotFoundError('Fórmula de revelado', input.formulaId);
  }
  if (formula.status !== 'Activo') {
    throw new ValidationError(
      `La fórmula de revelado "${formula.name}" está archivada y no puede utilizarse en una nueva sesión.`,
      { formulaId: formula.id, status: formula.status },
    );
  }
  if (formula.processId !== process.id) {
    throw new ValidationError(
      `La fórmula "${formula.name}" no pertenece al proceso "${process.name}".`,
      { formulaId: formula.id, formulaProcessId: formula.processId, processId: process.id },
    );
  }

  if (!Number.isFinite(input.actualTempC)) {
    throw new ValidationError(
      'La temperatura real de revelado debe ser un número válido.',
      { actualTempC: input.actualTempC },
    );
  }
  if (!Number.isFinite(input.pushPullStops)) {
    throw new ValidationError(
      'El ajuste push/pull en pasos debe ser un número válido.',
      { pushPullStops: input.pushPullStops },
    );
  }

  const activeDevRollIds = new Set<EntityId>();
  for (const session of ctx.existingDevSessions) {
    if (session.status === 'En curso' || session.status === 'Pausada') {
      for (const rollId of session.filmRollIds) {
        activeDevRollIds.add(rollId);
      }
    }
  }

  const selectedRolls: FilmRoll[] = [];
  for (const rollId of uniqueRollIds) {
    const roll = ctx.filmRolls.find((item) => item.id === rollId);
    if (roll === undefined) {
      throw new EntityNotFoundError('Rollo o placa', rollId);
    }

    if (activeDevRollIds.has(roll.id)) {
      throw new RollAssignmentError(
        'ROLL_IN_ACTIVE_DEV_SESSION',
        `El rollo o placa "${roll.code}" ya forma parte de una sesión de revelado activa.`,
        { rollId: roll.id, rollCode: roll.code },
      );
    }

    assertValidFilmRollTransition(roll.status, 'Revelado');
    selectedRolls.push(roll);
  }

  const mismatchedRolls = detectCrossProcessRolls(uniqueRollIds, process.id, {
    filmRolls: ctx.filmRolls,
    filmStocks: ctx.filmStocks,
  });
  if (mismatchedRolls.length > 0 && !input.crossProcessConfirmed) {
    throw new CrossProcessConfirmationError(
      mismatchedRolls.map((roll) => roll.code),
      process.name,
    );
  }

  if (input.steps.length === 0) {
    throw new ValidationError(
      'La sesión de revelado debe incluir al menos un paso.',
    );
  }

  let stepIdCursor = 0;
  const builtSteps: DevSessionStep[] = [];

  for (let index = 0; index < input.steps.length; index += 1) {
    const stepInput = input.steps[index];
    if (stepInput === undefined) {
      continue;
    }

    const trimmedName = stepInput.name.trim();
    if (trimmedName.length === 0) {
      throw new ValidationError(
        `El paso #${index + 1} debe tener un nombre no vacío.`,
        { stepIndex: index },
      );
    }

    if (
      !Number.isInteger(stepInput.plannedDurationSeconds) ||
      stepInput.plannedDurationSeconds <= 0
    ) {
      throw new ValidationError(
        `La duración planificada del paso "${trimmedName}" debe ser un número entero mayor a 0 segundos.`,
        { stepName: trimmedName, plannedDurationSeconds: stepInput.plannedDurationSeconds },
      );
    }

    if (
      stepInput.actualDurationSeconds !== undefined &&
      (!Number.isFinite(stepInput.actualDurationSeconds) ||
        stepInput.actualDurationSeconds < 0)
    ) {
      throw new ValidationError(
        `La duración real del paso "${trimmedName}" debe ser un número mayor o igual a 0 segundos.`,
        { stepName: trimmedName, actualDurationSeconds: stepInput.actualDurationSeconds },
      );
    }

    validateAgitationConfig(stepInput.agitationConfig, trimmedName);

    let stepId: EntityId;
    if (stepInput.id !== undefined && stepInput.id.length > 0) {
      stepId = stepInput.id;
    } else {
      const generatedId = stepIds[stepIdCursor];
      stepIdCursor += 1;
      if (generatedId === undefined || generatedId.length === 0) {
        throw new ValidationError(
          `No se proporcionó un identificador para el paso "${trimmedName}".`,
          { stepIndex: index, stepName: trimmedName },
        );
      }
      stepId = generatedId;
    }

    const isManual = input.mode === 'Manual';
    builtSteps.push({
      id: stepId,
      order: index + 1,
      name: trimmedName,
      plannedDurationSeconds: stepInput.plannedDurationSeconds,
      actualDurationMs: isManual
        ? Math.round(
            (stepInput.actualDurationSeconds ?? stepInput.plannedDurationSeconds) *
              1000,
          )
        : 0,
      agitationNotes: stepInput.agitationNotes.trim(),
      agitationConfig: stepInput.agitationConfig,
      status: isManual ? 'Completado' : 'Pendiente',
    });
  }

  const isManual = input.mode === 'Manual';

  const devSession: DevSession = {
    id: devSessionId,
    mode: input.mode,
    status: isManual ? 'Completada' : 'Pausada',
    filmRollIds: uniqueRollIds,
    processId: process.id,
    formulaId: formula.id,
    dilution: input.dilution.trim(),
    actualTempC: input.actualTempC,
    pushPullStops: input.pushPullStops,
    chemistryPrepNotes: input.chemistryPrepNotes.trim(),
    crossProcessConfirmed: input.crossProcessConfirmed,
    steps: builtSteps,
    timerState: isManual
      ? null
      : {
          activeStepIndex: 0,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: nowMs,
        },
    resultNotes: input.resultNotes.trim(),
    startedAt: nowIso,
    completedAt: isManual ? nowIso : null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const updatedRolls: FilmRoll[] = selectedRolls.map((roll) => ({
    ...roll,
    status: isManual ? 'Revelado' : roll.status,
    devSessionId: devSession.id,
    updatedAt: nowIso,
  }));

  return { devSession, updatedRolls };
}

/**
 * Completa una sesión de revelado (pausada o en ejecución), finaliza el paso activo
 * del temporizador con su tiempo real transcurrido y transiciona atómicamente todos
 * los rollos/placas incluidos de `'Expuesto (Por revelar)'` a `'Revelado'` (INV-02).
 * @see REQ-041 (AC-041.1)
 */
export function completeDevSession(
  devSession: DevSession,
  resultNotes: string,
  rolls: readonly FilmRoll[],
  nowMs: number,
  nowIso: IsoTimestamp,
): { readonly devSession: DevSession; readonly updatedRolls: readonly FilmRoll[] } {
  if (devSession.status === 'Completada') {
    throw new InvalidStateTransitionError(
      'Completada',
      'Completada',
      'La sesión de revelado ya fue completada previamente.',
    );
  }

  let updatedSteps = devSession.steps;

  if (devSession.timerState !== null) {
    const snapshot = computeTimerSnapshot(devSession, nowMs);
    updatedSteps = devSession.steps.map((step, index) => {
      if (index !== snapshot.activeStepIndex) {
        return step;
      }
      const nextStatus =
        step.status === 'En curso' || step.status === 'Pendiente'
          ? 'Completado'
          : step.status;
      return {
        ...step,
        actualDurationMs: snapshot.elapsedMs,
        status: nextStatus,
      };
    });
  }

  const updatedRolls: FilmRoll[] = [];
  for (const rollId of devSession.filmRollIds) {
    const roll = rolls.find((item) => item.id === rollId);
    if (roll === undefined) {
      throw new EntityNotFoundError('Rollo o placa', rollId);
    }
    assertValidFilmRollTransition(roll.status, 'Revelado');
    updatedRolls.push({
      ...roll,
      status: 'Revelado',
      devSessionId: devSession.id,
      updatedAt: nowIso,
    });
  }

  const updatedDevSession: DevSession = {
    ...devSession,
    status: 'Completada',
    steps: updatedSteps,
    timerState: null,
    resultNotes: resultNotes.trim(),
    completedAt: nowIso,
    updatedAt: nowIso,
  };

  return { devSession: updatedDevSession, updatedRolls };
}
