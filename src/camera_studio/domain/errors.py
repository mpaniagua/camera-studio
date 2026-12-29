"""Jerarquía congelada de errores de dominio de Camera Studio.

Todos los errores heredan de ``DomainError`` con un código discriminado
``DomainErrorCode``, un mensaje legible en español listo para UI/API y un
diccionario ``details`` opcional.

See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
"""

from __future__ import annotations

from enum import StrEnum
from typing import Literal


class DomainErrorCode(StrEnum):
    """Códigos discriminados oficiales de errores de dominio.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    VALIDATION_ERROR = "VALIDATION_ERROR"
    DUPLICATE_NAME = "DUPLICATE_NAME"
    NOT_FOUND = "NOT_FOUND"
    PHYSICAL_DELETE_FORBIDDEN = "PHYSICAL_DELETE_FORBIDDEN"
    STRUCTURAL_EDIT_LOCKED = "STRUCTURAL_EDIT_LOCKED"
    KIT_COMPATIBILITY_ERROR = "KIT_COMPATIBILITY_ERROR"
    INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION"
    ROLL_ALREADY_ASSIGNED = "ROLL_ALREADY_ASSIGNED"
    EXPOSURE_LIMIT_EXCEEDED = "EXPOSURE_LIMIT_EXCEEDED"
    LENS_NOT_IN_KIT = "LENS_NOT_IN_KIT"
    DIGITAL_FILM_FORBIDDEN = "DIGITAL_FILM_FORBIDDEN"
    CROSS_PROCESS_CONFIRMATION_REQUIRED = "CROSS_PROCESS_CONFIRMATION_REQUIRED"
    ROLL_IN_ACTIVE_DEV_SESSION = "ROLL_IN_ACTIVE_DEV_SESSION"
    INVALID_BACKUP_FILE = "INVALID_BACKUP_FILE"
    STORAGE_TRANSACTION_ERROR = "STORAGE_TRANSACTION_ERROR"


class DomainError(Exception):
    """Excepción base para todas las violaciones de reglas de dominio.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    code: DomainErrorCode
    message: str
    details: dict[str, object]

    def __init__(
        self,
        code: DomainErrorCode,
        message: str,
        details: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = dict(details) if details is not None else {}


class ValidationError(DomainError):
    """Error de validación de datos de entrada o invariantes generales.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, message: str, details: dict[str, object] | None = None) -> None:
        super().__init__(DomainErrorCode.VALIDATION_ERROR, message, details)


class DuplicateNameError(DomainError):
    """Error lanzado al duplicar un nombre activo dentro de un catálogo.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, catalog_name: str, duplicate_value: str) -> None:
        message = (
            f"Ya existe un registro activo en '{catalog_name}' con el nombre '{duplicate_value}'."
        )
        super().__init__(
            DomainErrorCode.DUPLICATE_NAME,
            message,
            {"catalog_name": catalog_name, "duplicate_value": duplicate_value},
        )


class EntityNotFoundError(DomainError):
    """Error lanzado cuando la entidad referenciada no existe en el repositorio.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, entity_name: str, entity_id: str) -> None:
        message = f"No se encontró {entity_name} con identificador '{entity_id}'."
        super().__init__(
            DomainErrorCode.NOT_FOUND,
            message,
            {"entity_name": entity_name, "entity_id": entity_id},
        )


class PhysicalDeleteForbiddenError(DomainError):
    """Error lanzado al intentar borrar físicamente una entidad (INV-07).

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, entity_name: str) -> None:
        message = (
            f"El borrado físico de '{entity_name}' está prohibido. Utilice archivar o anular."
        )
        super().__init__(
            DomainErrorCode.PHYSICAL_DELETE_FORBIDDEN,
            message,
            {"entity_name": entity_name},
        )


class StructuralEditLockedError(DomainError):
    """Error lanzado cuando una edición estructural afecta historial existente.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, message: str, details: dict[str, object] | None = None) -> None:
        super().__init__(DomainErrorCode.STRUCTURAL_EDIT_LOCKED, message, details)


class KitCompatibilityError(DomainError):
    """Error lanzado ante incompatibilidades de montura, lente fijo o accesorios (INV-04).

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, message: str, details: dict[str, object] | None = None) -> None:
        super().__init__(DomainErrorCode.KIT_COMPATIBILITY_ERROR, message, details)


class InvalidStateTransitionError(DomainError):
    """Error lanzado al intentar una transición de estado no permitida (INV-02).

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, from_state: str, to_state: str, reason: str | None = None) -> None:
        message = f"Transición de estado inválida de '{from_state}' a '{to_state}'."
        details: dict[str, object] = {
            "from_state": from_state,
            "to_state": to_state,
        }
        if reason:
            message = f"{message} {reason}"
            details["reason"] = reason
        super().__init__(DomainErrorCode.INVALID_STATE_TRANSITION, message, details)


class RollAssignmentError(DomainError):
    """Error de asignación de rollo/placa a sesión fotográfica o de revelado.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(
        self,
        code: Literal[
            DomainErrorCode.ROLL_ALREADY_ASSIGNED,
            DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION,
            DomainErrorCode.DIGITAL_FILM_FORBIDDEN,
        ],
        message: str,
        details: dict[str, object] | None = None,
    ) -> None:
        super().__init__(code, message, details)


class ExposureRuleError(DomainError):
    """Error lanzado al violar reglas de exposiciones (tope o lente del Kit).

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(
        self,
        code: Literal[
            DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED,
            DomainErrorCode.LENS_NOT_IN_KIT,
        ],
        message: str,
        details: dict[str, object] | None = None,
    ) -> None:
        super().__init__(code, message, details)


class CrossProcessConfirmationError(DomainError):
    """Error que exige confirmación explícita para proceso cruzado en revelado.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    mismatched_roll_codes: tuple[str, ...]
    target_process_name: str

    def __init__(
        self,
        mismatched_roll_codes: tuple[str, ...],
        target_process_name: str,
    ) -> None:
        self.mismatched_roll_codes = tuple(mismatched_roll_codes)
        self.target_process_name = target_process_name
        codes_label = ", ".join(self.mismatched_roll_codes)
        message = (
            f"Los rollos o placas [{codes_label}] no recomiendan el proceso "
            f"'{target_process_name}'. Confirme explícitamente el proceso cruzado para continuar."
        )
        super().__init__(
            DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED,
            message,
            {
                "mismatched_roll_codes": list(self.mismatched_roll_codes),
                "target_process_name": target_process_name,
            },
        )


class BackupValidationError(DomainError):
    """Error lanzado cuando un archivo de respaldo JSON no supera la validación (INV-09).

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    validation_errors: tuple[str, ...]

    def __init__(self, validation_errors: tuple[str, ...]) -> None:
        self.validation_errors = tuple(validation_errors)
        count = len(self.validation_errors)
        detail_preview = "; ".join(self.validation_errors)
        message = (
            f"El archivo de respaldo JSON contiene {count} error(es) de validación: "
            f"{detail_preview}"
            if count > 0
            else "El archivo de respaldo JSON no es válido."
        )
        super().__init__(
            DomainErrorCode.INVALID_BACKUP_FILE,
            message,
            {"validation_errors": list(self.validation_errors)},
        )


class StorageTransactionError(DomainError):
    """Error lanzado ante fallos transaccionales de persistencia local.

    See: REQ-007, REQ-010, REQ-016, REQ-021, REQ-036, REQ-044, NFR-008
    """

    def __init__(self, message: str, details: dict[str, object] | None = None) -> None:
        super().__init__(DomainErrorCode.STORAGE_TRANSACTION_ERROR, message, details)
