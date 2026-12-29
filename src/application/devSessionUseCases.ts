// src/application/devSessionUseCases.ts

import {
  completeDevSession,
  createDevSession,
  type CreateDevSessionInput,
} from '../domain/devSessionRules';
import { EntityNotFoundError } from '../domain/errors';
import {
  advanceDevTimerStep,
  pauseDevTimer,
  resumeDevTimer,
  skipDevTimerStep,
  startDevTimer,
} from '../domain/timerEngine';
import type {
  CameraStudioDataset,
  DevSession,
  EntityId,
  FilmRoll,
} from '../domain/types';
import type { AppDependencies } from './appServices';

function findDevSessionOrThrow(
  dataset: CameraStudioDataset,
  devSessionId: EntityId,
): DevSession {
  const session = dataset.devSessions.find((item) => item.id === devSessionId);
  if (session === undefined) {
    throw new EntityNotFoundError('Sesión de revelado', devSessionId);
  }
  return session;
}

function upsertById<T extends { readonly id: EntityId }>(
  items: readonly T[],
  updated: T,
): readonly T[] {
  const index = items.findIndex((item) => item.id === updated.id);
  if (index === -1) {
    return [...items, updated];
  }
  return items.map((item, currentIndex) => (currentIndex === index ? updated : item));
}

function upsertManyById<T extends { readonly id: EntityId }>(
  items: readonly T[],
  updates: readonly T[],
): readonly T[] {
  if (updates.length === 0) {
    return items;
  }
  const updateMap = new Map<EntityId, T>();
  for (const item of updates) {
    updateMap.set(item.id, item);
  }
  const seen = new Set<EntityId>();
  const next = items.map((item) => {
    const replacement = updateMap.get(item.id);
    if (replacement !== undefined) {
      seen.add(item.id);
      return replacement;
    }
    return item;
  });
  for (const item of updates) {
    if (!seen.has(item.id)) {
      next.push(item);
    }
  }
  return next;
}

async function safeAcquireWakeLock(deps: AppDependencies): Promise<void> {
  try {
    await deps.wakeLock.acquire();
  } catch {
    // Degradación elegante si Screen Wake Lock API no está disponible o es rechazada.
  }
}

async function safeReleaseWakeLock(deps: AppDependencies): Promise<void> {
  try {
    await deps.wakeLock.release();
  } catch {
    // Degradación elegante si la liberación del Wake Lock falla.
  }
}

/**
 * Crea una sesión de revelado casero (modo Temporizador o Manual), persiste la
 * sesión y los rollos/placas actualizados en una única transacción atómica y
 * devuelve el nuevo estado inmutable del dataset.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function createDevSessionUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: CreateDevSessionInput,
): Promise<{
  readonly devSession: DevSession;
  readonly updatedRolls: readonly FilmRoll[];
  readonly dataset: CameraStudioDataset;
}> {
  const devSessionId = deps.idGenerator.generateId();
  const stepIds: EntityId[] = [];
  for (const step of input.steps) {
    if (step.id === undefined || step.id.length === 0) {
      stepIds.push(deps.idGenerator.generateId());
    }
  }

  const { devSession, updatedRolls } = createDevSession(
    devSessionId,
    input,
    stepIds,
    {
      filmRolls: dataset.filmRolls,
      filmStocks: dataset.filmStocks,
      processes: dataset.devProcesses,
      formulas: dataset.devFormulas,
      existingDevSessions: dataset.devSessions,
    },
    deps.clock.nowMs(),
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    devSessions: [devSession],
    filmRolls: [...updatedRolls],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, devSession),
    filmRolls: upsertManyById(dataset.filmRolls, updatedRolls),
  };

  return { devSession, updatedRolls, dataset: nextDataset };
}

/**
 * Inicia el temporizador de una sesión de revelado, persiste el cambio de forma
 * inmediata y solicita el bloqueo de pantalla (Wake Lock) en modo best-effort.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function startDevSessionTimerUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
): Promise<{ readonly devSession: DevSession; readonly dataset: CameraStudioDataset }> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const updated = startDevTimer(session, deps.clock.nowMs(), deps.clock.nowIso());

  await deps.repository.commitBatch({ devSessions: [updated] });
  await safeAcquireWakeLock(deps);

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updated),
  };

  return { devSession: updated, dataset: nextDataset };
}

/**
 * Pausa el temporizador de una sesión de revelado, persiste el acumulado de
 * milisegundos del paso activo y libera el bloqueo de pantalla en modo best-effort.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function pauseDevSessionTimerUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
): Promise<{ readonly devSession: DevSession; readonly dataset: CameraStudioDataset }> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const updated = pauseDevTimer(session, deps.clock.nowMs(), deps.clock.nowIso());

  await deps.repository.commitBatch({ devSessions: [updated] });
  await safeReleaseWakeLock(deps);

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updated),
  };

  return { devSession: updated, dataset: nextDataset };
}

/**
 * Reanuda el temporizador de una sesión de revelado pausada, persiste la nueva
 * marca temporal de inicio y solicita el bloqueo de pantalla en modo best-effort.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function resumeDevSessionTimerUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
): Promise<{ readonly devSession: DevSession; readonly dataset: CameraStudioDataset }> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const updated = resumeDevTimer(session, deps.clock.nowMs(), deps.clock.nowIso());

  await deps.repository.commitBatch({ devSessions: [updated] });
  await safeAcquireWakeLock(deps);

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updated),
  };

  return { devSession: updated, dataset: nextDataset };
}

/**
 * Marca el paso activo como Completado y avanza al siguiente paso (o pausa en
 * el último paso). Si la sesión queda en estado Pausada, libera el Wake Lock.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function advanceDevSessionStepUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
): Promise<{ readonly devSession: DevSession; readonly dataset: CameraStudioDataset }> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const updated = advanceDevTimerStep(session, deps.clock.nowMs(), deps.clock.nowIso());

  await deps.repository.commitBatch({ devSessions: [updated] });
  if (updated.status === 'Pausada') {
    await safeReleaseWakeLock(deps);
  }

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updated),
  };

  return { devSession: updated, dataset: nextDataset };
}

/**
 * Marca el paso activo como Saltado y avanza al siguiente paso (o pausa en el
 * último paso). Si la sesión queda en estado Pausada, libera el Wake Lock.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function skipDevSessionStepUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
): Promise<{ readonly devSession: DevSession; readonly dataset: CameraStudioDataset }> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const updated = skipDevTimerStep(session, deps.clock.nowMs(), deps.clock.nowIso());

  await deps.repository.commitBatch({ devSessions: [updated] });
  if (updated.status === 'Pausada') {
    await safeReleaseWakeLock(deps);
  }

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updated),
  };

  return { devSession: updated, dataset: nextDataset };
}

/**
 * Completa una sesión de revelado, transiciona atómicamente todos los rollos o
 * placas a estado Revelado en una única transacción IndexedDB y libera el Wake Lock.
 *
 * @see REQ-034..REQ-041 (AC-034.1..AC-041.1), NFR-003, NFR-005
 */
export async function completeDevSessionUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  devSessionId: EntityId,
  resultNotes: string,
): Promise<{
  readonly devSession: DevSession;
  readonly updatedRolls: readonly FilmRoll[];
  readonly dataset: CameraStudioDataset;
}> {
  const session = findDevSessionOrThrow(dataset, devSessionId);
  const { devSession: updatedSession, updatedRolls } = completeDevSession(
    session,
    resultNotes,
    dataset.filmRolls,
    deps.clock.nowMs(),
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    devSessions: [updatedSession],
    filmRolls: [...updatedRolls],
  });
  await safeReleaseWakeLock(deps);

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    devSessions: upsertById(dataset.devSessions, updatedSession),
    filmRolls: upsertManyById(dataset.filmRolls, updatedRolls),
  };

  return { devSession: updatedSession, updatedRolls, dataset: nextDataset };
}
