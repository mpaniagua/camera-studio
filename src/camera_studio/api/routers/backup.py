"""Router REST para exportación, validación previa y restauración JSON.

Expone los endpoints bajo ``/api/v1/backup`` delegando íntegramente la lógica
de negocio y validación a ``camera_studio.application.backup_use_cases``.
No expone operaciones ``DELETE`` (``INV-07``).

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007, NFR-009
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    BackupRestoreRequest,
    BackupRestoreResponse,
    BackupValidateRequest,
    BackupValidateResponse,
    BackupValidationSummaryResponse,
)
from camera_studio.application.backup_use_cases import (
    export_backup_use_case,
    inspect_backup_json_use_case,
    restore_backup_use_case,
)
from camera_studio.application.services import AppDependencies

router = APIRouter(prefix="/api/v1/backup", tags=["Respaldo y Restauración"])

_Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


@router.get("/export")
def export_backup(deps: _Deps) -> Response:
    """Exporta todos los datos locales en formato JSON v1 descargable.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007, NFR-009
    """
    raw_json = export_backup_use_case(deps)
    return Response(
        content=raw_json,
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="camera-studio-backup.json"',
        },
    )


@router.post("/validate", response_model=BackupValidateResponse)
def validate_backup(payload: BackupValidateRequest) -> BackupValidateResponse:
    """Valida e inspecciona un respaldo JSON v1 sin modificar SQLite.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007, NFR-009
    """
    result = inspect_backup_json_use_case(payload.raw_json)
    summary = (
        BackupValidationSummaryResponse.model_validate(result.summary)
        if result.summary is not None
        else None
    )
    return BackupValidateResponse(
        valid=result.valid,
        errors=list(result.errors),
        summary=summary,
    )


@router.post("/restore", response_model=BackupRestoreResponse)
def restore_backup(payload: BackupRestoreRequest, deps: _Deps) -> BackupRestoreResponse:
    """Restaura atómicamente la base local desde un respaldo JSON v1 confirmado.

    Exige ``confirm=True`` y valida el respaldo completo antes de escribir en
    SQLite. Ante cualquier error responde ``422`` preservando intactos los datos
    locales existentes.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007, NFR-009
    """
    summary = restore_backup_use_case(deps, payload.raw_json, confirm=payload.confirm)
    return BackupRestoreResponse(
        restored=True,
        summary=BackupValidationSummaryResponse.model_validate(summary),
    )
