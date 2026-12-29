import {
  EntityNotFoundError,
  ExposureRuleError,
  InvalidStateTransitionError,
  RollAssignmentError,
  ValidationError,
} from './errors';
import {
  assertValidFilmRollTransition,
  isRollCompatibleWithFrameFormat,
} from './filmRollRules';
import { getKitLensIds } from './kitRules';
import type {
  CameraBody,
  EntityId,
  Exposure,
  FilmRoll,
  IsoTimestamp,
  Kit,
  NegativeFormat,
  PhotoSession,
} from './types';

/**
 * Datos de entrada para iniciar una nueva sesión fotográfica (analógica o digital).
 * @see REQ-026, REQ-027, REQ-028 (AC-026.1, AC-026.2, AC-027.1, AC-027.2, AC-028.1)
 */
export interface StartPhotoSessionInput {
  readonly title: string;
  readonly kitId: EntityId;
  readonly filmRollId: EntityId | null;
  readonly frameFormatId: EntityId | null;
  /** Opcional: permite ajustar expectedExposures del rollo (35mm/120) según el formato de cuadro */
  readonly overrideExpectedExposures?: number | null;
  readonly location: string;
  readonly notes: string;
}

/**
 * Datos de entrada para registrar una nueva exposición / fotograma en una sesión en curso.
 * @see REQ-029, REQ-030 (AC-029.1, AC-029.2, AC-030.1, AC-030.2, AC-030.3)
 */
export interface CreateExposureInput {
  readonly lensId: EntityId | null;
  readonly effectiveIso: number;
  readonly shutterSpeed: string;
  readonly aperture: string;
  readonly exposureCompensation: string;
  readonly filter: string;
  readonly notes: string;
  readonly takenAt?: IsoTimestamp;
}

/**
 * Datos de entrada para editar una exposición existente sin alterar su numeración ni estado.
 * @see REQ-030, REQ-031 (AC-030.1, AC-031.1)
 */
export interface UpdateExposureInput {
  readonly lensId: EntityId | null;
  readonly effectiveIso: number;
  readonly shutterSpeed: string;
  readonly aperture: string;
  readonly exposureCompensation: string;
  readonly filter: string;
  readonly notes: string;
}

/**
 * Resuelve y valida que el lente de una exposición pertenezca al Kit o sea `null` en cuerpos de lente fijo (INV-05).
 */
function resolveAndValidateExposureLens(
  lensId: EntityId | null,
  kit: Kit,
  body: CameraBody,
): EntityId | null {
  if (!body.interchangeableLens) {
    if (lensId !== null) {
      throw new ExposureRuleError(
        'LENS_NOT_IN_KIT',
        `El cuerpo "${body.brand} ${body.model}" es de lente fijo y no admite asignar un lente externo en la exposición.`,
        { kitId: kit.id, bodyId: body.id, lensId },
      );
    }
    return null;
  }

  const resolvedLensId = lensId ?? kit.defaultLensId;
  if (resolvedLensId === null) {
    throw new ExposureRuleError(
      'LENS_NOT_IN_KIT',
      `El Kit "${kit.name}" no tiene un lente por defecto asignado para esta exposición.`,
      { kitId: kit.id, bodyId: body.id },
    );
  }

  const allowedLensIds = getKitLensIds(kit);
  if (!allowedLensIds.includes(resolvedLensId)) {
    throw new ExposureRuleError(
      'LENS_NOT_IN_KIT',
      `El lente seleccionado no pertenece al Kit "${kit.name}" de la sesión.`,
      { kitId: kit.id, bodyId: body.id, lensId: resolvedLensId, allowedLensIds },
    );
  }

  return resolvedLensId;
}

/**
 * Valida que el ISO efectivo sea un entero positivo mayor a 0.
 */
function assertValidEffectiveIso(effectiveIso: number): void {
  if (!Number.isInteger(effectiveIso) || effectiveIso <= 0) {
    throw new ValidationError(
      `El ISO efectivo (${effectiveIso}) debe ser un número entero positivo mayor a 0.`,
      { effectiveIso },
    );
  }
}

/**
 * Inicia una nueva sesión fotográfica en estado `'En curso'` y, si es analógica,
 * transiciona atómicamente el rollo o placa de `'En Stock'` a `'Cargado'` (INV-02, INV-03, INV-06).
 * Permite múltiples sesiones `'En curso'` simultáneas con el mismo cuerpo o Kit.
 * @see REQ-025, REQ-026, REQ-027, REQ-028 (AC-026.1, AC-026.2, AC-027.1, AC-027.2, AC-028.1)
 */
export function startPhotoSession(
  sessionId: EntityId,
  input: StartPhotoSessionInput,
  ctx: {
    readonly kits: readonly Kit[];
    readonly bodies: readonly CameraBody[];
    readonly formats: readonly NegativeFormat[];
    readonly filmRolls: readonly FilmRoll[];
  },
  nowIso: IsoTimestamp,
): { readonly session: PhotoSession; readonly updatedRoll: FilmRoll | null } {
  const trimmedTitle = input.title.trim();
  if (trimmedTitle.length === 0) {
    throw new ValidationError('El título de la sesión es obligatorio.');
  }

  const kit = ctx.kits.find((item) => item.id === input.kitId);
  if (!kit) {
    throw new EntityNotFoundError('Kit', input.kitId);
  }
  if (kit.status !== 'Activo') {
    throw new ValidationError(
      `El Kit "${kit.name}" está archivado y no puede utilizarse para iniciar una nueva sesión.`,
      { kitId: kit.id, status: kit.status },
    );
  }

  const body = ctx.bodies.find((item) => item.id === kit.bodyId);
  if (!body) {
    throw new EntityNotFoundError('Cuerpo', kit.bodyId);
  }
  if (body.status !== 'Activo') {
    throw new ValidationError(
      `El cuerpo "${body.brand} ${body.model}" está archivado y no puede utilizarse para iniciar una nueva sesión.`,
      { bodyId: body.id, status: body.status },
    );
  }

  if (body.technology === 'Digital') {
    if (input.filmRollId !== null) {
      throw new RollAssignmentError(
        'DIGITAL_FILM_FORBIDDEN',
        'Las sesiones digitales no admiten vincular un rollo o placa de película.',
        { bodyId: body.id, filmRollId: input.filmRollId },
      );
    }

    if (input.frameFormatId !== null) {
      const frameFormat = ctx.formats.find((item) => item.id === input.frameFormatId);
      if (!frameFormat) {
        throw new EntityNotFoundError('Formato de negativo', input.frameFormatId);
      }
      if (frameFormat.category !== 'Digital') {
        throw new ValidationError(
          `El formato "${frameFormat.name}" no es digital y no es compatible con una sesión digital.`,
          { frameFormatId: frameFormat.id, category: frameFormat.category },
        );
      }
      if (!body.compatibleFormatIds.includes(frameFormat.id)) {
        throw new ValidationError(
          `El formato "${frameFormat.name}" no es compatible con el cuerpo "${body.brand} ${body.model}".`,
          { bodyId: body.id, frameFormatId: frameFormat.id },
        );
      }
    }

    const session: PhotoSession = {
      id: sessionId,
      title: trimmedTitle,
      type: 'Digital',
      kitId: kit.id,
      bodyId: body.id,
      filmRollId: null,
      frameFormatId: input.frameFormatId,
      location: input.location.trim(),
      notes: input.notes.trim(),
      status: 'En curso',
      startedAt: nowIso,
      finishedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return { session, updatedRoll: null };
  }

  // Sesión Analógica
  if (input.filmRollId === null) {
    throw new ValidationError(
      'Las sesiones analógicas requieren seleccionar un rollo o placa en stock.',
      { kitId: kit.id, bodyId: body.id },
    );
  }

  const roll = ctx.filmRolls.find((item) => item.id === input.filmRollId);
  if (!roll) {
    throw new EntityNotFoundError('Rollo/Placa', input.filmRollId);
  }

  if (roll.status !== 'En Stock' || roll.sessionId !== null) {
    throw new RollAssignmentError(
      'ROLL_ALREADY_ASSIGNED',
      `El rollo o placa "${roll.code}" no está disponible (estado actual: "${roll.status}") y no puede vincularse a otra sesión.`,
      { filmRollId: roll.id, rollCode: roll.code, status: roll.status, sessionId: roll.sessionId },
    );
  }

  assertValidFilmRollTransition(roll.status, 'Cargado');

  if (input.frameFormatId === null) {
    throw new ValidationError(
      'Debe seleccionar un formato de cuadro para iniciar la sesión analógica.',
      { kitId: kit.id, bodyId: body.id },
    );
  }

  const frameFormat = ctx.formats.find((item) => item.id === input.frameFormatId);
  if (!frameFormat) {
    throw new EntityNotFoundError('Formato de negativo', input.frameFormatId);
  }

  if (!body.compatibleFormatIds.includes(frameFormat.id)) {
    throw new ValidationError(
      `El formato de cuadro "${frameFormat.name}" no es compatible con el cuerpo "${body.brand} ${body.model}".`,
      { bodyId: body.id, frameFormatId: frameFormat.id },
    );
  }

  if (!isRollCompatibleWithFrameFormat(roll, frameFormat)) {
    throw new ValidationError(
      `El rollo o placa "${roll.code}" (${roll.formatCategory}) no es compatible con el formato de cuadro "${frameFormat.name}" (${frameFormat.category}).`,
      {
        filmRollId: roll.id,
        rollFormatCategory: roll.formatCategory,
        rollFormatId: roll.formatId,
        frameFormatId: frameFormat.id,
        frameFormatCategory: frameFormat.category,
      },
    );
  }

  let expectedExposures = roll.expectedExposures;
  if (roll.modality === 'Placa/Chasis') {
    if (
      input.overrideExpectedExposures !== undefined &&
      input.overrideExpectedExposures !== null &&
      input.overrideExpectedExposures !== 1
    ) {
      throw new ValidationError(
        `Una placa o chasis de Gran Formato debe tener exactamente 1 exposición esperada (recibido: ${input.overrideExpectedExposures}).`,
        { overrideExpectedExposures: input.overrideExpectedExposures },
      );
    }
    expectedExposures = 1;
  } else if (
    input.overrideExpectedExposures !== undefined &&
    input.overrideExpectedExposures !== null
  ) {
    if (
      !Number.isInteger(input.overrideExpectedExposures) ||
      input.overrideExpectedExposures < 1
    ) {
      throw new ValidationError(
        `Las exposiciones esperadas (${input.overrideExpectedExposures}) deben ser un número entero positivo mayor o igual a 1.`,
        { overrideExpectedExposures: input.overrideExpectedExposures },
      );
    }
    expectedExposures = input.overrideExpectedExposures;
  }

  const session: PhotoSession = {
    id: sessionId,
    title: trimmedTitle,
    type: 'Analógica',
    kitId: kit.id,
    bodyId: body.id,
    filmRollId: roll.id,
    frameFormatId: frameFormat.id,
    location: input.location.trim(),
    notes: input.notes.trim(),
    status: 'En curso',
    startedAt: nowIso,
    finishedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const updatedRoll: FilmRoll = {
    ...roll,
    status: 'Cargado',
    sessionId,
    expectedExposures,
    updatedAt: nowIso,
  };

  return { session, updatedRoll };
}

/**
 * Finaliza una sesión fotográfica `'En curso'` (incluso con 0 exposiciones registradas).
 * Si la sesión es analógica, transiciona atómicamente su rollo o placa de `'Cargado'`
 * a `'Expuesto (Por revelar)'` (INV-02).
 * @see REQ-032 (AC-032.1, AC-032.2)
 */
export function finishPhotoSession(
  session: PhotoSession,
  roll: FilmRoll | null,
  nowIso: IsoTimestamp,
): { readonly session: PhotoSession; readonly updatedRoll: FilmRoll | null } {
  if (session.status !== 'En curso') {
    throw new InvalidStateTransitionError(
      session.status,
      'Finalizada',
      'Solo se puede finalizar una sesión que esté en estado "En curso".',
    );
  }

  let updatedRoll: FilmRoll | null = null;
  if (session.type === 'Analógica') {
    if (roll === null || roll.id !== session.filmRollId) {
      throw new ValidationError(
        'No se encontró el rollo o placa correspondiente a la sesión analógica para finalizarla.',
        { sessionId: session.id, expectedFilmRollId: session.filmRollId, receivedRollId: roll?.id ?? null },
      );
    }

    assertValidFilmRollTransition(roll.status, 'Expuesto (Por revelar)');

    updatedRoll = {
      ...roll,
      status: 'Expuesto (Por revelar)',
      updatedAt: nowIso,
    };
  }

  const updatedSession: PhotoSession = {
    ...session,
    status: 'Finalizada',
    finishedAt: nowIso,
    updatedAt: nowIso,
  };

  return { session: updatedSession, updatedRoll };
}

/**
 * Archiva una sesión `'Finalizada'` o la restaura desde `'Archivada'` a `'Finalizada'`
 * sin alterar sus exposiciones ni el estado de su rollo/placa (INV-07).
 * @see REQ-033 (AC-033.1)
 */
export function setPhotoSessionArchiveState(
  session: PhotoSession,
  archived: boolean,
  nowIso: IsoTimestamp,
): PhotoSession {
  if (archived) {
    if (session.status !== 'Finalizada') {
      throw new InvalidStateTransitionError(
        session.status,
        'Archivada',
        'Solo se pueden archivar sesiones en estado "Finalizada".',
      );
    }
    return {
      ...session,
      status: 'Archivada',
      updatedAt: nowIso,
    };
  }

  if (session.status !== 'Archivada') {
    throw new InvalidStateTransitionError(
      session.status,
      'Finalizada',
      'Solo se pueden restaurar sesiones en estado "Archivada".',
    );
  }

  return {
    ...session,
    status: 'Finalizada',
    updatedAt: nowIso,
  };
}

/**
 * Registra una nueva exposición / fotograma en una sesión `'En curso'`, heredando
 * automáticamente el lente por defecto del Kit (o `null` en cuerpos de lente fijo),
 * validando pertenencia del lente al Kit (INV-05), el límite estricto de 1 exposición
 * activa en `Placa/Chasis` (INV-03) y emitiendo advertencia no bloqueante cuando un `Rollo`
 * iguala o supera `expectedExposures` (REQ-030, AC-030.3).
 * La numeración es estrictamente creciente y jamás se renumera (INV-07).
 * @see REQ-029, REQ-030, REQ-031, REQ-032 (AC-029.1, AC-029.2, AC-030.1, AC-030.2, AC-030.3, AC-031.1, AC-031.2)
 */
export function createExposure(
  exposureId: EntityId,
  session: PhotoSession,
  input: CreateExposureInput,
  ctx: {
    readonly kit: Kit;
    readonly body: CameraBody;
    readonly roll: FilmRoll | null;
    readonly existingExposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): { readonly exposure: Exposure; readonly exceededExpectedWarning: boolean } {
  if (session.status !== 'En curso') {
    throw new InvalidStateTransitionError(
      session.status,
      'Nueva exposición',
      'No se pueden agregar exposiciones a una sesión que no esté en estado "En curso".',
    );
  }

  assertValidEffectiveIso(input.effectiveIso);

  const resolvedLensId = resolveAndValidateExposureLens(input.lensId, ctx.kit, ctx.body);

  const sessionExposures = ctx.existingExposures.filter(
    (exposure) => exposure.sessionId === session.id,
  );
  const activeCount = sessionExposures.filter(
    (exposure) => exposure.status === 'Activa',
  ).length;

  if (
    session.type === 'Analógica' &&
    ctx.roll?.modality === 'Placa/Chasis' &&
    activeCount >= 1
  ) {
    throw new ExposureRuleError(
      'EXPOSURE_LIMIT_EXCEEDED',
      'Una placa o chasis de Gran Formato admite máximo 1 exposición activa.',
      { sessionId: session.id, filmRollId: ctx.roll.id, activeCount },
    );
  }

  const exceededExpectedWarning =
    session.type === 'Analógica' &&
    ctx.roll?.modality === 'Rollo' &&
    activeCount + 1 >= ctx.roll.expectedExposures;

  const maxFrameNumber = sessionExposures.reduce(
    (max, exposure) => Math.max(max, exposure.frameNumber),
    0,
  );
  const frameNumber = maxFrameNumber + 1;
  const takenAt = input.takenAt ?? nowIso;

  const exposure: Exposure = {
    id: exposureId,
    sessionId: session.id,
    frameNumber,
    takenAt,
    lensId: resolvedLensId,
    effectiveIso: input.effectiveIso,
    shutterSpeed: input.shutterSpeed.trim(),
    aperture: input.aperture.trim(),
    exposureCompensation: input.exposureCompensation.trim(),
    filter: input.filter.trim(),
    notes: input.notes.trim(),
    status: 'Activa',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { exposure, exceededExpectedWarning };
}

/**
 * Actualiza los atributos de una exposición existente (tanto en sesiones `'En curso'`
 * como `'Finalizada'`) validando que el lente pertenezca al Kit de la sesión (INV-05),
 * sin alterar su identidad, numeración, fecha de toma ni estado (INV-07).
 * @see REQ-030, REQ-031 (AC-030.1, AC-031.1)
 */
export function updateExposure(
  current: Exposure,
  input: UpdateExposureInput,
  ctx: { readonly kit: Kit; readonly body: CameraBody },
  nowIso: IsoTimestamp,
): Exposure {
  assertValidEffectiveIso(input.effectiveIso);

  const resolvedLensId = resolveAndValidateExposureLens(input.lensId, ctx.kit, ctx.body);

  return {
    ...current,
    lensId: resolvedLensId,
    effectiveIso: input.effectiveIso,
    shutterSpeed: input.shutterSpeed.trim(),
    aperture: input.aperture.trim(),
    exposureCompensation: input.exposureCompensation.trim(),
    filter: input.filter.trim(),
    notes: input.notes.trim(),
    updatedAt: nowIso,
  };
}

/**
 * Marca una exposición como `'Anulada'` sin borrarla físicamente ni renumerar las demás exposiciones (INV-07).
 * @see REQ-031 (AC-031.1, AC-031.2)
 */
export function annulExposure(current: Exposure, nowIso: IsoTimestamp): Exposure {
  if (current.status === 'Anulada') {
    throw new InvalidStateTransitionError(
      'Anulada',
      'Anulada',
      'La exposición ya se encuentra en estado "Anulada".',
    );
  }

  return {
    ...current,
    status: 'Anulada',
    updatedAt: nowIso,
  };
}
