import type { CodeSequence } from './types';
import { ValidationError } from './errors';

const ALPHANUMERIC_PREFIX_REGEX = /^[A-Z0-9]+$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const MIN_SEQUENCE_PADDING = 3;

function assertValidYear(year: number): void {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new ValidationError(
      `El año "${year}" no es válido. Debe ser un número entero de 4 dígitos entre ${MIN_YEAR} y ${MAX_YEAR}.`,
      { year },
    );
  }
}

/**
 * Normaliza un prefijo de código de rollo o placa recortando espacios,
 * convirtiendo a mayúsculas y validando que sea estrictamente alfanumérico.
 * @see REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2)
 */
export function normalizeCodePrefix(rawPrefix: string): string {
  const normalized = rawPrefix.trim().toUpperCase();
  if (normalized.length === 0) {
    throw new ValidationError('El prefijo de código no puede estar vacío.', {
      rawPrefix,
    });
  }
  if (!ALPHANUMERIC_PREFIX_REGEX.test(normalized)) {
    throw new ValidationError(
      `El prefijo de código "${rawPrefix}" no es válido. Solo se permiten letras A-Z y dígitos 0-9 sin espacios ni símbolos.`,
      { rawPrefix, normalized },
    );
  }
  return normalized;
}

/**
 * Construye la clave determinista de secuencia "${PREFIJO}:${AÑO}".
 * @see REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2)
 */
export function buildSequenceKey(prefix: string, year: number): string {
  const normalizedPrefix = normalizeCodePrefix(prefix);
  assertValidYear(year);
  return `${normalizedPrefix}:${year}`;
}

/**
 * Formatea un código de rollo o placa "{PREFIJO}-{AÑO}-{NNN}" rellenando el
 * número secuencial con ceros a la izquierda hasta al menos 3 dígitos sin truncar.
 * @see REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2)
 */
export function formatRollCode(
  prefix: string,
  year: number,
  sequenceNumber: number,
): string {
  const normalizedPrefix = normalizeCodePrefix(prefix);
  assertValidYear(year);
  if (!Number.isInteger(sequenceNumber) || sequenceNumber < 1) {
    throw new ValidationError(
      `El número secuencial "${sequenceNumber}" no es válido. Debe ser un entero mayor o igual a 1.`,
      { sequenceNumber },
    );
  }
  const padded = String(sequenceNumber).padStart(MIN_SEQUENCE_PADDING, '0');
  return `${normalizedPrefix}-${year}-${padded}`;
}

/**
 * Asigna de forma pura e inmutable el siguiente código determinista para el par
 * (prefijo, año) a partir de las secuencias existentes.
 * @see REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2)
 */
export function allocateNextRollCode(
  prefix: string,
  year: number,
  existingSequences: readonly CodeSequence[],
): { readonly code: string; readonly updatedSequence: CodeSequence } {
  const normalizedPrefix = normalizeCodePrefix(prefix);
  const key = buildSequenceKey(normalizedPrefix, year);
  const found = existingSequences.find((seq) => seq.key === key);

  if (found !== undefined && (!Number.isInteger(found.lastNumber) || found.lastNumber < 0)) {
    throw new ValidationError(
      `La secuencia existente "${key}" tiene un último número inválido: "${found.lastNumber}". Debe ser un entero no negativo.`,
      { key, lastNumber: found.lastNumber },
    );
  }

  const nextNumber = (found?.lastNumber ?? 0) + 1;
  const code = formatRollCode(normalizedPrefix, year, nextNumber);
  const updatedSequence: CodeSequence = {
    key,
    prefix: normalizedPrefix,
    year,
    lastNumber: nextNumber,
  };

  return { code, updatedSequence };
}
