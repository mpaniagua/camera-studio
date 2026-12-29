import type {
  CodeSequence,
  EntityId,
  FilmModality,
  FilmRoll,
  FilmRollStatus,
  FilmStock,
  IsoTimestamp,
  NegativeFormat,
} from './types';
import {
  EntityNotFoundError,
  InvalidStateTransitionError,
  ValidationError,
} from './errors';
import { allocateNextRollCode } from './rollCode';

const ALLOWED_FILM_ROLL_TRANSITIONS: Readonly<
  Record<FilmRollStatus, readonly FilmRollStatus[]>
> = {
  'En Stock': ['Cargado', 'Archivado'],
  Cargado: ['Expuesto (Por revelar)'],
  'Expuesto (Por revelar)': ['Revelado'],
  Revelado: ['Archivado'],
  Archivado: [],
};

/**
 * Datos de entrada para dar de alta un nuevo rollo o placa/chasis en stock.
 * @see REQ-019 (AC-019.1, AC-019.2)
 */
export interface FilmRollInput {
  readonly filmStockId: EntityId;
  readonly formatId: EntityId;
  readonly expectedExposures: number;
  readonly plannedEffectiveIso: number;
  readonly holderLabel: string;
  readonly notes: string;
}

/**
 * Indica si una transición de estado de rollo o placa está permitida por el
 * grafo acíclico estricto de ciclo de vida (INV-02).
 * @see REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2)
 */
export function isValidFilmRollTransition(
  from: FilmRollStatus,
  to: FilmRollStatus,
): boolean {
  return ALLOWED_FILM_ROLL_TRANSITIONS[from].includes(to);
}

/**
 * Valida que la transición de estado solicitada sea permitida y lanza
 * `InvalidStateTransitionError` con un mensaje descriptivo en español si no lo es (INV-02).
 * @see REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2)
 */
export function assertValidFilmRollTransition(
  from: FilmRollStatus,
  to: FilmRollStatus,
): void {
  if (!isValidFilmRollTransition(from, to)) {
    const allowed = ALLOWED_FILM_ROLL_TRANSITIONS[from];
    const reason =
      allowed.length === 0
        ? `El estado "${from}" es terminal y no admite transiciones posteriores.`
        : `Desde "${from}" solo se permite transicionar a: ${allowed.join(', ')}.`;
    throw new InvalidStateTransitionError(from, to, reason);
  }
}

/**
 * Verifica si un rollo o placa es compatible con el formato de cuadro de un cuerpo.
 * - Los formatos digitales nunca son compatibles con película (INV-06).
 * - En Gran Formato / Placa/Chasis se exige coincidencia exacta de categoría y formato (`formatId`).
 * - En Rollo (`35mm` o `Formato Medio 120`) se exige coincidencia de categoría.
 * @see REQ-022 (AC-022.1), REQ-024 (AC-024.1)
 */
export function isRollCompatibleWithFrameFormat(
  roll: FilmRoll,
  frameFormat: NegativeFormat,
): boolean {
  if (frameFormat.category === 'Digital') {
    return false;
  }

  if (roll.formatCategory === 'Gran Formato' || roll.modality === 'Placa/Chasis') {
    return (
      frameFormat.category === 'Gran Formato' && frameFormat.id === roll.formatId
    );
  }

  return frameFormat.category === roll.formatCategory;
}

/**
 * Crea un nuevo rollo o placa/chasis en estado `'En Stock'`, validando referencias
 * activas, compatibilidad de formato y asignando su código determinista e inmutable (INV-01, INV-03).
 * @see REQ-019 (AC-019.1, AC-019.2), REQ-020 (AC-020.1, AC-020.2), REQ-024 (AC-024.1)
 */
export function createFilmRoll(
  id: EntityId,
  input: FilmRollInput,
  ctx: {
    readonly filmStocks: readonly FilmStock[];
    readonly formats: readonly NegativeFormat[];
    readonly sequences: readonly CodeSequence[];
    readonly year: number;
  },
  nowIso: IsoTimestamp,
): { readonly roll: FilmRoll; readonly updatedSequence: CodeSequence } {
  const filmStock = ctx.filmStocks.find((stock) => stock.id === input.filmStockId);
  if (filmStock === undefined) {
    throw new EntityNotFoundError('Tipo de película', input.filmStockId);
  }
  if (filmStock.status !== 'Activo') {
    throw new ValidationError(
      `El tipo de película "${filmStock.name}" está archivado y no puede utilizarse para nuevas altas.`,
      { filmStockId: filmStock.id, status: filmStock.status },
    );
  }

  const format = ctx.formats.find((item) => item.id === input.formatId);
  if (format === undefined) {
    throw new EntityNotFoundError('Formato de negativo', input.formatId);
  }
  if (format.status !== 'Activo') {
    throw new ValidationError(
      `El formato "${format.name}" está archivado y no puede utilizarse para nuevas altas.`,
      { formatId: format.id, status: format.status },
    );
  }
  if (format.category === 'Digital') {
    throw new ValidationError(
      `El formato "${format.name}" es digital y no puede asociarse a un rollo o placa de película.`,
      { formatId: format.id, category: format.category },
    );
  }
  if (format.codePrefix === null) {
    throw new ValidationError(
      `El formato "${format.name}" no tiene un prefijo de código configurado.`,
      { formatId: format.id },
    );
  }

  if (!filmStock.availableCategories.includes(format.category)) {
    throw new ValidationError(
      `El tipo de película "${filmStock.name}" no está disponible en la categoría "${format.category}".`,
      {
        filmStockId: filmStock.id,
        formatId: format.id,
        category: format.category,
        availableCategories: filmStock.availableCategories,
      },
    );
  }

  const modality: FilmModality =
    format.category === 'Gran Formato' ? 'Placa/Chasis' : 'Rollo';

  let expectedExposures: number;
  if (modality === 'Placa/Chasis') {
    expectedExposures = 1;
  } else {
    if (!Number.isInteger(input.expectedExposures) || input.expectedExposures < 1) {
      throw new ValidationError(
        `Las exposiciones esperadas (${input.expectedExposures}) deben ser un número entero positivo mayor o igual a 1.`,
        { expectedExposures: input.expectedExposures },
      );
    }
    expectedExposures = input.expectedExposures;
  }

  if (
    !Number.isInteger(input.plannedEffectiveIso) ||
    input.plannedEffectiveIso < 1
  ) {
    throw new ValidationError(
      `El ISO efectivo planeado (${input.plannedEffectiveIso}) debe ser un número entero positivo mayor o igual a 1.`,
      { plannedEffectiveIso: input.plannedEffectiveIso },
    );
  }

  const { code, updatedSequence } = allocateNextRollCode(
    format.codePrefix,
    ctx.year,
    ctx.sequences,
  );

  const roll: FilmRoll = {
    id,
    code,
    filmStockId: filmStock.id,
    formatId: format.id,
    formatCategory: format.category,
    modality,
    expectedExposures,
    plannedEffectiveIso: input.plannedEffectiveIso,
    holderLabel: input.holderLabel.trim(),
    status: 'En Stock',
    sessionId: null,
    devSessionId: null,
    archiveReason: '',
    notes: input.notes.trim(),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { roll, updatedSequence };
}

/**
 * Archiva manualmente un rollo o placa de forma irreversible preservando su código
 * y vínculos históricos. Solo permitido desde `'En Stock'` o `'Revelado'` (INV-01, INV-02, INV-07).
 * @see REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2), REQ-024 (AC-024.1)
 */
export function archiveFilmRoll(
  roll: FilmRoll,
  reason: string,
  nowIso: IsoTimestamp,
): FilmRoll {
  assertValidFilmRollTransition(roll.status, 'Archivado');

  return {
    ...roll,
    status: 'Archivado',
    archiveReason: reason.trim(),
    updatedAt: nowIso,
  };
}
