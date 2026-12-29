"""Router SSR de exportación, validación previa y restauración de respaldos JSON.

Implementa el flujo seguro en dos pasos (``/respaldo/validar`` sin modificar
SQLite seguido de confirmación explícita en ``/respaldo/restaurar`` o
cancelación en ``/respaldo/cancelar``) consumiendo exclusivamente los casos de
uso de ``camera_studio.application.backup_use_cases``.

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from camera_studio.api.dependencies import (
    get_app_dependencies,
    get_pending_restore_store,
)
from camera_studio.application.backup_use_cases import (
    export_backup_use_case,
    inspect_backup_json_use_case,
    restore_backup_use_case,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import (
    BackupValidationError,
    DomainError,
    ValidationError,
)
from camera_studio.domain.types import (
    BackupValidationSummary,
    CameraStudioDataset,
    DatasetEntityKey,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Respaldo"])

_ENTITY_LABELS: tuple[tuple[DatasetEntityKey, str], ...] = (
    ("negative_formats", "Formatos de negativo / sensor"),
    ("lens_mounts", "Monturas de lente"),
    ("accessory_types", "Tipos de accesorios"),
    ("film_manufacturers", "Fabricantes de película"),
    ("film_stocks", "Tipos de película"),
    ("dev_processes", "Procesos de revelado"),
    ("dev_formulas", "Fórmulas de revelado"),
    ("camera_bodies", "Cuerpos / cámaras"),
    ("lenses", "Lentes"),
    ("accessories", "Accesorios"),
    ("kits", "Kits"),
    ("code_sequences", "Secuencias de código"),
    ("film_rolls", "Rollos y placas"),
    ("photo_sessions", "Sesiones fotográficas"),
    ("exposures", "Exposiciones"),
    ("dev_sessions", "Sesiones de revelado"),
)


def _build_current_stats(
    dataset: CameraStudioDataset,
) -> tuple[list[dict[str, object]], int]:
    """Calcula el conteo actual por colección y el total en almacenamiento local.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    counts: dict[DatasetEntityKey, int] = {
        "negative_formats": len(dataset.negative_formats),
        "lens_mounts": len(dataset.lens_mounts),
        "accessory_types": len(dataset.accessory_types),
        "film_manufacturers": len(dataset.film_manufacturers),
        "film_stocks": len(dataset.film_stocks),
        "dev_processes": len(dataset.dev_processes),
        "dev_formulas": len(dataset.dev_formulas),
        "camera_bodies": len(dataset.camera_bodies),
        "lenses": len(dataset.lenses),
        "accessories": len(dataset.accessories),
        "kits": len(dataset.kits),
        "code_sequences": len(dataset.code_sequences),
        "film_rolls": len(dataset.film_rolls),
        "photo_sessions": len(dataset.photo_sessions),
        "exposures": len(dataset.exposures),
        "dev_sessions": len(dataset.dev_sessions),
    }
    rows: list[dict[str, object]] = [
        {"key": key, "label": label, "count": counts[key]}
        for key, label in _ENTITY_LABELS
    ]
    return rows, sum(counts.values())


def _build_summary_rows(
    summary: BackupValidationSummary,
) -> list[dict[str, object]]:
    """Convierte el conteo de un respaldo validado en filas legibles en español.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    return [
        {"key": key, "label": label, "count": summary.counts.get(key, 0)}
        for key, label in _ENTITY_LABELS
    ]


def _render_backup_page(
    request: Request,
    deps: AppDependencies,
    *,
    status_code: int = 200,
    msg: str | None = None,
    error_message: str | None = None,
    validation_errors: list[str] | None = None,
    pending_summary: BackupValidationSummary | None = None,
    restore_token: str | None = None,
) -> HTMLResponse:
    """Renderiza ``backup.html`` con estadísticas actuales y estado de importación.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    dataset = deps.repository.load_dataset()
    current_stats, current_total = _build_current_stats(dataset)
    pending_summary_rows = (
        _build_summary_rows(pending_summary) if pending_summary is not None else []
    )
    context: dict[str, object] = {
        "active_nav": "backup",
        "msg": msg,
        "error_message": error_message,
        "validation_errors": validation_errors or [],
        "current_stats": current_stats,
        "current_total": current_total,
        "pending_summary": pending_summary,
        "pending_summary_rows": pending_summary_rows,
        "restore_token": restore_token,
    }
    return render_page(
        request,
        "backup.html",
        context,
        deps,
        status_code=status_code,
    )


@router.get("/respaldo", response_class=HTMLResponse)
def backup_page(request: Request, msg: str | None = None) -> HTMLResponse:
    """Muestra estadísticas locales, exportación y carga de respaldos JSON.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    deps = get_app_dependencies(request)
    return _render_backup_page(request, deps, msg=msg)


@router.get("/respaldo/exportar")
def export_backup_page(request: Request) -> Response:
    """Descarga un respaldo JSON completo del almacenamiento local en UTF-8.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    deps = get_app_dependencies(request)
    raw_json = export_backup_use_case(deps)
    return Response(
        content=raw_json,
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="camera-studio-backup.json"',
        },
    )


@router.post("/respaldo/validar", response_class=HTMLResponse)
def validate_backup_upload(
    request: Request,
    backup_file: Annotated[UploadFile, File(...)],
) -> HTMLResponse:
    """Valida un archivo ``.json`` cargado sin leer ni modificar SQLite.

    Si el respaldo es válido, almacena temporalmente el contenido en memoria
    asociado a un token opaco y muestra el resumen cuantitativo para exigir
    confirmación explícita antes de reemplazar la base de datos.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    deps = get_app_dependencies(request)
    raw_bytes = backup_file.file.read()

    if not raw_bytes:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=(
                "El archivo de respaldo está vacío. "
                "Los datos locales permanecen intactos."
            ),
            validation_errors=[
                "Seleccione un archivo JSON de respaldo con contenido válido."
            ],
        )

    try:
        raw_json = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=(
                "No se pudo leer el archivo como texto UTF-8. "
                "Los datos locales permanecen intactos."
            ),
            validation_errors=[
                "El archivo debe estar codificado en UTF-8 y tener formato JSON válido."
            ],
        )

    result = inspect_backup_json_use_case(raw_json)
    if not result.valid or result.summary is None:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=(
                "El archivo de respaldo JSON no superó la validación. "
                "Los datos locales permanecen intactos."
            ),
            validation_errors=list(result.errors),
        )

    store = get_pending_restore_store(request)
    restore_token = store.put(raw_json, result.summary)
    return _render_backup_page(
        request,
        deps,
        status_code=200,
        pending_summary=result.summary,
        restore_token=restore_token,
    )


@router.post("/respaldo/restaurar")
def restore_backup_submit(
    request: Request,
    restore_token: str = Form(...),
    confirm: str = Form(""),
) -> Response:
    """Ejecuta la restauración atómica tras confirmar explícitamente el reemplazo.

    Si falta la confirmación o el token no existe, rechaza la operación sin
    modificar SQLite y muestra un mensaje descriptivo en español.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    deps = get_app_dependencies(request)
    store = get_pending_restore_store(request)
    is_confirmed = confirm.strip().lower() in ("true", "1", "on", "yes")

    if not is_confirmed:
        entry = store.get(restore_token)
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=(
                "Debe marcar la casilla de confirmación explícita para "
                "reemplazar los datos locales."
            ),
            pending_summary=entry.summary if entry is not None else None,
            restore_token=restore_token if entry is not None else None,
        )

    entry = store.pop(restore_token)
    if entry is None:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=(
                "La validación del respaldo expiró o el token no es válido. "
                "Vuelva a cargar el archivo JSON antes de restaurar."
            ),
        )

    try:
        summary = restore_backup_use_case(deps, entry.raw_json, confirm=True)
    except BackupValidationError as exc:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=exc.message,
            validation_errors=list(exc.validation_errors),
        )
    except (ValidationError, DomainError) as exc:
        return _render_backup_page(
            request,
            deps,
            status_code=422,
            error_message=exc.message,
        )

    success_msg = (
        f"Respaldo restaurado correctamente: {summary.total_records} "
        "registros cargados en la base de datos local."
    )
    return RedirectResponse(
        url=f"/respaldo?msg={quote(success_msg, safe='')}",
        status_code=303,
    )


@router.post("/respaldo/cancelar")
def cancel_backup_restore(
    request: Request,
    restore_token: str = Form(""),
) -> RedirectResponse:
    """Cancela una restauración pendiente descartando el token en memoria.

    Garantiza que el almacenamiento local SQLite permanezca intacto.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-008
    """
    store = get_pending_restore_store(request)
    if restore_token:
        store.discard(restore_token)
    cancel_msg = (
        "Restauración cancelada. Los datos locales permanecen intactos."
    )
    return RedirectResponse(
        url=f"/respaldo?msg={quote(cancel_msg, safe='')}",
        status_code=303,
    )
