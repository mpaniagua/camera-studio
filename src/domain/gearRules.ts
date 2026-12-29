import {
  EntityNotFoundError,
  StructuralEditLockedError,
  ValidationError,
} from './errors';
import type {
  Accessory,
  AccessoryType,
  BodyTechnology,
  CameraBody,
  CameraType,
  EntityId,
  Exposure,
  FixedLensSpec,
  FocusType,
  IsoTimestamp,
  Kit,
  Lens,
  LensMount,
  NegativeFormat,
  PhotoSession,
} from './types';

/**
 * Datos de entrada para crear o actualizar un Cuerpo / Cámara.
 * @see REQ-008, REQ-009, REQ-010
 */
export interface CameraBodyInput {
  readonly brand: string;
  readonly model: string;
  readonly nickname: string;
  readonly serialNumber: string;
  readonly cameraType: CameraType;
  readonly technology: BodyTechnology;
  readonly compatibleFormatIds: readonly EntityId[];
  readonly interchangeableLens: boolean;
  readonly mountId: EntityId | null;
  readonly fixedLens: FixedLensSpec | null;
  readonly notes: string;
}

/**
 * Datos de entrada para crear o actualizar un Lente.
 * @see REQ-010, REQ-011
 */
export interface LensInput {
  readonly brand: string;
  readonly model: string;
  readonly focalLengthMinMm: number;
  readonly focalLengthMaxMm: number;
  readonly maxAperture: number;
  readonly minAperture: number | null;
  readonly mountId: EntityId;
  readonly focusType: FocusType;
  readonly filterDiameterMm: number | null;
  readonly notes: string;
}

/**
 * Datos de entrada para crear o actualizar un Accesorio.
 * @see REQ-012, REQ-013
 */
export interface AccessoryInput {
  readonly name: string;
  readonly accessoryTypeId: EntityId;
  readonly compatibleBodyIds: readonly EntityId[];
  readonly notes: string;
}

function requireNonEmpty(value: string, fieldLabel: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(`${fieldLabel} no puede estar vacío.`);
  }
  return trimmed;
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

function isPositiveFinite(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

interface ValidatedCameraBodyFields {
  readonly brand: string;
  readonly model: string;
  readonly nickname: string;
  readonly serialNumber: string;
  readonly cameraType: CameraType;
  readonly technology: BodyTechnology;
  readonly compatibleFormatIds: readonly EntityId[];
  readonly interchangeableLens: boolean;
  readonly mountId: EntityId | null;
  readonly fixedLens: FixedLensSpec | null;
  readonly notes: string;
}

function validateCameraBodyInput(
  input: CameraBodyInput,
  formats: readonly NegativeFormat[],
  mounts: readonly LensMount[],
  allowedArchivedFormatIds: ReadonlySet<EntityId>,
  allowedArchivedMountId: EntityId | null,
): ValidatedCameraBodyFields {
  const brand = requireNonEmpty(input.brand, 'La marca del cuerpo');
  const model = requireNonEmpty(input.model, 'El modelo del cuerpo');
  const nickname = input.nickname.trim();
  const serialNumber = input.serialNumber.trim();
  const notes = input.notes.trim();

  const compatibleFormatIds = deduplicateIds(input.compatibleFormatIds);
  if (compatibleFormatIds.length === 0) {
    throw new ValidationError(
      'Debe seleccionar al menos un formato compatible para el cuerpo.',
    );
  }

  for (const formatId of compatibleFormatIds) {
    const format = formats.find((f) => f.id === formatId);
    if (!format) {
      throw new EntityNotFoundError('Formato de negativo/sensor', formatId);
    }
    if (format.status !== 'Activo' && !allowedArchivedFormatIds.has(formatId)) {
      throw new ValidationError(
        `El formato "${format.name}" está archivado y no puede asignarse a un nuevo cuerpo o como formato adicional.`,
        { formatId },
      );
    }
    if (input.technology === 'Analógica' && format.category === 'Digital') {
      throw new ValidationError(
        `Incompatibilidad entre tecnología "Analógica" y formato "${format.name}" (categoría Digital).`,
        { technology: input.technology, formatId, formatCategory: format.category },
      );
    }
    if (input.technology === 'Digital' && format.category !== 'Digital') {
      throw new ValidationError(
        `Incompatibilidad entre tecnología "Digital" y formato "${format.name}" (categoría ${format.category}).`,
        { technology: input.technology, formatId, formatCategory: format.category },
      );
    }
  }

  let mountId: EntityId | null = null;
  let fixedLens: FixedLensSpec | null = null;

  if (input.interchangeableLens) {
    if (input.mountId === null || input.mountId.trim().length === 0) {
      throw new ValidationError(
        'Un cuerpo de lentes intercambiables requiere una montura obligatoria.',
      );
    }
    const mount = mounts.find((m) => m.id === input.mountId);
    if (!mount) {
      throw new EntityNotFoundError('Montura de lente', input.mountId);
    }
    if (mount.status !== 'Activo' && mount.id !== allowedArchivedMountId) {
      throw new ValidationError(
        `La montura "${mount.name}" está archivada y no puede asignarse.`,
        { mountId: mount.id },
      );
    }
    if (input.fixedLens !== null) {
      throw new ValidationError(
        'Un cuerpo de lentes intercambiables no puede tener especificaciones de lente fijo.',
      );
    }
    mountId = mount.id;
    fixedLens = null;
  } else {
    if (input.mountId !== null) {
      throw new ValidationError(
        'Un cuerpo de lente fijo no puede tener una montura de lente intercambiable.',
      );
    }
    if (input.fixedLens === null) {
      throw new ValidationError(
        'Un cuerpo de lente fijo requiere las especificaciones del lente integrado (distancia focal y apertura máxima).',
      );
    }
    if (!isPositiveFinite(input.fixedLens.focalLengthMm)) {
      throw new ValidationError(
        'La distancia focal del lente fijo debe ser un número positivo válido.',
      );
    }
    if (!isPositiveFinite(input.fixedLens.maxAperture)) {
      throw new ValidationError(
        'La apertura máxima del lente fijo debe ser un número positivo válido.',
      );
    }
    mountId = null;
    fixedLens = {
      focalLengthMm: input.fixedLens.focalLengthMm,
      maxAperture: input.fixedLens.maxAperture,
    };
  }

  return {
    brand,
    model,
    nickname,
    serialNumber,
    cameraType: input.cameraType,
    technology: input.technology,
    compatibleFormatIds,
    interchangeableLens: input.interchangeableLens,
    mountId,
    fixedLens,
    notes,
  };
}

interface ValidatedLensFields {
  readonly brand: string;
  readonly model: string;
  readonly focalLengthMinMm: number;
  readonly focalLengthMaxMm: number;
  readonly maxAperture: number;
  readonly minAperture: number | null;
  readonly mountId: EntityId;
  readonly focusType: FocusType;
  readonly filterDiameterMm: number | null;
  readonly notes: string;
}

function validateLensInput(
  input: LensInput,
  mounts: readonly LensMount[],
  allowedArchivedMountId: EntityId | null,
): ValidatedLensFields {
  const brand = requireNonEmpty(input.brand, 'La marca del lente');
  const model = requireNonEmpty(input.model, 'El modelo del lente');
  const notes = input.notes.trim();

  if (!isPositiveFinite(input.focalLengthMinMm)) {
    throw new ValidationError(
      'La distancia focal mínima debe ser un número positivo válido.',
    );
  }
  if (!isPositiveFinite(input.focalLengthMaxMm)) {
    throw new ValidationError(
      'La distancia focal máxima debe ser un número positivo válido.',
    );
  }
  if (input.focalLengthMinMm > input.focalLengthMaxMm) {
    throw new ValidationError(
      'La distancia focal mínima no puede ser mayor que la distancia focal máxima.',
      {
        focalLengthMinMm: input.focalLengthMinMm,
        focalLengthMaxMm: input.focalLengthMaxMm,
      },
    );
  }

  if (!isPositiveFinite(input.maxAperture)) {
    throw new ValidationError(
      'La apertura máxima debe ser un número positivo válido.',
    );
  }
  if (input.minAperture !== null) {
    if (!Number.isFinite(input.minAperture) || input.minAperture < input.maxAperture) {
      throw new ValidationError(
        'La apertura mínima (número f más cerrado) debe ser un número finito mayor o igual que la apertura máxima.',
        {
          maxAperture: input.maxAperture,
          minAperture: input.minAperture,
        },
      );
    }
  }

  if (input.filterDiameterMm !== null && !isPositiveFinite(input.filterDiameterMm)) {
    throw new ValidationError(
      'El diámetro de filtro debe ser un número positivo válido.',
    );
  }

  const mount = mounts.find((m) => m.id === input.mountId);
  if (!mount) {
    throw new EntityNotFoundError('Montura de lente', input.mountId);
  }
  if (mount.status !== 'Activo' && mount.id !== allowedArchivedMountId) {
    throw new ValidationError(
      `La montura "${mount.name}" está archivada y no puede asignarse.`,
      { mountId: mount.id },
    );
  }

  return {
    brand,
    model,
    focalLengthMinMm: input.focalLengthMinMm,
    focalLengthMaxMm: input.focalLengthMaxMm,
    maxAperture: input.maxAperture,
    minAperture: input.minAperture,
    mountId: mount.id,
    focusType: input.focusType,
    filterDiameterMm: input.filterDiameterMm,
    notes,
  };
}

interface ValidatedAccessoryFields {
  readonly name: string;
  readonly accessoryTypeId: EntityId;
  readonly compatibleBodyIds: readonly EntityId[];
  readonly notes: string;
}

function validateAccessoryInput(
  input: AccessoryInput,
  accessoryTypes: readonly AccessoryType[],
  bodies: readonly CameraBody[],
  allowedArchivedTypeId: EntityId | null,
  allowedArchivedBodyIds: ReadonlySet<EntityId>,
): ValidatedAccessoryFields {
  const name = requireNonEmpty(input.name, 'El nombre del accesorio');
  const notes = input.notes.trim();

  const accessoryType = accessoryTypes.find((t) => t.id === input.accessoryTypeId);
  if (!accessoryType) {
    throw new EntityNotFoundError('Tipo de accesorio', input.accessoryTypeId);
  }
  if (accessoryType.status !== 'Activo' && accessoryType.id !== allowedArchivedTypeId) {
    throw new ValidationError(
      `El tipo de accesorio "${accessoryType.name}" está archivado y no puede asignarse.`,
      { accessoryTypeId: accessoryType.id },
    );
  }

  const compatibleBodyIds = deduplicateIds(input.compatibleBodyIds);
  for (const bodyId of compatibleBodyIds) {
    const body = bodies.find((b) => b.id === bodyId);
    if (!body) {
      throw new EntityNotFoundError('Cuerpo / Cámara', bodyId);
    }
    if (body.status !== 'Activo' && !allowedArchivedBodyIds.has(bodyId)) {
      throw new ValidationError(
        `El cuerpo "${body.brand} ${body.model}" está archivado y no puede agregarse como compatible.`,
        { bodyId },
      );
    }
  }

  return {
    name,
    accessoryTypeId: accessoryType.id,
    compatibleBodyIds,
    notes,
  };
}

/**
 * Determina si un Cuerpo está bloqueado para ediciones estructurales por estar
 * referenciado en al menos un Kit o Sesión Fotográfica.
 * @see REQ-010 (AC-010.1, AC-010.2)
 */
export function isBodyStructurallyLocked(
  bodyId: EntityId,
  kits: readonly Kit[],
  sessions: readonly PhotoSession[],
): boolean {
  return (
    kits.some((kit) => kit.bodyId === bodyId) ||
    sessions.some((session) => session.bodyId === bodyId)
  );
}

/**
 * Determina si un Lente está bloqueado para ediciones estructurales por estar
 * referenciado en al menos un Kit o Exposición.
 * @see REQ-010 (AC-010.3)
 */
export function isLensStructurallyLocked(
  lensId: EntityId,
  kits: readonly Kit[],
  exposures: readonly Exposure[],
): boolean {
  return (
    kits.some(
      (kit) =>
        kit.defaultLensId === lensId || kit.additionalLensIds.includes(lensId),
    ) || exposures.some((exposure) => exposure.lensId === lensId)
  );
}

/**
 * Crea un nuevo Cuerpo / Cámara validando coherencia de tecnología, formatos y lente.
 * @see REQ-008, REQ-009, REQ-013 (AC-008.1, AC-008.2, AC-009.1, AC-009.2, AC-013.1)
 */
export function createCameraBody(
  id: EntityId,
  input: CameraBodyInput,
  ctx: { readonly formats: readonly NegativeFormat[]; readonly mounts: readonly LensMount[] },
  nowIso: IsoTimestamp,
): CameraBody {
  const validated = validateCameraBodyInput(
    input,
    ctx.formats,
    ctx.mounts,
    new Set<EntityId>(),
    null,
  );
  return {
    id,
    ...validated,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Cuerpo / Cámara existente protegiendo sus campos estructurales
 * cuando ya está referenciado en Kits o Sesiones.
 * @see REQ-008, REQ-009, REQ-010, REQ-013 (AC-008.2, AC-009.2, AC-010.1, AC-010.2, AC-013.1)
 */
export function updateCameraBody(
  current: CameraBody,
  input: CameraBodyInput,
  ctx: {
    readonly formats: readonly NegativeFormat[];
    readonly mounts: readonly LensMount[];
    readonly kits: readonly Kit[];
    readonly sessions: readonly PhotoSession[];
  },
  nowIso: IsoTimestamp,
): CameraBody {
  const locked = isBodyStructurallyLocked(current.id, ctx.kits, ctx.sessions);
  const technologyChanged = input.technology !== current.technology;
  const interchangeableLensChanged =
    input.interchangeableLens !== current.interchangeableLens;
  const mountIdChanged = input.mountId !== current.mountId;

  if (locked && (technologyChanged || interchangeableLensChanged || mountIdChanged)) {
    throw new StructuralEditLockedError(
      'No se puede modificar la tecnología, el indicador de lentes intercambiables ni la montura de un cuerpo que ya está en uso en Kits o Sesiones.',
      {
        bodyId: current.id,
        technologyChanged,
        interchangeableLensChanged,
        mountIdChanged,
      },
    );
  }

  const validated = validateCameraBodyInput(
    input,
    ctx.formats,
    ctx.mounts,
    new Set<EntityId>(current.compatibleFormatIds),
    current.mountId,
  );
  return {
    id: current.id,
    ...validated,
    status: current.status,
    createdAt: current.createdAt,
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Lente validando distancias focales, aperturas, diámetro de filtro y montura activa.
 * @see REQ-011, REQ-013 (AC-011.1, AC-011.2, AC-013.1)
 */
export function createLens(
  id: EntityId,
  input: LensInput,
  ctx: { readonly mounts: readonly LensMount[] },
  nowIso: IsoTimestamp,
): Lens {
  const validated = validateLensInput(input, ctx.mounts, null);
  return {
    id,
    ...validated,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Lente existente protegiendo su montura cuando está referenciado en Kits o Exposiciones.
 * @see REQ-010, REQ-011, REQ-013 (AC-010.3, AC-011.1, AC-011.2, AC-013.1)
 */
export function updateLens(
  current: Lens,
  input: LensInput,
  ctx: {
    readonly mounts: readonly LensMount[];
    readonly kits: readonly Kit[];
    readonly exposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): Lens {
  if (
    isLensStructurallyLocked(current.id, ctx.kits, ctx.exposures) &&
    input.mountId !== current.mountId
  ) {
    throw new StructuralEditLockedError(
      'No se puede modificar la montura de un lente que ya está en uso en Kits o Exposiciones.',
      {
        lensId: current.id,
        currentMountId: current.mountId,
        requestedMountId: input.mountId,
      },
    );
  }

  const validated = validateLensInput(input, ctx.mounts, current.mountId);
  return {
    id: current.id,
    ...validated,
    status: current.status,
    createdAt: current.createdAt,
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Accesorio con compatibilidad explícita de cuerpos (lista vacía = ninguno).
 * @see REQ-012, REQ-013 (AC-012.1, AC-013.1)
 */
export function createAccessory(
  id: EntityId,
  input: AccessoryInput,
  ctx: { readonly accessoryTypes: readonly AccessoryType[]; readonly bodies: readonly CameraBody[] },
  nowIso: IsoTimestamp,
): Accessory {
  const validated = validateAccessoryInput(
    input,
    ctx.accessoryTypes,
    ctx.bodies,
    null,
    new Set<EntityId>(),
  );
  return {
    id,
    ...validated,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Accesorio existente permitiendo conservar referencias históricas archivadas.
 * @see REQ-012, REQ-013 (AC-012.1, AC-013.1)
 */
export function updateAccessory(
  current: Accessory,
  input: AccessoryInput,
  ctx: { readonly accessoryTypes: readonly AccessoryType[]; readonly bodies: readonly CameraBody[] },
  nowIso: IsoTimestamp,
): Accessory {
  const validated = validateAccessoryInput(
    input,
    ctx.accessoryTypes,
    ctx.bodies,
    current.accessoryTypeId,
    new Set<EntityId>(current.compatibleBodyIds),
  );
  return {
    id: current.id,
    ...validated,
    status: current.status,
    createdAt: current.createdAt,
    updatedAt: nowIso,
  };
}
