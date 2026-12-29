import {
  EntityNotFoundError,
  KitCompatibilityError,
  StructuralEditLockedError,
  ValidationError,
} from './errors';
import type {
  Accessory,
  CameraBody,
  EntityId,
  Exposure,
  IsoTimestamp,
  Kit,
  Lens,
  PhotoSession,
} from './types';

/**
 * Datos de entrada para crear o actualizar un Kit.
 * @see REQ-014, REQ-015, REQ-016, REQ-017, REQ-018
 */
export interface KitInput {
  readonly name: string;
  readonly bodyId: EntityId;
  readonly defaultLensId: EntityId | null;
  readonly additionalLensIds: readonly EntityId[];
  readonly accessoryIds: readonly EntityId[];
  readonly notes: string;
}

/**
 * Deduplica una lista de identificadores preservando su orden de aparición.
 */
function deduplicateIds(ids: readonly EntityId[]): EntityId[] {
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

/**
 * Devuelve todos los IDs de lentes asociados al Kit (lente por defecto primero, seguido de adicionales).
 * Para cuerpos de lente fijo (`defaultLensId === null`), devuelve una lista vacía.
 * @see REQ-015, REQ-017, REQ-030 (AC-015.2, AC-017.1, AC-030.1)
 */
export function getKitLensIds(kit: Kit): readonly EntityId[] {
  if (kit.defaultLensId === null) {
    return [];
  }
  return deduplicateIds([kit.defaultLensId, ...kit.additionalLensIds]);
}

/**
 * Valida la composición estricta de un Kit (INV-04):
 * - Nombre no vacío.
 * - Cuerpo existente (y `'Activo'` cuando `requireActiveEntities` es `true`).
 * - Cuerpo de lente fijo: prohíbe lentes externos.
 * - Cuerpo de lentes intercambiables: exige `defaultLensId` y coincidencia exacta de montura en todos los lentes.
 * - Accesorios: todo accesorio debe incluir explícitamente `body.id` en `compatibleBodyIds` (lista vacía no equivale a universal).
 * @see REQ-014, REQ-015, REQ-016 (AC-014.1, AC-015.1, AC-015.2, AC-015.3, AC-016.1)
 */
export function validateKitComposition(
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
    readonly requireActiveEntities: boolean;
  },
): {
  readonly body: CameraBody;
  readonly normalizedAdditionalLensIds: readonly EntityId[];
  readonly normalizedAccessoryIds: readonly EntityId[];
} {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    throw new ValidationError('El nombre del Kit es obligatorio.');
  }

  const body = ctx.bodies.find((item) => item.id === input.bodyId);
  if (!body) {
    throw new EntityNotFoundError('Cuerpo', input.bodyId);
  }
  if (ctx.requireActiveEntities && body.status !== 'Activo') {
    throw new ValidationError(
      `El cuerpo "${body.brand} ${body.model}" está archivado y no puede seleccionarse para este Kit.`,
      { bodyId: body.id },
    );
  }

  let normalizedAdditionalLensIds: EntityId[] = [];

  if (!body.interchangeableLens) {
    if (input.defaultLensId !== null || input.additionalLensIds.length > 0) {
      throw new KitCompatibilityError(
        `El cuerpo "${body.brand} ${body.model}" es de lente fijo y no admite lentes externos en el Kit.`,
        { bodyId: body.id },
      );
    }
  } else {
    if (input.defaultLensId === null) {
      throw new KitCompatibilityError(
        `El cuerpo "${body.brand} ${body.model}" requiere asignar al menos un lente y un lente por defecto.`,
        { bodyId: body.id },
      );
    }

    const defaultLens = ctx.lenses.find((item) => item.id === input.defaultLensId);
    if (!defaultLens) {
      throw new EntityNotFoundError('Lente', input.defaultLensId);
    }
    if (ctx.requireActiveEntities && defaultLens.status !== 'Activo') {
      throw new ValidationError(
        `El lente "${defaultLens.brand} ${defaultLens.model}" está archivado y no puede asignarse a un Kit nuevo.`,
        { lensId: defaultLens.id },
      );
    }
    if (defaultLens.mountId !== body.mountId) {
      throw new KitCompatibilityError(
        `El lente por defecto "${defaultLens.brand} ${defaultLens.model}" no coincide con la montura del cuerpo "${body.brand} ${body.model}".`,
        {
          bodyId: body.id,
          bodyMountId: body.mountId,
          lensId: defaultLens.id,
          lensMountId: defaultLens.mountId,
        },
      );
    }

    normalizedAdditionalLensIds = deduplicateIds(input.additionalLensIds).filter(
      (lensId) => lensId !== input.defaultLensId,
    );

    for (const lensId of normalizedAdditionalLensIds) {
      const lens = ctx.lenses.find((item) => item.id === lensId);
      if (!lens) {
        throw new EntityNotFoundError('Lente', lensId);
      }
      if (ctx.requireActiveEntities && lens.status !== 'Activo') {
        throw new ValidationError(
          `El lente "${lens.brand} ${lens.model}" está archivado y no puede asignarse a un Kit nuevo.`,
          { lensId: lens.id },
        );
      }
      if (lens.mountId !== body.mountId) {
        throw new KitCompatibilityError(
          `El lente adicional "${lens.brand} ${lens.model}" no coincide con la montura del cuerpo "${body.brand} ${body.model}".`,
          {
            bodyId: body.id,
            bodyMountId: body.mountId,
            lensId: lens.id,
            lensMountId: lens.mountId,
          },
        );
      }
    }
  }

  const normalizedAccessoryIds = deduplicateIds(input.accessoryIds);
  for (const accessoryId of normalizedAccessoryIds) {
    const accessory = ctx.accessories.find((item) => item.id === accessoryId);
    if (!accessory) {
      throw new EntityNotFoundError('Accesorio', accessoryId);
    }
    if (ctx.requireActiveEntities && accessory.status !== 'Activo') {
      throw new ValidationError(
        `El accesorio "${accessory.name}" está archivado y no puede asignarse a un Kit nuevo.`,
        { accessoryId: accessory.id },
      );
    }
    if (!accessory.compatibleBodyIds.includes(body.id)) {
      throw new KitCompatibilityError(
        `El accesorio "${accessory.name}" no es compatible con el cuerpo "${body.brand} ${body.model}".`,
        { bodyId: body.id, accessoryId: accessory.id },
      );
    }
  }

  return {
    body,
    normalizedAdditionalLensIds,
    normalizedAccessoryIds,
  };
}

/**
 * Crea un nuevo Kit validando estrictamente la compatibilidad (INV-04) y exigiendo entidades activas.
 * También se utiliza para la creación de Kits al vuelo al iniciar una sesión.
 * @see REQ-014, REQ-015, REQ-016, REQ-018 (AC-014.1, AC-015.1, AC-015.2, AC-015.3, AC-016.1, AC-018.1)
 */
export function createKit(
  id: EntityId,
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
  },
  nowIso: IsoTimestamp,
): Kit {
  const { body, normalizedAdditionalLensIds, normalizedAccessoryIds } = validateKitComposition(
    input,
    {
      bodies: ctx.bodies,
      lenses: ctx.lenses,
      accessories: ctx.accessories,
      requireActiveEntities: true,
    },
  );

  return {
    id,
    name: input.name.trim(),
    bodyId: body.id,
    defaultLensId: body.interchangeableLens ? input.defaultLensId : null,
    additionalLensIds: normalizedAdditionalLensIds,
    accessoryIds: normalizedAccessoryIds,
    notes: input.notes.trim(),
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Kit existente preservando integridad estructural e histórica (INV-04, REQ-017):
 * - Bloquea el cambio de cuerpo si el Kit tiene cualquier sesión registrada.
 * - Permite conservar entidades ya asignadas aunque estén archivadas, pero exige estado `'Activo'` para cualquier entidad recién agregada.
 * - Bloquea el retiro de lentes usados en exposiciones `'Activa'` de sesiones `'En curso'`.
 * @see REQ-014, REQ-015, REQ-016, REQ-017 (AC-017.1, AC-017.2)
 */
export function updateKit(
  current: Kit,
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
    readonly sessions: readonly PhotoSession[];
    readonly exposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): Kit {
  const kitSessions = ctx.sessions.filter((session) => session.kitId === current.id);

  if (kitSessions.length > 0 && input.bodyId !== current.bodyId) {
    throw new StructuralEditLockedError(
      'No se puede cambiar el cuerpo de un Kit que ya tiene sesiones fotográficas registradas.',
      { kitId: current.id, currentBodyId: current.bodyId, nextBodyId: input.bodyId },
    );
  }

  const { body, normalizedAdditionalLensIds, normalizedAccessoryIds } = validateKitComposition(
    input,
    {
      bodies: ctx.bodies,
      lenses: ctx.lenses,
      accessories: ctx.accessories,
      requireActiveEntities: false,
    },
  );

  if (body.id !== current.bodyId && body.status !== 'Activo') {
    throw new ValidationError(
      `El cuerpo "${body.brand} ${body.model}" está archivado y no puede asignarse al actualizar el Kit.`,
      { bodyId: body.id },
    );
  }

  const nextDefaultLensId = body.interchangeableLens ? input.defaultLensId : null;
  const currentLensIds = new Set<EntityId>(getKitLensIds(current));
  const nextLensIds =
    nextDefaultLensId === null
      ? []
      : deduplicateIds([nextDefaultLensId, ...normalizedAdditionalLensIds]);

  for (const lensId of nextLensIds) {
    if (!currentLensIds.has(lensId)) {
      const lens = ctx.lenses.find((item) => item.id === lensId);
      if (lens && lens.status !== 'Activo') {
        throw new ValidationError(
          `El lente "${lens.brand} ${lens.model}" está archivado y no puede agregarse al Kit.`,
          { lensId: lens.id },
        );
      }
    }
  }

  const currentAccessoryIds = new Set<EntityId>(current.accessoryIds);
  for (const accessoryId of normalizedAccessoryIds) {
    if (!currentAccessoryIds.has(accessoryId)) {
      const accessory = ctx.accessories.find((item) => item.id === accessoryId);
      if (accessory && accessory.status !== 'Activo') {
        throw new ValidationError(
          `El accesorio "${accessory.name}" está archivado y no puede agregarse al Kit.`,
          { accessoryId: accessory.id },
        );
      }
    }
  }

  const openSessionIds = new Set<EntityId>(
    kitSessions.filter((session) => session.status === 'En curso').map((session) => session.id),
  );

  if (openSessionIds.size > 0) {
    const nextLensIdSet = new Set<EntityId>(nextLensIds);
    for (const exposure of ctx.exposures) {
      if (
        openSessionIds.has(exposure.sessionId) &&
        exposure.status === 'Activa' &&
        exposure.lensId !== null &&
        !nextLensIdSet.has(exposure.lensId)
      ) {
        throw new StructuralEditLockedError(
          'No se puede retirar un lente del Kit mientras esté referenciado por una exposición activa en una sesión en curso.',
          {
            kitId: current.id,
            lensId: exposure.lensId,
            sessionId: exposure.sessionId,
            exposureId: exposure.id,
          },
        );
      }
    }
  }

  return {
    id: current.id,
    name: input.name.trim(),
    bodyId: body.id,
    defaultLensId: nextDefaultLensId,
    additionalLensIds: normalizedAdditionalLensIds,
    accessoryIds: normalizedAccessoryIds,
    notes: input.notes.trim(),
    status: current.status,
    createdAt: current.createdAt,
    updatedAt: nowIso,
  };
}
