import { describe, expect, it } from 'vitest';
import {
  BackupValidationError,
  CrossProcessConfirmationError,
  DomainError,
  DuplicateNameError,
  EntityNotFoundError,
  ExposureRuleError,
  InvalidStateTransitionError,
  KitCompatibilityError,
  PhysicalDeleteForbiddenError,
  RollAssignmentError,
  StorageTransactionError,
  StructuralEditLockedError,
  ValidationError,
} from './errors';

describe('Domain error hierarchy', () => {
  it('constructs base DomainError with code, name, message and details', () => {
    const details = { field: 'name' };
    const error = new DomainError('VALIDATION_ERROR', 'Dato inválido.', details);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error.name).toBe('DomainError');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Dato inválido.');
    expect(error.details).toEqual(details);
  });

  it('constructs ValidationError', () => {
    const details = { field: 'iso' };
    const error = new ValidationError('El ISO debe ser un entero positivo.', details);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.name).toBe('ValidationError');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.details).toEqual(details);
  });

  it('constructs DuplicateNameError with Spanish message and details', () => {
    const error = new DuplicateNameError('Monturas', 'Nikon F');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(DuplicateNameError);
    expect(error.name).toBe('DuplicateNameError');
    expect(error.code).toBe('DUPLICATE_NAME');
    expect(error.message).toContain('Nikon F');
    expect(error.message).toContain('Monturas');
    expect(error.details).toEqual({ catalogName: 'Monturas', duplicateValue: 'Nikon F' });
  });

  it('constructs EntityNotFoundError with Spanish message and details', () => {
    const error = new EntityNotFoundError('Kit', 'kit-123');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(EntityNotFoundError);
    expect(error.name).toBe('EntityNotFoundError');
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toContain('Kit');
    expect(error.message).toContain('kit-123');
    expect(error.details).toEqual({ entityName: 'Kit', id: 'kit-123' });
  });

  it('constructs PhysicalDeleteForbiddenError with Spanish message and details', () => {
    const error = new PhysicalDeleteForbiddenError('Cámara');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(PhysicalDeleteForbiddenError);
    expect(error.name).toBe('PhysicalDeleteForbiddenError');
    expect(error.code).toBe('PHYSICAL_DELETE_FORBIDDEN');
    expect(error.message).toContain('eliminar físicamente');
    expect(error.message).toContain('Cámara');
    expect(error.details).toEqual({ entityName: 'Cámara' });
  });

  it('constructs StructuralEditLockedError', () => {
    const details = { bodyId: 'body-1' };
    const error = new StructuralEditLockedError(
      'No se puede cambiar la montura de un cuerpo con sesiones asociadas.',
      details,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(StructuralEditLockedError);
    expect(error.name).toBe('StructuralEditLockedError');
    expect(error.code).toBe('STRUCTURAL_EDIT_LOCKED');
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.details).toEqual(details);
  });

  it('constructs KitCompatibilityError', () => {
    const details = { bodyMountId: 'mount-f', lensMountId: 'mount-ef' };
    const error = new KitCompatibilityError(
      'La montura del lente no coincide con la del cuerpo.',
      details,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(KitCompatibilityError);
    expect(error.name).toBe('KitCompatibilityError');
    expect(error.code).toBe('KIT_COMPATIBILITY_ERROR');
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.details).toEqual(details);
  });

  it('constructs InvalidStateTransitionError with and without reason', () => {
    const withoutReason = new InvalidStateTransitionError('Revelado', 'En Stock');
    expect(withoutReason).toBeInstanceOf(Error);
    expect(withoutReason).toBeInstanceOf(DomainError);
    expect(withoutReason).toBeInstanceOf(InvalidStateTransitionError);
    expect(withoutReason.name).toBe('InvalidStateTransitionError');
    expect(withoutReason.code).toBe('INVALID_STATE_TRANSITION');
    expect(withoutReason.message).toContain('Revelado');
    expect(withoutReason.message).toContain('En Stock');
    expect(withoutReason.details).toEqual({ fromState: 'Revelado', toState: 'En Stock' });

    const withReason = new InvalidStateTransitionError(
      'Archivado',
      'Cargado',
      'El archivo es irreversible.',
    );
    expect(withReason.message).toContain('El archivo es irreversible.');
    expect(withReason.details).toEqual({
      fromState: 'Archivado',
      toState: 'Cargado',
      reason: 'El archivo es irreversible.',
    });
  });

  it('constructs RollAssignmentError for all supported codes', () => {
    const cases: Array<
      ['ROLL_ALREADY_ASSIGNED' | 'ROLL_IN_ACTIVE_DEV_SESSION' | 'DIGITAL_FILM_FORBIDDEN', string]
    > = [
      ['ROLL_ALREADY_ASSIGNED', 'El rollo ya está asignado a otra sesión.'],
      ['ROLL_IN_ACTIVE_DEV_SESSION', 'El rollo pertenece a una sesión de revelado activa.'],
      ['DIGITAL_FILM_FORBIDDEN', 'Una sesión digital no puede vincular película.'],
    ];

    for (const [code, message] of cases) {
      const details = { rollId: 'roll-1' };
      const error = new RollAssignmentError(code, message, details);

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(DomainError);
      expect(error).toBeInstanceOf(RollAssignmentError);
      expect(error.name).toBe('RollAssignmentError');
      expect(error.code).toBe(code);
      expect(error.message).toBe(message);
      expect(error.details).toEqual(details);
    }
  });

  it('constructs ExposureRuleError for all supported codes', () => {
    const cases: Array<['EXPOSURE_LIMIT_EXCEEDED' | 'LENS_NOT_IN_KIT', string]> = [
      ['EXPOSURE_LIMIT_EXCEEDED', 'La placa solo admite una exposición activa.'],
      ['LENS_NOT_IN_KIT', 'El lente seleccionado no pertenece al Kit de la sesión.'],
    ];

    for (const [code, message] of cases) {
      const details = { sessionId: 'session-1' };
      const error = new ExposureRuleError(code, message, details);

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(DomainError);
      expect(error).toBeInstanceOf(ExposureRuleError);
      expect(error.name).toBe('ExposureRuleError');
      expect(error.code).toBe(code);
      expect(error.message).toBe(message);
      expect(error.details).toEqual(details);
    }
  });

  it('constructs CrossProcessConfirmationError with mismatchedRollCodes', () => {
    const codes = ['35-2026-001', '120-2026-004'];
    const error = new CrossProcessConfirmationError(codes, 'C-41');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(CrossProcessConfirmationError);
    expect(error.name).toBe('CrossProcessConfirmationError');
    expect(error.code).toBe('CROSS_PROCESS_CONFIRMATION_REQUIRED');
    expect(error.mismatchedRollCodes).toEqual(codes);
    expect(error.message).toContain('C-41');
    expect(error.message).toContain('35-2026-001');
    expect(error.message).toContain('120-2026-004');
    expect(error.details).toEqual({
      mismatchedRollCodes: codes,
      targetProcessName: 'C-41',
    });
  });

  it('constructs BackupValidationError for single and multiple errors', () => {
    const singleErrors = ['Versión de esquema no compatible.'];
    const single = new BackupValidationError(singleErrors);

    expect(single).toBeInstanceOf(Error);
    expect(single).toBeInstanceOf(DomainError);
    expect(single).toBeInstanceOf(BackupValidationError);
    expect(single.name).toBe('BackupValidationError');
    expect(single.code).toBe('INVALID_BACKUP_FILE');
    expect(single.validationErrors).toEqual(singleErrors);
    expect(single.message).toContain('Versión de esquema no compatible.');
    expect(single.details).toEqual({ validationErrors: singleErrors });

    const multiErrors = ['ID duplicado en cámaras.', 'Falta codeSequences.'];
    const multi = new BackupValidationError(multiErrors);

    expect(multi.validationErrors).toEqual(multiErrors);
    expect(multi.message).toContain('2 errores');
    expect(multi.details).toEqual({ validationErrors: multiErrors });
  });

  it('constructs StorageTransactionError', () => {
    const details = { storeName: 'sessions' };
    const error = new StorageTransactionError('Falló la transacción en IndexedDB.', details);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(StorageTransactionError);
    expect(error.name).toBe('StorageTransactionError');
    expect(error.code).toBe('STORAGE_TRANSACTION_ERROR');
    expect(error.message).toContain('IndexedDB');
    expect(error.details).toEqual(details);
  });
});
