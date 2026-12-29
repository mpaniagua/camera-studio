/**
 * Códigos discriminados de error de dominio para Camera Studio.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'DUPLICATE_NAME'
  | 'NOT_FOUND'
  | 'PHYSICAL_DELETE_FORBIDDEN'
  | 'STRUCTURAL_EDIT_LOCKED'
  | 'KIT_COMPATIBILITY_ERROR'
  | 'INVALID_STATE_TRANSITION'
  | 'ROLL_ALREADY_ASSIGNED'
  | 'EXPOSURE_LIMIT_EXCEEDED'
  | 'LENS_NOT_IN_KIT'
  | 'DIGITAL_FILM_FORBIDDEN'
  | 'CROSS_PROCESS_CONFIRMATION_REQUIRED'
  | 'ROLL_IN_ACTIVE_DEV_SESSION'
  | 'INVALID_BACKUP_FILE'
  | 'STORAGE_TRANSACTION_ERROR';

/**
 * Error base de dominio con código discriminado, mensaje en español listo para UI
 * y metadatos estructurados opcionales.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: DomainErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Error de validación de datos de entrada o invariantes generales.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class ValidationError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('VALIDATION_ERROR', message, details);
  }
}

/**
 * Error cuando se intenta registrar o renombrar un elemento con un valor duplicado en un catálogo.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class DuplicateNameError extends DomainError {
  constructor(catalogName: string, duplicateValue: string) {
    super(
      'DUPLICATE_NAME',
      `Ya existe "${duplicateValue}" en el catálogo "${catalogName}".`,
      { catalogName, duplicateValue },
    );
  }
}

/**
 * Error cuando la entidad solicitada no existe en el repositorio o conjunto de datos.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class EntityNotFoundError extends DomainError {
  constructor(entityName: string, id: string) {
    super('NOT_FOUND', `No se encontró "${entityName}" con el identificador "${id}".`, {
      entityName,
      id,
    });
  }
}

/**
 * Error lanzado cuando se intenta eliminar físicamente una entidad (INV-07).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class PhysicalDeleteForbiddenError extends DomainError {
  constructor(entityName: string) {
    super(
      'PHYSICAL_DELETE_FORBIDDEN',
      `No está permitido eliminar físicamente "${entityName}". Utilice archivar o anular.`,
      { entityName },
    );
  }
}

/**
 * Error cuando se bloquea un cambio estructural sobre una entidad ya referenciada en historial.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class StructuralEditLockedError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('STRUCTURAL_EDIT_LOCKED', message, details);
  }
}

/**
 * Error de compatibilidad entre cuerpo, lentes y accesorios dentro de un Kit (INV-04).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class KitCompatibilityError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('KIT_COMPATIBILITY_ERROR', message, details);
  }
}

/**
 * Error cuando se solicita una transición de estado no permitida (INV-02).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class InvalidStateTransitionError extends DomainError {
  constructor(fromState: string, toState: string, reason?: string) {
    const baseMessage = `Transición de estado no permitida: "${fromState}" → "${toState}".`;
    const message = reason ? `${baseMessage} ${reason}` : baseMessage;
    const details: Readonly<Record<string, unknown>> =
      reason !== undefined ? { fromState, toState, reason } : { fromState, toState };
    super('INVALID_STATE_TRANSITION', message, details);
  }
}

/**
 * Error en la asignación de rollos o placas a sesiones fotográficas o de revelado (INV-02, INV-06).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class RollAssignmentError extends DomainError {
  constructor(
    code: 'ROLL_ALREADY_ASSIGNED' | 'ROLL_IN_ACTIVE_DEV_SESSION' | 'DIGITAL_FILM_FORBIDDEN',
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(code, message, details);
  }
}

/**
 * Error de reglas de exposición por fotograma o límite de placa/lente permitido (INV-03, INV-05).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class ExposureRuleError extends DomainError {
  constructor(
    code: 'EXPOSURE_LIMIT_EXCEEDED' | 'LENS_NOT_IN_KIT',
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(code, message, details);
  }
}

/**
 * Error que exige confirmación explícita del usuario ante un proceso cruzado en revelado (REQ-036).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class CrossProcessConfirmationError extends DomainError {
  readonly mismatchedRollCodes: readonly string[];

  constructor(mismatchedRollCodes: readonly string[], targetProcessName: string) {
    super(
      'CROSS_PROCESS_CONFIRMATION_REQUIRED',
      `Se requiere confirmación de proceso cruzado para "${targetProcessName}". Los siguientes rollos o placas no coinciden: ${mismatchedRollCodes.join(', ')}.`,
      { mismatchedRollCodes, targetProcessName },
    );
    this.mismatchedRollCodes = mismatchedRollCodes;
  }
}

/**
 * Error de validación al importar un archivo de respaldo JSON (INV-09, REQ-044).
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class BackupValidationError extends DomainError {
  readonly validationErrors: readonly string[];

  constructor(validationErrors: readonly string[]) {
    super(
      'INVALID_BACKUP_FILE',
      validationErrors.length === 1
        ? `El archivo de respaldo no es válido: ${validationErrors[0]}`
        : `El archivo de respaldo contiene ${validationErrors.length} errores de validación.`,
      { validationErrors },
    );
    this.validationErrors = validationErrors;
  }
}

/**
 * Error producido al ejecutar una transacción de persistencia local en IndexedDB.
 * @see REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
 */
export class StorageTransactionError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('STORAGE_TRANSACTION_ERROR', message, details);
  }
}
