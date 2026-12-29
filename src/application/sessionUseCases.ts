// src/application/sessionUseCases.ts

import { EntityNotFoundError } from '../domain/errors';
import {
  archiveFilmRoll,
  createFilmRoll,
  type FilmRollInput,
} from '../domain/filmRollRules';
import {
  annulExposure,
  createExposure,
  finishPhotoSession,
  setPhotoSessionArchiveState,
  startPhotoSession,
  updateExposure,
  type CreateExposureInput,
  type StartPhotoSessionInput,
  type UpdateExposureInput,
} from '../domain/sessionRules';
import type {
  CameraStudioDataset,
  CodeSequence,
  EntityId,
  Exposure,
  FilmRoll,
  PhotoSession,
} from '../domain/types';
import type { AppDependencies } from './appServices';

/**
 * Inserta o reemplaza un registro en un arreglo inmutable según su identificador `id`.
 */
function upsertById<T extends { readonly id: EntityId }>(
  items: readonly T[],
  record: T,
): readonly T[] {
  const index = items.findIndex((item) => item.id === record.id);
  if (index === -1) {
    return [...items, record];
  }
  const next = items.slice();
  next[index] = record;
  return next;
}

/**
 * Inserta o reemplaza una secuencia de código según su clave determinista `key`.
 */
function upsertSequenceByKey(
  items: readonly CodeSequence[],
  record: CodeSequence,
): readonly CodeSequence[] {
  const index = items.findIndex((item) => item.key === record.key);
  if (index === -1) {
    return [...items, record];
  }
  const next = items.slice();
  next[index] = record;
  return next;
}

/**
 * Da de alta un nuevo rollo o placa/chasis en estado `'En Stock'` asignando su código
 * secuencial determinista y persistiendo `filmRolls` + `codeSequences` de forma atómica
 * en una única transacción (INV-01, INV-03, Atomic-Write-First).
 * @see REQ-019, REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), NFR-005
 */
export async function createFilmRollUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: FilmRollInput,
): Promise<{
  readonly roll: FilmRoll;
  readonly updatedSequence: CodeSequence;
  readonly dataset: CameraStudioDataset;
}> {
  const { roll, updatedSequence } = createFilmRoll(
    deps.idGenerator.generateId(),
    input,
    {
      filmStocks: dataset.filmStocks,
      formats: dataset.negativeFormats,
      sequences: dataset.codeSequences,
      year: deps.clock.currentLocalYear(),
    },
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    filmRolls: [roll],
    codeSequences: [updatedSequence],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    filmRolls: upsertById(dataset.filmRolls, roll),
    codeSequences: upsertSequenceByKey(dataset.codeSequences, updatedSequence),
  };

  return { roll, updatedSequence, dataset: nextDataset };
}

/**
 * Archiva manualmente un rollo o placa de forma irreversible desde `'En Stock'` o
 * `'Revelado'` sin borrarlo físicamente ni reutilizar su código (INV-01, INV-02, INV-07).
 * @see REQ-021, REQ-023 (AC-021.1, AC-023.1, AC-023.2), NFR-005
 */
export async function archiveFilmRollUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  rollId: EntityId,
  reason: string,
): Promise<{
  readonly roll: FilmRoll;
  readonly dataset: CameraStudioDataset;
}> {
  const current = dataset.filmRolls.find((item) => item.id === rollId);
  if (current === undefined) {
    throw new EntityNotFoundError('Rollo/Placa', rollId);
  }

  const updatedRoll = archiveFilmRoll(current, reason, deps.clock.nowIso());

  await deps.repository.commitBatch({
    filmRolls: [updatedRoll],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    filmRolls: upsertById(dataset.filmRolls, updatedRoll),
  };

  return { roll: updatedRoll, dataset: nextDataset };
}

/**
 * Inicia una nueva sesión fotográfica (analógica o digital) en estado `'En curso'`.
 * Si es analógica, persiste la sesión y la transición del rollo/placa a `'Cargado'`
 * de forma atómica en una única transacción `commitBatch` (INV-02, INV-03, INV-06).
 * @see REQ-025, REQ-026, REQ-027, REQ-028 (AC-026.1, AC-026.2, AC-027.1, AC-027.2, AC-028.1), NFR-005
 */
export async function startPhotoSessionUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  input: StartPhotoSessionInput,
): Promise<{
  readonly session: PhotoSession;
  readonly updatedRoll: FilmRoll | null;
  readonly dataset: CameraStudioDataset;
}> {
  const { session, updatedRoll } = startPhotoSession(
    deps.idGenerator.generateId(),
    input,
    {
      kits: dataset.kits,
      bodies: dataset.cameraBodies,
      formats: dataset.negativeFormats,
      filmRolls: dataset.filmRolls,
    },
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    photoSessions: [session],
    ...(updatedRoll !== null ? { filmRolls: [updatedRoll] } : {}),
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    photoSessions: upsertById(dataset.photoSessions, session),
    filmRolls:
      updatedRoll !== null
        ? upsertById(dataset.filmRolls, updatedRoll)
        : dataset.filmRolls,
  };

  return { session, updatedRoll, dataset: nextDataset };
}

/**
 * Finaliza una sesión fotográfica `'En curso'` (incluso con 0 exposiciones).
 * Si es analógica, persiste la sesión finalizada y la transición del rollo/placa a
 * `'Expuesto (Por revelar)'` en una única transacción `commitBatch` (INV-02).
 * @see REQ-032 (AC-032.1, AC-032.2), NFR-005
 */
export async function finishPhotoSessionUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  sessionId: EntityId,
): Promise<{
  readonly session: PhotoSession;
  readonly updatedRoll: FilmRoll | null;
  readonly dataset: CameraStudioDataset;
}> {
  const current = dataset.photoSessions.find((item) => item.id === sessionId);
  if (current === undefined) {
    throw new EntityNotFoundError('Sesión fotográfica', sessionId);
  }

  const linkedRoll =
    current.filmRollId !== null
      ? (dataset.filmRolls.find((item) => item.id === current.filmRollId) ?? null)
      : null;

  const { session, updatedRoll } = finishPhotoSession(
    current,
    linkedRoll,
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    photoSessions: [session],
    ...(updatedRoll !== null ? { filmRolls: [updatedRoll] } : {}),
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    photoSessions: upsertById(dataset.photoSessions, session),
    filmRolls:
      updatedRoll !== null
        ? upsertById(dataset.filmRolls, updatedRoll)
        : dataset.filmRolls,
  };

  return { session, updatedRoll, dataset: nextDataset };
}

/**
 * Archiva una sesión `'Finalizada'` o la restaura desde `'Archivada'` a `'Finalizada'`
 * sin alterar sus exposiciones ni el estado de su rollo/placa (INV-07).
 * @see REQ-033 (AC-033.1), NFR-005
 */
export async function archivePhotoSessionUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  sessionId: EntityId,
  archived: boolean,
): Promise<{
  readonly session: PhotoSession;
  readonly dataset: CameraStudioDataset;
}> {
  const current = dataset.photoSessions.find((item) => item.id === sessionId);
  if (current === undefined) {
    throw new EntityNotFoundError('Sesión fotográfica', sessionId);
  }

  const updated = setPhotoSessionArchiveState(current, archived, deps.clock.nowIso());

  await deps.repository.commitBatch({
    photoSessions: [updated],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    photoSessions: upsertById(dataset.photoSessions, updated),
  };

  return { session: updated, dataset: nextDataset };
}

/**
 * Registra una nueva exposición en una sesión `'En curso'`, aplicando herencia del
 * lente por defecto del Kit, validación de pertenencia al Kit (INV-05), límite de
 * placa/chasis (INV-03) y advertencia no bloqueante para rollos (AC-030.3).
 * @see REQ-029, REQ-030, REQ-031 (AC-029.1, AC-029.2, AC-030.1, AC-030.2, AC-030.3, AC-031.1, AC-031.2), NFR-005
 */
export async function addExposureUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  sessionId: EntityId,
  input: CreateExposureInput,
): Promise<{
  readonly exposure: Exposure;
  readonly exceededExpectedWarning: boolean;
  readonly dataset: CameraStudioDataset;
}> {
  const session = dataset.photoSessions.find((item) => item.id === sessionId);
  if (session === undefined) {
    throw new EntityNotFoundError('Sesión fotográfica', sessionId);
  }

  const kit = dataset.kits.find((item) => item.id === session.kitId);
  if (kit === undefined) {
    throw new EntityNotFoundError('Kit', session.kitId);
  }

  const body = dataset.cameraBodies.find((item) => item.id === session.bodyId);
  if (body === undefined) {
    throw new EntityNotFoundError('Cuerpo', session.bodyId);
  }

  let roll: FilmRoll | null = null;
  if (session.filmRollId !== null) {
    const foundRoll = dataset.filmRolls.find((item) => item.id === session.filmRollId);
    if (foundRoll === undefined) {
      throw new EntityNotFoundError('Rollo/Placa', session.filmRollId);
    }
    roll = foundRoll;
  }

  const { exposure, exceededExpectedWarning } = createExposure(
    deps.idGenerator.generateId(),
    session,
    input,
    {
      kit,
      body,
      roll,
      existingExposures: dataset.exposures,
    },
    deps.clock.nowIso(),
  );

  await deps.repository.commitBatch({
    exposures: [exposure],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    exposures: upsertById(dataset.exposures, exposure),
  };

  return { exposure, exceededExpectedWarning, dataset: nextDataset };
}

/**
 * Actualiza los atributos editables de una exposición existente validando que el lente
 * pertenezca al Kit de la sesión sin alterar su numeración ni estado (INV-05, INV-07).
 * @see REQ-030, REQ-031 (AC-030.1, AC-031.1), NFR-005
 */
export async function updateExposureUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  exposureId: EntityId,
  input: UpdateExposureInput,
): Promise<{
  readonly exposure: Exposure;
  readonly dataset: CameraStudioDataset;
}> {
  const current = dataset.exposures.find((item) => item.id === exposureId);
  if (current === undefined) {
    throw new EntityNotFoundError('Exposición', exposureId);
  }

  const session = dataset.photoSessions.find((item) => item.id === current.sessionId);
  if (session === undefined) {
    throw new EntityNotFoundError('Sesión fotográfica', current.sessionId);
  }

  const kit = dataset.kits.find((item) => item.id === session.kitId);
  if (kit === undefined) {
    throw new EntityNotFoundError('Kit', session.kitId);
  }

  const body = dataset.cameraBodies.find((item) => item.id === session.bodyId);
  if (body === undefined) {
    throw new EntityNotFoundError('Cuerpo', session.bodyId);
  }

  const updated = updateExposure(current, input, { kit, body }, deps.clock.nowIso());

  await deps.repository.commitBatch({
    exposures: [updated],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    exposures: upsertById(dataset.exposures, updated),
  };

  return { exposure: updated, dataset: nextDataset };
}

/**
 * Marca una exposición como `'Anulada'` sin eliminarla físicamente ni renumerar las
 * demás exposiciones de la sesión (INV-07).
 * @see REQ-031 (AC-031.1, AC-031.2), NFR-005
 */
export async function annulExposureUseCase(
  dataset: CameraStudioDataset,
  deps: AppDependencies,
  exposureId: EntityId,
): Promise<{
  readonly exposure: Exposure;
  readonly dataset: CameraStudioDataset;
}> {
  const current = dataset.exposures.find((item) => item.id === exposureId);
  if (current === undefined) {
    throw new EntityNotFoundError('Exposición', exposureId);
  }

  const updated = annulExposure(current, deps.clock.nowIso());

  await deps.repository.commitBatch({
    exposures: [updated],
  });

  const nextDataset: CameraStudioDataset = {
    ...dataset,
    exposures: upsertById(dataset.exposures, updated),
  };

  return { exposure: updated, dataset: nextDataset };
}
