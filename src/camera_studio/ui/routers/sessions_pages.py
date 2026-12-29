"""Router SSR principal de Sesiones Fotográficas y altas rápidas al vuelo.

Renderiza la vista de entrada ``/`` (alias ``/sesiones``) con filtros HTMX,
panel de inicio de sesión analógica/digital, creación al vuelo de Kits y
Rollos/Placas y acciones de archivo/restauración sin borrado físico.

See: REQ-018 (AC-018.1), REQ-019, REQ-025..REQ-028 (AC-025.1..AC-028.1),
    REQ-033 (AC-033.1), INV-04, INV-06, INV-07
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated
from urllib.parse import quote_plus

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.application.gear_use_cases import save_kit
from camera_studio.application.selectors import (
    select_eligible_rolls_for_body,
    select_session_exposures,
    select_sorted_sessions,
)
from camera_studio.application.session_use_cases import (
    create_film_roll_use_case,
    set_photo_session_archive_use_case,
    start_photo_session_use_case,
)
from camera_studio.domain.errors import DomainError
from camera_studio.domain.film_roll_rules import FilmRollInput
from camera_studio.domain.kit_rules import KitInput
from camera_studio.domain.session_rules import StartPhotoSessionInput
from camera_studio.domain.types import (
    Accessory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    EntityId,
    FilmRoll,
    FilmStock,
    FormatCategory,
    Kit,
    Lens,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Sesiones"])


@dataclass(frozen=True, slots=True)
class SessionCardItem:
    """Vista enriquecida de una sesión fotográfica para renderizado SSR.

    See: REQ-025 (AC-025.1), REQ-033 (AC-033.1)
    """

    session: PhotoSession
    kit_name: str
    body_label: str
    roll_code: str | None
    roll_modality: str | None
    frame_format_name: str | None
    active_exposures: int
    annulled_exposures: int
    expected_exposures: int | None


def _format_body_label(body: CameraBody | None) -> str:
    if body is None:
        return "Cuerpo desconocido"
    base = f"{body.brand} {body.model}".strip()
    if body.nickname:
        return f"{base} ({body.nickname})"
    return base


def _parse_body_technology(raw_value: str) -> BodyTechnology | None:
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    for member in BodyTechnology:
        if cleaned == member.value or cleaned.upper() == member.name:
            return member
    return None


def _parse_session_status(raw_value: str) -> SessionStatus | None:
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    for member in SessionStatus:
        if cleaned == member.value or cleaned.upper() == member.name:
            return member
    return None


def _parse_optional_positive_int(raw_value: str, label: str) -> int | None:
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    try:
        parsed = int(cleaned)
    except ValueError as exc:
        raise ValueError(f"El campo '{label}' debe ser un número entero válido.") from exc
    if parsed <= 0:
        raise ValueError(f"El campo '{label}' debe ser un número entero positivo.")
    return parsed


def _parse_required_positive_int(raw_value: str, label: str) -> int:
    parsed = _parse_optional_positive_int(raw_value, label)
    if parsed is None:
        raise ValueError(f"El campo '{label}' es obligatorio.")
    return parsed


def _parse_bool_flag(raw_value: str | bool) -> bool:
    if isinstance(raw_value, bool):
        return raw_value
    return raw_value.strip().casefold() in {"true", "1", "yes", "si", "sí", "on"}


def _build_start_fields_context(
    dataset: CameraStudioDataset,
    *,
    selected_kit_id: str | None = None,
    selected_roll_id: str | None = None,
) -> dict[str, object]:
    active_kits = tuple(kit for kit in dataset.kits if kit.status is RecordStatus.ACTIVE)
    bodies_by_id: dict[EntityId, CameraBody] = {
        body.id: body for body in dataset.camera_bodies
    }
    formats_by_id: dict[EntityId, NegativeFormat] = {
        fmt.id: fmt for fmt in dataset.negative_formats
    }
    stocks_by_id: dict[EntityId, FilmStock] = {
        stock.id: stock for stock in dataset.film_stocks
    }

    selected_kit: Kit | None = None
    if selected_kit_id:
        selected_kit = next(
            (kit for kit in active_kits if kit.id == selected_kit_id),
            None,
        )
    if selected_kit is None and active_kits:
        selected_kit = active_kits[0]

    selected_body: CameraBody | None = (
        bodies_by_id.get(selected_kit.body_id) if selected_kit is not None else None
    )
    is_digital = (
        selected_body is not None and selected_body.technology is BodyTechnology.DIGITAL
    )

    eligible_rolls: tuple[FilmRoll, ...] = ()
    compatible_formats: tuple[NegativeFormat, ...] = ()
    if selected_body is not None and not is_digital:
        eligible_rolls = select_eligible_rolls_for_body(dataset, selected_body.id)
        compatible_formats = tuple(
            formats_by_id[fmt_id]
            for fmt_id in selected_body.compatible_format_ids
            if fmt_id in formats_by_id
            and formats_by_id[fmt_id].status is RecordStatus.ACTIVE
        )

    effective_selected_roll_id = ""
    if selected_roll_id and any(roll.id == selected_roll_id for roll in eligible_rolls):
        effective_selected_roll_id = selected_roll_id
    elif eligible_rolls:
        effective_selected_roll_id = eligible_rolls[0].id

    return {
        "active_kits": active_kits,
        "selected_kit": selected_kit,
        "selected_kit_id": selected_kit.id if selected_kit is not None else "",
        "selected_body": selected_body,
        "selected_body_label": _format_body_label(selected_body) if selected_body else "",
        "is_digital_kit": is_digital,
        "eligible_rolls": eligible_rolls,
        "selected_roll_id": effective_selected_roll_id,
        "compatible_formats": compatible_formats,
        "stocks_by_id": stocks_by_id,
        "formats_by_id": formats_by_id,
        "bodies_by_id": bodies_by_id,
    }


def _build_session_items(
    dataset: CameraStudioDataset,
    sessions: tuple[PhotoSession, ...],
) -> tuple[SessionCardItem, ...]:
    kits_by_id: dict[EntityId, Kit] = {kit.id: kit for kit in dataset.kits}
    bodies_by_id: dict[EntityId, CameraBody] = {
        body.id: body for body in dataset.camera_bodies
    }
    rolls_by_id: dict[EntityId, FilmRoll] = {roll.id: roll for roll in dataset.film_rolls}
    formats_by_id: dict[EntityId, NegativeFormat] = {
        fmt.id: fmt for fmt in dataset.negative_formats
    }

    items: list[SessionCardItem] = []
    for session in sessions:
        kit = kits_by_id.get(session.kit_id)
        body = bodies_by_id.get(session.body_id)
        roll = (
            rolls_by_id.get(session.film_roll_id)
            if session.film_roll_id is not None
            else None
        )
        frame_format = (
            formats_by_id.get(session.frame_format_id)
            if session.frame_format_id is not None
            else None
        )
        exp_view = select_session_exposures(dataset, session.id)
        items.append(
            SessionCardItem(
                session=session,
                kit_name=kit.name if kit is not None else "Kit desconocido",
                body_label=_format_body_label(body),
                roll_code=roll.code if roll is not None else None,
                roll_modality=roll.modality.value if roll is not None else None,
                frame_format_name=frame_format.name if frame_format is not None else None,
                active_exposures=exp_view.active_count,
                annulled_exposures=exp_view.annulled_count,
                expected_exposures=roll.expected_exposures if roll is not None else None,
            )
        )
    return tuple(items)


def _build_sessions_page_context(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    session_type: str = "",
    status: str = "",
    kit_id: str = "",
    include_archived: bool = False,
    selected_kit_id: str | None = None,
    selected_roll_id: str | None = None,
    msg: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_values: dict[str, str] | None = None,
    open_quick_kit: bool = False,
    open_quick_roll: bool = False,
) -> dict[str, object]:
    parsed_type = _parse_body_technology(session_type)
    parsed_status = _parse_session_status(status)
    effective_kit_filter = kit_id.strip() or None

    sorted_sessions = select_sorted_sessions(
        dataset,
        query=query,
        session_type=parsed_type,
        status=parsed_status,
        kit_id=effective_kit_filter,
        include_archived=include_archived,
    )
    session_items = _build_session_items(dataset, sorted_sessions)
    in_progress_items = tuple(
        item for item in session_items if item.session.status is SessionStatus.IN_PROGRESS
    )
    other_items = tuple(
        item for item in session_items if item.session.status is not SessionStatus.IN_PROGRESS
    )

    active_bodies: tuple[CameraBody, ...] = tuple(
        body for body in dataset.camera_bodies if body.status is RecordStatus.ACTIVE
    )
    active_lenses: tuple[Lens, ...] = tuple(
        lens for lens in dataset.lenses if lens.status is RecordStatus.ACTIVE
    )
    active_accessories: tuple[Accessory, ...] = tuple(
        acc for acc in dataset.accessories if acc.status is RecordStatus.ACTIVE
    )
    active_film_stocks: tuple[FilmStock, ...] = tuple(
        stock for stock in dataset.film_stocks if stock.status is RecordStatus.ACTIVE
    )
    analog_formats: tuple[NegativeFormat, ...] = tuple(
        fmt
        for fmt in dataset.negative_formats
        if fmt.status is RecordStatus.ACTIVE and fmt.category is not FormatCategory.DIGITAL
    )

    start_fields = _build_start_fields_context(
        dataset,
        selected_kit_id=selected_kit_id,
        selected_roll_id=selected_roll_id,
    )

    context: dict[str, object] = {
        "active_nav": "sessions",
        "session_items": session_items,
        "in_progress_items": in_progress_items,
        "other_items": other_items,
        "all_kits": dataset.kits,
        "active_bodies": active_bodies,
        "active_lenses": active_lenses,
        "active_accessories": active_accessories,
        "active_film_stocks": active_film_stocks,
        "analog_formats": analog_formats,
        "body_technologies": tuple(BodyTechnology),
        "session_statuses": tuple(SessionStatus),
        "query": query,
        "session_type": session_type,
        "status": status,
        "kit_id": kit_id,
        "include_archived": include_archived,
        "msg": msg,
        "error_message": error_message,
        "error_details": error_details,
        "form_values": form_values or {},
        "open_quick_kit": open_quick_kit,
        "open_quick_roll": open_quick_roll,
    }
    context.update(start_fields)
    return context


@router.get("/", response_class=HTMLResponse)
@router.get("/sesiones", response_class=HTMLResponse)
def list_sessions_page(
    request: Request,
    query: str = "",
    session_type: str = "",
    status: str = "",
    kit_id: str = "",
    include_archived: bool = False,
    selected_kit_id: str | None = None,
    selected_roll_id: str | None = None,
    msg: str | None = None,
) -> HTMLResponse:
    """Renderiza la vista principal de Sesiones Fotográficas o su fragmento HTMX.

    Prioriza sesiones ``En curso``, muestra ``Finalizadas`` en orden descendente
    y oculta ``Archivadas`` por defecto.

    See: REQ-025 (AC-025.1), REQ-033 (AC-033.1)
    """
    deps = get_app_dependencies(request)
    dataset = deps.repository.load_dataset()
    context = _build_sessions_page_context(
        dataset,
        query=query,
        session_type=session_type,
        status=status,
        kit_id=kit_id,
        include_archived=include_archived,
        selected_kit_id=selected_kit_id,
        selected_roll_id=selected_roll_id,
        msg=msg,
    )
    hx_partial = (
        "sessions_list" if request.headers.get("HX-Request") == "true" else None
    )
    return render_page(request, "sessions.html", context, deps, hx_partial=hx_partial)


@router.get("/sesiones/modal-inicio", response_class=HTMLResponse)
def start_session_modal_fields(
    request: Request,
    kit_id: str = "",
    selected_roll_id: str = "",
) -> HTMLResponse:
    """Retorna el fragmento HTMX con los campos dinámicos al cambiar el Kit seleccionado.

    Omite por completo la selección de película cuando el Kit pertenece a un
    cuerpo ``Digital`` (``INV-06``).

    See: REQ-026 (AC-026.1), REQ-027 (AC-027.1), INV-06
    """
    deps = get_app_dependencies(request)
    dataset = deps.repository.load_dataset()
    context = _build_start_fields_context(
        dataset,
        selected_kit_id=kit_id or None,
        selected_roll_id=selected_roll_id or None,
    )
    return render_page(
        request,
        "sessions.html",
        context,
        deps,
        hx_partial="start_session_fields",
    )


@router.post("/sesiones", response_model=None)
def start_session_submit(
    request: Request,
    title: Annotated[str, Form()] = "",
    kit_id: Annotated[str, Form()] = "",
    film_roll_id: Annotated[str, Form()] = "",
    frame_format_id: Annotated[str, Form()] = "",
    location: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
    override_expected_exposures: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Inicia una nueva sesión fotográfica analógica o digital y redirige al detalle.

    See: REQ-026..REQ-028 (AC-026.1..AC-028.1), INV-02, INV-03, INV-06
    """
    deps = get_app_dependencies(request)
    try:
        parsed_override = _parse_optional_positive_int(
            override_expected_exposures,
            "Exposiciones esperadas (opcional)",
        )
        session = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title=title,
                kit_id=kit_id,
                film_roll_id=film_roll_id.strip() or None,
                frame_format_id=frame_format_id.strip() or None,
                location=location,
                notes=notes,
                override_expected_exposures=parsed_override,
            ),
        )
    except (DomainError, ValueError) as exc:
        dataset = deps.repository.load_dataset()
        error_details = exc.details if isinstance(exc, DomainError) and exc.details else None
        context = _build_sessions_page_context(
            dataset,
            selected_kit_id=kit_id or None,
            selected_roll_id=film_roll_id or None,
            error_message=str(exc),
            error_details=error_details,
            form_values={
                "title": title,
                "location": location,
                "notes": notes,
                "override_expected_exposures": override_expected_exposures,
            },
        )
        return render_page(request, "sessions.html", context, deps, status_code=422)

    return RedirectResponse(url=f"/sesiones/{session.id}", status_code=303)


@router.post("/sesiones/{session_id}/archivar", response_model=None)
def archive_session_submit(
    request: Request,
    session_id: EntityId,
    archived: Annotated[str, Form()] = "true",
) -> HTMLResponse | RedirectResponse:
    """Archiva una sesión ``Finalizada`` o restaura una ``Archivada`` sin borrarla.

    See: REQ-033 (AC-033.1), INV-07
    """
    deps = get_app_dependencies(request)
    should_archive = _parse_bool_flag(archived)
    try:
        set_photo_session_archive_use_case(deps, session_id=session_id, archived=should_archive)
    except (DomainError, ValueError) as exc:
        dataset = deps.repository.load_dataset()
        error_details = exc.details if isinstance(exc, DomainError) and exc.details else None
        context = _build_sessions_page_context(
            dataset,
            error_message=str(exc),
            error_details=error_details,
        )
        return render_page(request, "sessions.html", context, deps, status_code=422)

    message = (
        "Sesión archivada correctamente."
        if should_archive
        else "Sesión restaurada correctamente."
    )
    return RedirectResponse(url=f"/?msg={quote_plus(message)}", status_code=303)


@router.post("/sesiones/kit-rapido", response_model=None)
def quick_kit_submit(
    request: Request,
    name: Annotated[str, Form()] = "",
    body_id: Annotated[str, Form()] = "",
    default_lens_id: Annotated[str, Form()] = "",
    additional_lens_ids: Annotated[list[str] | None, Form()] = None,
    accessory_ids: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un Kit al vuelo aplicando validación estricta ``INV-04`` y lo preselecciona.

    See: REQ-018 (AC-018.1), INV-04
    """
    deps = get_app_dependencies(request)
    cleaned_additional = tuple(
        item.strip() for item in (additional_lens_ids or []) if item.strip()
    )
    cleaned_accessories = tuple(
        item.strip() for item in (accessory_ids or []) if item.strip()
    )
    try:
        kit = save_kit(
            deps,
            KitInput(
                name=name,
                body_id=body_id.strip(),
                default_lens_id=default_lens_id.strip() or None,
                additional_lens_ids=cleaned_additional,
                accessory_ids=cleaned_accessories,
                notes=notes,
            ),
        )
    except (DomainError, ValueError) as exc:
        dataset = deps.repository.load_dataset()
        error_details = exc.details if isinstance(exc, DomainError) and exc.details else None
        context = _build_sessions_page_context(
            dataset,
            error_message=str(exc),
            error_details=error_details,
            open_quick_kit=True,
        )
        return render_page(request, "sessions.html", context, deps, status_code=422)

    message = quote_plus(f"Kit «{kit.name}» creado y preseleccionado.")
    return RedirectResponse(
        url=f"/?selected_kit_id={quote_plus(kit.id)}&msg={message}",
        status_code=303,
    )


@router.post("/sesiones/rollo-rapido", response_model=None)
def quick_roll_submit(
    request: Request,
    film_stock_id: Annotated[str, Form()] = "",
    format_id: Annotated[str, Form()] = "",
    expected_exposures: Annotated[str, Form()] = "36",
    planned_effective_iso: Annotated[str, Form()] = "400",
    holder_label: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
    selected_kit_id: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un Rollo o Placa/Chasis al vuelo y lo preselecciona para iniciar sesión.

    See: REQ-019, REQ-020, INV-01, INV-03
    """
    deps = get_app_dependencies(request)
    try:
        parsed_exposures = _parse_required_positive_int(
            expected_exposures,
            "Exposiciones esperadas",
        )
        parsed_iso = _parse_required_positive_int(
            planned_effective_iso,
            "ISO efectivo planificado",
        )
        roll = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id=film_stock_id.strip(),
                format_id=format_id.strip(),
                expected_exposures=parsed_exposures,
                planned_effective_iso=parsed_iso,
                holder_label=holder_label,
                notes=notes,
            ),
        )
    except (DomainError, ValueError) as exc:
        dataset = deps.repository.load_dataset()
        error_details = exc.details if isinstance(exc, DomainError) and exc.details else None
        context = _build_sessions_page_context(
            dataset,
            selected_kit_id=selected_kit_id.strip() or None,
            error_message=str(exc),
            error_details=error_details,
            open_quick_roll=True,
        )
        return render_page(request, "sessions.html", context, deps, status_code=422)

    kit_query = (
        f"selected_kit_id={quote_plus(selected_kit_id.strip())}&"
        if selected_kit_id.strip()
        else ""
    )
    message = quote_plus(f"Rollo/placa {roll.code} creado y preseleccionado.")
    return RedirectResponse(
        url=f"/?{kit_query}selected_roll_id={quote_plus(roll.id)}&msg={message}",
        status_code=303,
    )
