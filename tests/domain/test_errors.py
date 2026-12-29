"""Pruebas unitarias para la jerarquía de errores de dominio de Camera Studio.

See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
"""

from __future__ import annotations

import pytest

from camera_studio.domain.errors import (
    BackupValidationError,
    CrossProcessConfirmationError,
    DomainError,
    DomainErrorCode,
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
)


def test_domain_error_code_contains_exact_15_members() -> None:
    """Verifica que ``DomainErrorCode`` expone exactamente los 15 códigos congelados."""
    expected = {
        "VALIDATION_ERROR",
        "DUPLICATE_NAME",
        "NOT_FOUND",
        "PHYSICAL_DELETE_FORBIDDEN",
        "STRUCTURAL_EDIT_LOCKED",
        "KIT_COMPATIBILITY_ERROR",
        "INVALID_STATE_TRANSITION",
        "ROLL_ALREADY_ASSIGNED",
        "EXPOSURE_LIMIT_EXCEEDED",
        "LENS_NOT_IN_KIT",
        "DIGITAL_FILM_FORBIDDEN",
        "CROSS_PROCESS_CONFIRMATION_REQUIRED",
        "ROLL_IN_ACTIVE_DEV_SESSION",
        "INVALID_BACKUP_FILE",
        "STORAGE_TRANSACTION_ERROR",
    }
    actual = {code.name for code in DomainErrorCode}
    assert actual == expected
    assert len(DomainErrorCode) == 15
    for code in DomainErrorCode:
        assert code.value == code.name
        assert isinstance(code, str)


def test_domain_error_base_default_and_custom_details() -> None:
    """Verifica atributos, herencia, ``str(err)`` y copia defensiva de ``details``."""
    err_default = DomainError(DomainErrorCode.VALIDATION_ERROR, "Mensaje de prueba")
    assert isinstance(err_default, Exception)
    assert err_default.code is DomainErrorCode.VALIDATION_ERROR
    assert err_default.message == "Mensaje de prueba"
    assert str(err_default) == "Mensaje de prueba"
    assert err_default.details == {}

    original_details: dict[str, object] = {"field": "nominal_iso", "value": -10}
    err_custom = DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        "ISO inválido",
        original_details,
    )
    original_details["field"] = "mutado"
    assert err_custom.details == {"field": "nominal_iso", "value": -10}


def test_validation_error() -> None:
    """Verifica código, herencia y detalles de ``ValidationError``."""
    err = ValidationError("El ISO nominal debe ser positivo.", {"field": "nominal_iso"})
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.VALIDATION_ERROR
    assert err.message == "El ISO nominal debe ser positivo."
    assert str(err) == err.message
    assert err.details == {"field": "nominal_iso"}

    err_no_details = ValidationError("Dato obligatorio.")
    assert err_no_details.details == {}


def test_duplicate_name_error() -> None:
    """Verifica código, mensaje en español y detalles de ``DuplicateNameError``."""
    err = DuplicateNameError("Monturas de Lente", "Nikon F")
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.DUPLICATE_NAME
    assert "Monturas de Lente" in err.message
    assert "Nikon F" in err.message
    assert "activo" in err.message.lower()
    assert str(err) == err.message
    assert err.details == {"catalog_name": "Monturas de Lente", "duplicate_value": "Nikon F"}


def test_entity_not_found_error() -> None:
    """Verifica código, mensaje en español y detalles de ``EntityNotFoundError``."""
    err = EntityNotFoundError("el rollo", "35-2026-001")
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.NOT_FOUND
    assert "No se encontró" in err.message
    assert "el rollo" in err.message
    assert "35-2026-001" in err.message
    assert str(err) == err.message
    assert err.details == {"entity_name": "el rollo", "entity_id": "35-2026-001"}


def test_physical_delete_forbidden_error() -> None:
    """Verifica código, mensaje en español y detalles de ``PhysicalDeleteForbiddenError``."""
    err = PhysicalDeleteForbiddenError("CameraBody")
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.PHYSICAL_DELETE_FORBIDDEN
    assert "borrado físico" in err.message.lower()
    assert "CameraBody" in err.message
    assert "archivar" in err.message.lower()
    assert str(err) == err.message
    assert err.details == {"entity_name": "CameraBody"}


def test_structural_edit_locked_error() -> None:
    """Verifica código, herencia y detalles de ``StructuralEditLockedError``."""
    err = StructuralEditLockedError(
        "No se puede cambiar la montura de un cuerpo con historial.",
        {"body_id": "body-1"},
    )
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.STRUCTURAL_EDIT_LOCKED
    assert str(err) == "No se puede cambiar la montura de un cuerpo con historial."
    assert err.details == {"body_id": "body-1"}


def test_kit_compatibility_error() -> None:
    """Verifica código, herencia y detalles de ``KitCompatibilityError``."""
    err = KitCompatibilityError(
        "El lente no coincide con la montura del cuerpo.",
        {"expected_mount_id": "nikon-f", "actual_mount_id": "canon-fd"},
    )
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.KIT_COMPATIBILITY_ERROR
    assert str(err) == "El lente no coincide con la montura del cuerpo."
    assert err.details == {"expected_mount_id": "nikon-f", "actual_mount_id": "canon-fd"}


def test_invalid_state_transition_error_with_and_without_reason() -> None:
    """Verifica ``InvalidStateTransitionError`` con y sin motivo adicional."""
    err_plain = InvalidStateTransitionError("En Stock", "Revelado")
    assert isinstance(err_plain, DomainError)
    assert err_plain.code is DomainErrorCode.INVALID_STATE_TRANSITION
    assert "En Stock" in err_plain.message
    assert "Revelado" in err_plain.message
    assert "inválida" in err_plain.message.lower()
    assert str(err_plain) == err_plain.message
    assert err_plain.details == {"from_state": "En Stock", "to_state": "Revelado"}

    err_reason = InvalidStateTransitionError(
        "Cargado",
        "Archivado",
        "Debe finalizar la sesión primero.",
    )
    assert "Debe finalizar la sesión primero." in err_reason.message
    assert err_reason.details == {
        "from_state": "Cargado",
        "to_state": "Archivado",
        "reason": "Debe finalizar la sesión primero.",
    }


@pytest.mark.parametrize(
    ("code", "message"),
    [
        (
            DomainErrorCode.ROLL_ALREADY_ASSIGNED,
            "El rollo ya está asignado a otra sesión analógica.",
        ),
        (
            DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION,
            "El rollo ya participa en una sesión de revelado activa.",
        ),
        (
            DomainErrorCode.DIGITAL_FILM_FORBIDDEN,
            "Una sesión digital no puede vincular un rollo o placa.",
        ),
    ],
)
def test_roll_assignment_error(code: DomainErrorCode, message: str) -> None:
    """Verifica todos los códigos aceptados por ``RollAssignmentError``."""
    err = RollAssignmentError(code, message, {"roll_id": "roll-1"})  # type: ignore[arg-type]
    assert isinstance(err, DomainError)
    assert err.code is code
    assert err.message == message
    assert str(err) == message
    assert err.details == {"roll_id": "roll-1"}


@pytest.mark.parametrize(
    ("code", "message"),
    [
        (
            DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED,
            "Una placa/chasis solo admite 1 exposición activa.",
        ),
        (
            DomainErrorCode.LENS_NOT_IN_KIT,
            "El lente seleccionado no pertenece al Kit de la sesión.",
        ),
    ],
)
def test_exposure_rule_error(code: DomainErrorCode, message: str) -> None:
    """Verifica todos los códigos aceptados por ``ExposureRuleError``."""
    err = ExposureRuleError(code, message, {"session_id": "sess-1"})  # type: ignore[arg-type]
    assert isinstance(err, DomainError)
    assert err.code is code
    assert err.message == message
    assert str(err) == message
    assert err.details == {"session_id": "sess-1"}


def test_cross_process_confirmation_error() -> None:
    """Verifica atributos específicos, mensaje y ``details`` de proceso cruzado."""
    codes = ("35-2026-001", "120-2026-004")
    err = CrossProcessConfirmationError(codes, "C-41")
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED
    assert err.mismatched_roll_codes == ("35-2026-001", "120-2026-004")
    assert err.target_process_name == "C-41"
    assert "35-2026-001" in err.message
    assert "120-2026-004" in err.message
    assert "C-41" in err.message
    assert "proceso cruzado" in err.message.lower()
    assert str(err) == err.message
    assert err.details == {
        "mismatched_roll_codes": ["35-2026-001", "120-2026-004"],
        "target_process_name": "C-41",
    }


def test_backup_validation_error() -> None:
    """Verifica atributos específicos, mensaje y ``details`` de respaldo inválido."""
    errors = ("Versión de esquema incompatible.", "ID duplicado: seed-fmt-35.")
    err = BackupValidationError(errors)
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.INVALID_BACKUP_FILE
    assert err.validation_errors == errors
    assert "2" in err.message
    assert "Versión de esquema incompatible." in err.message
    assert "ID duplicado: seed-fmt-35." in err.message
    assert str(err) == err.message
    assert err.details == {"validation_errors": list(errors)}

    empty_err = BackupValidationError(())
    assert empty_err.validation_errors == ()
    assert empty_err.details == {"validation_errors": []}
    assert "no es válido" in empty_err.message.lower()


def test_storage_transaction_error() -> None:
    """Verifica código, herencia y detalles de ``StorageTransactionError``."""
    err = StorageTransactionError(
        "Error al confirmar la transacción SQLite.",
        {"operation": "commit_batch"},
    )
    assert isinstance(err, DomainError)
    assert err.code is DomainErrorCode.STORAGE_TRANSACTION_ERROR
    assert str(err) == "Error al confirmar la transacción SQLite."
    assert err.details == {"operation": "commit_batch"}
