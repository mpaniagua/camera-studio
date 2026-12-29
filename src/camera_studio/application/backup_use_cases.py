"""Casos de uso de exportación, inspección y restauración de respaldos JSON.

Orquesta las funciones puras de ``camera_studio.domain.backup_validator`` con
el puerto ``StorageRepositoryPort`` y ``ClockPort`` sin dependencias de
FastAPI, Pydantic, Jinja2 ni SQLAlchemy.

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007
"""

from __future__ import annotations

from camera_studio.application.services import AppDependencies
from camera_studio.domain.backup_validator import (
    create_backup_file,
    parse_and_validate_backup_json,
    serialize_backup_file,
)
from camera_studio.domain.errors import BackupValidationError, ValidationError
from camera_studio.domain.types import (
    BackupValidationResult,
    BackupValidationSummary,
)


def export_backup_use_case(deps: AppDependencies) -> str:
    """Exporta la totalidad del almacenamiento local en formato JSON v1 canónico.

    Incluye todos los registros (activos, archivados y anulados) y las
    secuencias de código ``codeSequences`` (``INV-01``) con marca temporal
    ``exportedAt`` en ISO 8601 UTC.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007
    """
    dataset = deps.repository.load_dataset()
    backup = create_backup_file(dataset, deps.clock.now_iso())
    return serialize_backup_file(backup)


def inspect_backup_json_use_case(raw_json: str) -> BackupValidationResult:
    """Valida e inspecciona un respaldo JSON v1 sin leer ni modificar SQLite.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007
    """
    return parse_and_validate_backup_json(raw_json)


def restore_backup_use_case(
    deps: AppDependencies,
    raw_json: str,
    *,
    confirm: bool,
) -> BackupValidationSummary:
    """Restaura atómicamente todo el almacenamiento desde un respaldo JSON v1.

    Exige confirmación explícita (``confirm=True``) antes de reemplazar la base
    de datos y valida sintaxis, versión, unicidad, integridad referencial e
    invariantes críticos antes de ejecutar ``replace_all_data``. Ante cualquier
    rechazo, SQLite permanece intacto.

    Raises:
        ValidationError: Si ``confirm`` es ``False``.
        BackupValidationError: Si el respaldo JSON no supera la validación.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007
    """
    if not confirm:
        raise ValidationError(
            "Debe confirmar explícitamente la restauración para reemplazar los datos locales."
        )

    result = parse_and_validate_backup_json(raw_json)
    if not result.valid or result.backup is None or result.summary is None:
        raise BackupValidationError(result.errors)

    deps.repository.replace_all_data(result.backup.data, deps.clock.now_iso())
    return result.summary
