import type {
  AccessoryType,
  AgitationConfig,
  AnalogFormatCategory,
  DevFormula,
  DevProcess,
  EntityId,
  FilmManufacturer,
  FilmStock,
  FormatCategory,
  FormulaStep,
  IsoTimestamp,
  LensMount,
  NegativeFormat,
  RecordStatus,
  Supplier,
  SupplierCategory,
} from './types';
import {
  DuplicateNameError,
  EntityNotFoundError,
  PhysicalDeleteForbiddenError,
  ValidationError,
} from './errors';
import { normalizeCodePrefix } from './rollCode';

const ANALOG_CATEGORIES: readonly AnalogFormatCategory[] = [
  '35mm',
  'Formato Medio 120',
  'Gran Formato',
];

const FORMAT_CATEGORIES: readonly FormatCategory[] = [
  ...ANALOG_CATEGORIES,
  'Digital',
];

const SUPPLIER_CATEGORIES: readonly SupplierCategory[] = [
  'Equipo',
  'Película',
  'Química',
  'Laboratorio',
  'Servicio / Reparación',
  'Otro',
];

export interface NegativeFormatInput {
  readonly name: string;
  readonly category: FormatCategory;
  readonly codePrefix: string | null;
  readonly dimensions: string;
  readonly standardCapacity: number | null;
}

export interface SimpleCatalogInput {
  readonly name: string;
  readonly notesOrDescription: string;
}

export interface FilmStockInput {
  readonly name: string;
  readonly manufacturerId: EntityId;
  readonly nominalIso: number;
  readonly recommendedProcessId: EntityId;
  readonly availableCategories: readonly AnalogFormatCategory[];
  readonly notes: string;
}

export interface FormulaStepInput {
  readonly id?: EntityId;
  readonly name: string;
  readonly durationSeconds: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

export interface DevFormulaInput {
  readonly name: string;
  readonly processId: EntityId;
  readonly preparationNotes: string;
  readonly baseDilution: string;
  readonly targetTempC: number;
  readonly steps: readonly FormulaStepInput[];
}

export interface SupplierInput {
  readonly name: string;
  readonly categories: readonly SupplierCategory[];
  readonly contactInfo: string;
  readonly address: string;
  readonly website: string;
  readonly notes: string;
}

interface NamedRecord {
  readonly id: EntityId;
  readonly name: string;
  readonly status: RecordStatus;
}

function normalizeRequiredName(rawName: string, catalogName: string): string {
  const trimmed = rawName.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(
      `El nombre en el catálogo "${catalogName}" no puede estar vacío.`,
      { catalogName },
    );
  }
  return trimmed;
}

function assertUniqueActiveName(
  name: string,
  existing: readonly NamedRecord[],
  catalogName: string,
  excludeId?: EntityId,
): void {
  const lowered = name.toLowerCase();
  const duplicate = existing.find(
    (record) =>
      record.status === 'Activo' &&
      record.id !== excludeId &&
      record.name.trim().toLowerCase() === lowered,
  );
  if (duplicate !== undefined) {
    throw new DuplicateNameError(catalogName, name);
  }
}

function assertValidReference(
  id: EntityId,
  records: readonly NamedRecord[],
  entityLabel: string,
  allowedArchivedId?: EntityId,
): void {
  const found = records.find((record) => record.id === id);
  if (found === undefined) {
    throw new EntityNotFoundError(entityLabel, id);
  }
  if (found.status !== 'Activo' && id !== allowedArchivedId) {
    throw new ValidationError(
      `La referencia "${found.name}" en "${entityLabel}" está archivada y no puede asignarse a un nuevo registro.`,
      { entityLabel, id, status: found.status },
    );
  }
}

function validateNegativeFormatFields(input: NegativeFormatInput): {
  readonly name: string;
  readonly category: FormatCategory;
  readonly codePrefix: string | null;
  readonly dimensions: string;
  readonly standardCapacity: number | null;
} {
  const name = normalizeRequiredName(input.name, 'Formatos de Negativo / Sensor');

  if (!FORMAT_CATEGORIES.includes(input.category)) {
    throw new ValidationError(
      `La categoría de formato "${String(input.category)}" no es válida.`,
      { category: input.category },
    );
  }

  const dimensions = input.dimensions.trim();

  if (input.category === 'Digital') {
    if (input.codePrefix !== null) {
      throw new ValidationError(
        'Los formatos digitales no deben tener prefijo de código.',
        { category: input.category, codePrefix: input.codePrefix },
      );
    }
    if (input.standardCapacity !== null) {
      throw new ValidationError(
        'Los formatos digitales no deben tener capacidad estándar de exposiciones.',
        { category: input.category, standardCapacity: input.standardCapacity },
      );
    }
    return {
      name,
      category: 'Digital',
      codePrefix: null,
      dimensions,
      standardCapacity: null,
    };
  }

  if (input.codePrefix === null) {
    throw new ValidationError(
      `El prefijo de código es obligatorio para el formato analógico "${name}".`,
      { category: input.category },
    );
  }
  const codePrefix = normalizeCodePrefix(input.codePrefix);

  if (input.category === 'Gran Formato') {
    if (input.standardCapacity !== 1) {
      throw new ValidationError(
        'La capacidad estándar para formatos de Gran Formato debe ser estrictamente 1.',
        { category: input.category, standardCapacity: input.standardCapacity },
      );
    }
  } else if (
    input.standardCapacity !== null &&
    (!Number.isInteger(input.standardCapacity) || input.standardCapacity < 1)
  ) {
    throw new ValidationError(
      'La capacidad estándar de exposiciones debe ser un entero positivo o nula.',
      { category: input.category, standardCapacity: input.standardCapacity },
    );
  }

  return {
    name,
    category: input.category,
    codePrefix,
    dimensions,
    standardCapacity: input.standardCapacity,
  };
}

function validateFilmStockFields(
  input: FilmStockInput,
  ctx: {
    readonly existingStocks: readonly FilmStock[];
    readonly manufacturers: readonly FilmManufacturer[];
    readonly processes: readonly DevProcess[];
  },
  current?: FilmStock,
): {
  readonly name: string;
  readonly manufacturerId: EntityId;
  readonly nominalIso: number;
  readonly recommendedProcessId: EntityId;
  readonly availableCategories: readonly AnalogFormatCategory[];
  readonly notes: string;
} {
  const name = normalizeRequiredName(input.name, 'Tipos de Película');
  assertUniqueActiveName(name, ctx.existingStocks, 'Tipos de Película', current?.id);

  if (!Number.isInteger(input.nominalIso) || input.nominalIso <= 0) {
    throw new ValidationError(
      `El ISO nominal "${input.nominalIso}" no es válido. Debe ser un entero positivo mayor a 0.`,
      { nominalIso: input.nominalIso },
    );
  }

  assertValidReference(
    input.manufacturerId,
    ctx.manufacturers,
    'Fabricantes de Película',
    current?.manufacturerId,
  );
  assertValidReference(
    input.recommendedProcessId,
    ctx.processes,
    'Procesos de Revelado',
    current?.recommendedProcessId,
  );

  if (input.availableCategories.length === 0) {
    throw new ValidationError(
      'Debe seleccionar al menos una categoría analógica disponible (35mm, Formato Medio 120 o Gran Formato).',
      { availableCategories: input.availableCategories },
    );
  }

  const dedupedCategories: AnalogFormatCategory[] = [];
  for (const category of input.availableCategories) {
    if (!ANALOG_CATEGORIES.includes(category)) {
      throw new ValidationError(
        `La categoría "${String(category)}" no está permitida en Tipos de Película. Solo se admiten formatos analógicos (35mm, Formato Medio 120, Gran Formato).`,
        { category },
      );
    }
    if (!dedupedCategories.includes(category)) {
      dedupedCategories.push(category);
    }
  }

  return {
    name,
    manufacturerId: input.manufacturerId,
    nominalIso: input.nominalIso,
    recommendedProcessId: input.recommendedProcessId,
    availableCategories: dedupedCategories,
    notes: input.notes.trim(),
  };
}

function validateAgitationConfig(
  config: AgitationConfig | null,
  stepName: string,
): AgitationConfig | null {
  if (config === null) {
    return null;
  }

  const { initialSeconds, intervalSeconds, durationSeconds } = config;
  if (
    !Number.isFinite(initialSeconds) ||
    !Number.isFinite(intervalSeconds) ||
    !Number.isFinite(durationSeconds)
  ) {
    throw new ValidationError(
      `La configuración de agitación del paso "${stepName}" contiene valores numéricos inválidos.`,
      { stepName, config },
    );
  }
  if (initialSeconds < 0 || intervalSeconds < 0 || durationSeconds < 0) {
    throw new ValidationError(
      `Los tiempos de agitación del paso "${stepName}" no pueden ser negativos.`,
      { stepName, config },
    );
  }
  if (intervalSeconds === 0 && durationSeconds !== 0) {
    throw new ValidationError(
      `En el paso "${stepName}", la duración de agitación recurrente debe ser 0 cuando el intervalo es 0.`,
      { stepName, config },
    );
  }
  if (intervalSeconds > 0 && durationSeconds > intervalSeconds) {
    throw new ValidationError(
      `En el paso "${stepName}", la duración de agitación (${durationSeconds}s) no puede superar al intervalo (${intervalSeconds}s).`,
      { stepName, config },
    );
  }

  return { initialSeconds, intervalSeconds, durationSeconds };
}

function validateAndBuildFormulaSteps(
  steps: readonly FormulaStepInput[],
  stepIds: readonly EntityId[],
): readonly FormulaStep[] {
  if (steps.length === 0) {
    throw new ValidationError(
      'La fórmula de revelado debe incluir al menos 1 paso.',
    );
  }

  let nextGeneratedIdIndex = 0;
  return steps.map((step, index) => {
    const stepName = step.name.trim();
    if (stepName.length === 0) {
      throw new ValidationError(
        `El nombre del paso #${index + 1} no puede estar vacío.`,
        { stepIndex: index },
      );
    }
    if (!Number.isInteger(step.durationSeconds) || step.durationSeconds <= 0) {
      throw new ValidationError(
        `La duración del paso "${stepName}" debe ser un entero positivo mayor a 0 segundos.`,
        { stepName, durationSeconds: step.durationSeconds },
      );
    }

    const explicitId = step.id?.trim();
    let stepId: EntityId;
    if (explicitId !== undefined && explicitId.length > 0) {
      stepId = explicitId;
    } else {
      const candidateId = stepIds[nextGeneratedIdIndex];
      if (candidateId === undefined || candidateId.trim().length === 0) {
        throw new ValidationError(
          `No se proporcionaron suficientes identificadores para los pasos de la fórmula (faltó ID para el paso "${stepName}").`,
          { stepIndex: index, providedCount: stepIds.length },
        );
      }
      stepId = candidateId;
      nextGeneratedIdIndex += 1;
    }

    return {
      id: stepId,
      order: index + 1,
      name: stepName,
      durationSeconds: step.durationSeconds,
      agitationNotes: step.agitationNotes.trim(),
      agitationConfig: validateAgitationConfig(step.agitationConfig, stepName),
    };
  });
}

function validateDevFormulaFields(
  input: DevFormulaInput,
  stepIds: readonly EntityId[],
  ctx: {
    readonly existingFormulas: readonly DevFormula[];
    readonly processes: readonly DevProcess[];
  },
  current?: DevFormula,
): {
  readonly name: string;
  readonly processId: EntityId;
  readonly preparationNotes: string;
  readonly baseDilution: string;
  readonly targetTempC: number;
  readonly steps: readonly FormulaStep[];
} {
  const name = normalizeRequiredName(input.name, 'Fórmulas de Revelado');
  assertUniqueActiveName(name, ctx.existingFormulas, 'Fórmulas de Revelado', current?.id);

  assertValidReference(
    input.processId,
    ctx.processes,
    'Procesos de Revelado',
    current?.processId,
  );

  if (!Number.isFinite(input.targetTempC)) {
    throw new ValidationError(
      `La temperatura objetivo "${input.targetTempC}" no es válida.`,
      { targetTempC: input.targetTempC },
    );
  }

  const steps = validateAndBuildFormulaSteps(input.steps, stepIds);

  return {
    name,
    processId: input.processId,
    preparationNotes: input.preparationNotes.trim(),
    baseDilution: input.baseDilution.trim(),
    targetTempC: input.targetTempC,
    steps,
  };
}

function validateSupplierFields(
  input: SupplierInput,
  existing: readonly Supplier[],
  current?: Supplier,
): {
  readonly name: string;
  readonly categories: readonly SupplierCategory[];
  readonly contactInfo: string;
  readonly address: string;
  readonly website: string;
  readonly notes: string;
} {
  const name = normalizeRequiredName(input.name, 'Proveedores');
  assertUniqueActiveName(name, existing, 'Proveedores', current?.id);

  const dedupedCategories: SupplierCategory[] = [];
  for (const category of input.categories) {
    if (!SUPPLIER_CATEGORIES.includes(category)) {
      throw new ValidationError(
        `La categoría de proveedor "${String(category)}" no es válida.`,
        { category },
      );
    }
    if (!dedupedCategories.includes(category)) {
      dedupedCategories.push(category);
    }
  }

  return {
    name,
    categories: dedupedCategories,
    contactInfo: input.contactInfo.trim(),
    address: input.address.trim(),
    website: input.website.trim(),
    notes: input.notes.trim(),
  };
}

/**
 * Crea un nuevo Formato de Negativo / Sensor validando nombre único activo,
 * prefijo de código alfanumérico (solo analógicos) y capacidad estándar.
 * @see REQ-002 (AC-002.1, AC-002.2)
 */
export function createNegativeFormat(
  id: EntityId,
  input: NegativeFormatInput,
  existing: readonly NegativeFormat[],
  nowIso: IsoTimestamp,
): NegativeFormat {
  const fields = validateNegativeFormatFields(input);
  assertUniqueActiveName(fields.name, existing, 'Formatos de Negativo / Sensor');
  return {
    id,
    ...fields,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Formato de Negativo / Sensor existente. Modificar el prefijo
 * solo afecta a futuros rollos o placas sin alterar códigos ya emitidos.
 * @see REQ-002 (AC-002.1, AC-002.2)
 */
export function updateNegativeFormat(
  current: NegativeFormat,
  input: NegativeFormatInput,
  existing: readonly NegativeFormat[],
  nowIso: IsoTimestamp,
): NegativeFormat {
  const fields = validateNegativeFormatFields(input);
  assertUniqueActiveName(fields.name, existing, 'Formatos de Negativo / Sensor', current.id);
  return {
    ...current,
    ...fields,
    updatedAt: nowIso,
  };
}

/**
 * Crea una nueva Montura de Lente con nombre único entre registros activos.
 * @see REQ-003 (AC-003.1)
 */
export function createLensMount(
  id: EntityId,
  input: SimpleCatalogInput,
  existing: readonly LensMount[],
  nowIso: IsoTimestamp,
): LensMount {
  const name = normalizeRequiredName(input.name, 'Monturas de Lente');
  assertUniqueActiveName(name, existing, 'Monturas de Lente');
  return {
    id,
    name,
    notes: input.notesOrDescription.trim(),
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza una Montura de Lente existente preservando unicidad de nombre activo.
 * @see REQ-003 (AC-003.1)
 */
export function updateLensMount(
  current: LensMount,
  input: SimpleCatalogInput,
  existing: readonly LensMount[],
  nowIso: IsoTimestamp,
): LensMount {
  const name = normalizeRequiredName(input.name, 'Monturas de Lente');
  assertUniqueActiveName(name, existing, 'Monturas de Lente', current.id);
  return {
    ...current,
    name,
    notes: input.notesOrDescription.trim(),
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Tipo de Accesorio con nombre único entre registros activos.
 * @see REQ-003 (AC-003.1)
 */
export function createAccessoryType(
  id: EntityId,
  input: SimpleCatalogInput,
  existing: readonly AccessoryType[],
  nowIso: IsoTimestamp,
): AccessoryType {
  const name = normalizeRequiredName(input.name, 'Tipos de Accesorios');
  assertUniqueActiveName(name, existing, 'Tipos de Accesorios');
  return {
    id,
    name,
    description: input.notesOrDescription.trim(),
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Tipo de Accesorio existente preservando unicidad de nombre activo.
 * @see REQ-003 (AC-003.1)
 */
export function updateAccessoryType(
  current: AccessoryType,
  input: SimpleCatalogInput,
  existing: readonly AccessoryType[],
  nowIso: IsoTimestamp,
): AccessoryType {
  const name = normalizeRequiredName(input.name, 'Tipos de Accesorios');
  assertUniqueActiveName(name, existing, 'Tipos de Accesorios', current.id);
  return {
    ...current,
    name,
    description: input.notesOrDescription.trim(),
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Fabricante de Película con nombre único entre registros activos.
 * @see REQ-003 (AC-003.1)
 */
export function createFilmManufacturer(
  id: EntityId,
  input: SimpleCatalogInput,
  existing: readonly FilmManufacturer[],
  nowIso: IsoTimestamp,
): FilmManufacturer {
  const name = normalizeRequiredName(input.name, 'Fabricantes de Película');
  assertUniqueActiveName(name, existing, 'Fabricantes de Película');
  return {
    id,
    name,
    countryOrNotes: input.notesOrDescription.trim(),
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Fabricante de Película existente preservando unicidad de nombre activo.
 * @see REQ-003 (AC-003.1)
 */
export function updateFilmManufacturer(
  current: FilmManufacturer,
  input: SimpleCatalogInput,
  existing: readonly FilmManufacturer[],
  nowIso: IsoTimestamp,
): FilmManufacturer {
  const name = normalizeRequiredName(input.name, 'Fabricantes de Película');
  assertUniqueActiveName(name, existing, 'Fabricantes de Película', current.id);
  return {
    ...current,
    name,
    countryOrNotes: input.notesOrDescription.trim(),
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Tipo de Película validando ISO positivo, referencias activas y
 * categorías estrictamente analógicas.
 * @see REQ-004 (AC-004.1, AC-004.2), REQ-007 (AC-007.1)
 */
export function createFilmStock(
  id: EntityId,
  input: FilmStockInput,
  ctx: {
    readonly existingStocks: readonly FilmStock[];
    readonly manufacturers: readonly FilmManufacturer[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): FilmStock {
  const fields = validateFilmStockFields(input, ctx);
  return {
    id,
    ...fields,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Tipo de Película existente. Permite conservar referencias ya
 * asignadas aunque hayan sido archivadas posteriormente.
 * @see REQ-004 (AC-004.1, AC-004.2), REQ-006 (AC-006.1), REQ-007 (AC-007.1)
 */
export function updateFilmStock(
  current: FilmStock,
  input: FilmStockInput,
  ctx: {
    readonly existingStocks: readonly FilmStock[];
    readonly manufacturers: readonly FilmManufacturer[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): FilmStock {
  const fields = validateFilmStockFields(input, ctx, current);
  return {
    ...current,
    ...fields,
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Proceso de Revelado con nombre único entre registros activos.
 * @see REQ-005 (AC-005.1), REQ-003 (AC-003.1)
 */
export function createDevProcess(
  id: EntityId,
  input: SimpleCatalogInput,
  existing: readonly DevProcess[],
  nowIso: IsoTimestamp,
): DevProcess {
  const name = normalizeRequiredName(input.name, 'Procesos de Revelado');
  assertUniqueActiveName(name, existing, 'Procesos de Revelado');
  return {
    id,
    name,
    description: input.notesOrDescription.trim(),
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Proceso de Revelado existente preservando unicidad de nombre activo.
 * @see REQ-005 (AC-005.1), REQ-003 (AC-003.1)
 */
export function updateDevProcess(
  current: DevProcess,
  input: SimpleCatalogInput,
  existing: readonly DevProcess[],
  nowIso: IsoTimestamp,
): DevProcess {
  const name = normalizeRequiredName(input.name, 'Procesos de Revelado');
  assertUniqueActiveName(name, existing, 'Procesos de Revelado', current.id);
  return {
    ...current,
    name,
    description: input.notesOrDescription.trim(),
    updatedAt: nowIso,
  };
}

/**
 * Crea una nueva Fórmula de Revelado validando proceso activo, temperatura
 * finita y al menos un paso con duración positiva y agitación válida.
 * @see REQ-005 (AC-005.1, AC-005.2)
 */
export function createDevFormula(
  id: EntityId,
  input: DevFormulaInput,
  stepIds: readonly EntityId[],
  ctx: {
    readonly existingFormulas: readonly DevFormula[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): DevFormula {
  const fields = validateDevFormulaFields(input, stepIds, ctx);
  return {
    id,
    ...fields,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza una Fórmula de Revelado existente preservando unicidad de nombre
 * y permitiendo conservar el proceso ya asignado aunque esté archivado.
 * @see REQ-005 (AC-005.1, AC-005.2), REQ-006 (AC-006.1)
 */
export function updateDevFormula(
  current: DevFormula,
  input: DevFormulaInput,
  stepIds: readonly EntityId[],
  ctx: {
    readonly existingFormulas: readonly DevFormula[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): DevFormula {
  const fields = validateDevFormulaFields(input, stepIds, ctx, current);
  return {
    ...current,
    ...fields,
    updatedAt: nowIso,
  };
}

/**
 * Crea un nuevo Proveedor validando nombre único activo, categorías permitidas
 * sin duplicados y normalizando campos textuales opcionales.
 * @see REQ-045 (AC-045.1, AC-045.2, AC-045.3)
 */
export function createSupplier(
  id: EntityId,
  input: SupplierInput,
  existing: readonly Supplier[],
  nowIso: IsoTimestamp,
): Supplier {
  const fields = validateSupplierFields(input, existing);
  return {
    id,
    ...fields,
    status: 'Activo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Actualiza un Proveedor existente preservando id, fecha de creación y estado,
 * y validando unicidad de nombre activo contra otros proveedores.
 * @see REQ-045 (AC-045.1, AC-045.2, AC-045.3)
 */
export function updateSupplier(
  current: Supplier,
  input: SupplierInput,
  existing: readonly Supplier[],
  nowIso: IsoTimestamp,
): Supplier {
  const fields = validateSupplierFields(input, existing, current);
  return {
    ...current,
    ...fields,
    updatedAt: nowIso,
  };
}

/**
 * Cambia el estado de un registro maestro entre 'Activo' y 'Archivado' de forma
 * inmutable actualizando su marca temporal.
 * @see REQ-006 (AC-006.1, AC-006.2)
 */
export function setMasterRecordStatus<
  T extends { readonly status: RecordStatus; readonly updatedAt: IsoTimestamp },
>(record: T, status: RecordStatus, nowIso: IsoTimestamp): T {
  return {
    ...record,
    status,
    updatedAt: nowIso,
  };
}

/**
 * Prohíbe explícitamente la eliminación física de cualquier entidad de catálogo (INV-07).
 * @see REQ-007 (AC-007.1)
 */
export function forbidPhysicalDelete(entityName: string): never {
  throw new PhysicalDeleteForbiddenError(entityName);
}
