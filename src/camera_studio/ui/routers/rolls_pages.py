"""Adaptador web SSR para inventario, alta y archivo de rollos y placas/chasis.

Expone las vistas Jinja2/HTMX bajo ``/rollos`` consumiendo exclusivamente
casos de uso de ``camera_studio.application`` y reglas/tipos de
``camera_studio.domain``, sin SQL, borrado físico ni recursos externos.

See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01..INV-03, NFR-004, NFR-008
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.selectors import select_filtered_rolls
from camera_studio.application.session_use_cases import (
    archive_film_roll_use_case,
    create_film_roll_use_case,
)
from camera_studio.domain.errors import DomainError
from camera_studio.domain.film_roll_rules import FilmRollInput
from camera_studio.domain.types import (
    AnalogFormatCategory,
    CameraStudioDataset,
    FilmModality,
    FilmRollStatus,
    FormatCategory,
    RecordStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Rollos y Placas"])


def _parse_roll_status(raw: str) -> FilmRollStatus | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        return FilmRollStatus(cleaned)
    except ValueError:
        return None


def _parse_analog_category(raw: str) -> AnalogFormatCategory | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        return AnalogFormatCategory(cleaned)
    except ValueError:
        return None


def _parse_modality(raw: str) -> FilmModality | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        return FilmModality(cleaned)
    except ValueError:
        return None


def _parse_optional_positive_int(raw: str, field_label: str) -> int | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        parsed = int(cleaned)
    except ValueError as exc:
        raise ValueError(f"El campo '{field_label}' debe ser un número entero válido.") from exc
    if parsed <= 0:
        raise ValueError(f"El campo '{field_label}' debe ser un entero positivo mayor que cero.")
    return parsed


def _build_rolls_context(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    status: str = "",
    film_stock_id: str = "",
    category: str = "",
    modality: str = "",
    msg: str | None = None,
    created_code: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_values: dict[str, str] | None = None,
) -> dict[str, object]:
    """Construye el contexto tipado para ``rolls.html`` con mapas resueltos.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01..INV-03, NFR-004, NFR-008
    """
    parsed_status = _parse_roll_status(status)
    parsed_category = _parse_analog_category(category)
    parsed_modality = _parse_modality(modality)
    stock_filter = film_stock_id.strip() or None

    filtered_rolls = select_filtered_rolls(
        dataset,
        query=query,
        status=parsed_status,
        film_stock_id=stock_filter,
        category=parsed_category,
        modality=parsed_modality,
    )

    active_film_stocks = tuple(
        stock for stock in dataset.film_stocks if stock.status is RecordStatus.ACTIVE
    )
    active_analog_formats = tuple(
        fmt
        for fmt in dataset.negative_formats
        if fmt.status is RecordStatus.ACTIVE and fmt.category is not FormatCategory.DIGITAL
    )

    film_stocks_by_id = {stock.id: stock for stock in dataset.film_stocks}
    formats_by_id = {fmt.id: fmt for fmt in dataset.negative_formats}
    sessions_by_id = {session.id: session for session in dataset.photo_sessions}
    dev_sessions_by_id = {dev.id: dev for dev in dataset.dev_sessions}
    manufacturers_by_id = {mfg.id: mfg for mfg in dataset.film_manufacturers}

    in_stock_count = sum(1 for r in dataset.film_rolls if r.status is FilmRollStatus.IN_STOCK)
    loaded_count = sum(1 for r in dataset.film_rolls if r.status is FilmRollStatus.LOADED)
    exposed_count = sum(1 for r in dataset.film_rolls if r.status is FilmRollStatus.EXPOSED)
    developed_count = sum(1 for r in dataset.film_rolls if r.status is FilmRollStatus.DEVELOPED)

    return {
        "active_nav": "rolls",
        "rolls": filtered_rolls,
        "total_rolls_count": len(dataset.film_rolls),
        "in_stock_count": in_stock_count,
        "loaded_count": loaded_count,
        "exposed_count": exposed_count,
        "developed_count": developed_count,
        "active_film_stocks": active_film_stocks,
        "all_film_stocks": dataset.film_stocks,
        "active_analog_formats": active_analog_formats,
        "film_stocks_by_id": film_stocks_by_id,
        "formats_by_id": formats_by_id,
        "sessions_by_id": sessions_by_id,
        "dev_sessions_by_id": dev_sessions_by_id,
        "manufacturers_by_id": manufacturers_by_id,
        "roll_statuses": tuple(FilmRollStatus),
        "analog_categories": tuple(AnalogFormatCategory),
        "film_modalities": tuple(FilmModality),
        "filters": {
            "query": query,
            "status": status,
            "film_stock_id": film_stock_id,
            "category": category,
            "modality": modality,
        },
        "msg": msg,
        "created_code": created_code,
        "error_message": error_message,
        "error_details": error_details,
        "form_values": form_values or {},
    }


@router.get("/rollos", response_class=HTMLResponse)
def list_rolls_page(
    request: Request,
    query: str = "",
    status: str = "",
    film_stock_id: str = "",
    category: str = "",
    modality: str = "",
    msg: str | None = None,
    created_code: str | None = None,
) -> HTMLResponse:
    """Renderiza el inventario filtrable de rollos y placas/chasis.

    Soporta respuesta parcial HTMX (``hx_partial="rolls_list"``) cuando recibe
    el encabezado ``HX-Request: true``.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01..INV-03, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    dataset = deps.repository.load_dataset()
    context = _build_rolls_context(
        dataset,
        query=query,
        status=status,
        film_stock_id=film_stock_id,
        category=category,
        modality=modality,
        msg=msg,
        created_code=created_code,
    )
    hx_partial = "rolls_list" if request.headers.get("HX-Request") == "true" else None
    return render_page(request, "rolls.html", context, deps, hx_partial=hx_partial)


@router.post("/rollos", response_model=None)
def create_roll_action(
    request: Request,
    film_stock_id: Annotated[str, Form()] = "",
    format_id: Annotated[str, Form()] = "",
    expected_exposures: Annotated[str, Form()] = "",
    planned_effective_iso: Annotated[str, Form()] = "",
    holder_label: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
) -> RedirectResponse | HTMLResponse:
    """Da de alta un rollo o placa/chasis con código determinista autogenerado.

    Si ``planned_effective_iso`` está vacío usa el ``nominal_iso`` del tipo de
    película; si ``expected_exposures`` está vacío usa ``standard_capacity`` del
    formato (o ``36``). El dominio fuerza ``1`` para ``Placa/Chasis``.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01..INV-03, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    dataset = deps.repository.load_dataset()
    form_values = {
        "film_stock_id": film_stock_id,
        "format_id": format_id,
        "expected_exposures": expected_exposures,
        "planned_effective_iso": planned_effective_iso,
        "holder_label": holder_label,
        "notes": notes,
    }

    try:
        stock_id = film_stock_id.strip()
        fmt_id = format_id.strip()
        if not stock_id:
            raise ValueError("Debes seleccionar un tipo de película.")
        if not fmt_id:
            raise ValueError("Debes seleccionar un formato de película analógico.")

        stock = next((item for item in dataset.film_stocks if item.id == stock_id), None)
        fmt = next((item for item in dataset.negative_formats if item.id == fmt_id), None)

        parsed_iso = _parse_optional_positive_int(planned_effective_iso, "ISO efectivo planeado")
        if parsed_iso is None:
            parsed_iso = stock.nominal_iso if stock is not None else 0

        parsed_exposures = _parse_optional_positive_int(
            expected_exposures,
            "exposiciones esperadas",
        )
        if parsed_exposures is None:
            parsed_exposures = (
                fmt.standard_capacity
                if fmt is not None and fmt.standard_capacity is not None
                else 36
            )

        roll = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id=stock_id,
                format_id=fmt_id,
                expected_exposures=parsed_exposures,
                planned_effective_iso=parsed_iso,
                holder_label=holder_label,
                notes=notes,
            ),
        )
    except DomainError as exc:
        fresh_dataset = deps.repository.load_dataset()
        context = _build_rolls_context(
            fresh_dataset,
            error_message=exc.message,
            error_details=exc.details or None,
            form_values=form_values,
        )
        return render_page(
            request,
            "rolls.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )
    except ValueError as exc:
        fresh_dataset = deps.repository.load_dataset()
        context = _build_rolls_context(
            fresh_dataset,
            error_message=str(exc),
            form_values=form_values,
        )
        return render_page(request, "rolls.html", context, deps, status_code=422)

    success_msg = f"Unidad registrada en stock con código {roll.code}."
    redirect_url = f"/rollos?created_code={quote(roll.code)}&msg={quote(success_msg)}"
    return RedirectResponse(url=redirect_url, status_code=303)


@router.post("/rollos/{roll_id}/archivar", response_model=None)
def archive_roll_action(
    request: Request,
    roll_id: str,
    reason: Annotated[str, Form()] = "",
) -> RedirectResponse | HTMLResponse:
    """Archiva de forma irreversible un rollo o placa en ``En Stock`` o ``Revelado``.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01..INV-03, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    try:
        archived_roll = archive_film_roll_use_case(deps, roll_id, reason)
    except DomainError as exc:
        dataset = deps.repository.load_dataset()
        context = _build_rolls_context(
            dataset,
            error_message=exc.message,
            error_details=exc.details or None,
        )
        return render_page(
            request,
            "rolls.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )
    except ValueError as exc:
        dataset = deps.repository.load_dataset()
        context = _build_rolls_context(dataset, error_message=str(exc))
        return render_page(request, "rolls.html", context, deps, status_code=422)

    success_msg = f"Unidad {archived_roll.code} archivada de forma irreversible."
    return RedirectResponse(url=f"/rollos?msg={quote(success_msg)}", status_code=303)
