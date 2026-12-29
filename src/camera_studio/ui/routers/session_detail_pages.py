"""Router SSR para el detalle operativo de sesiones fotográficas y exposiciones.

Gestiona la visualización de una sesión analógica o digital, el registro rápido
de exposiciones con herencia de lente del Kit (``INV-05``) y control de tope
en placas de Gran Formato (``INV-03``), la edición, la anulación sin borrado
físico ni renumeración (``INV-07``) y el cierre de la sesión.

See: REQ-029..REQ-032 (AC-029.1..AC-032.2), INV-03, INV-05, INV-07, NFR-004, NFR-008
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.selectors import select_session_exposures
from camera_studio.application.services import AppDependencies
from camera_studio.application.session_use_cases import (
    add_exposure_use_case,
    annul_exposure_use_case,
    finish_photo_session_use_case,
    update_exposure_use_case,
)
from camera_studio.domain.errors import DomainError
from camera_studio.domain.kit_rules import get_kit_lens_ids
from camera_studio.domain.session_rules import CreateExposureInput, UpdateExposureInput
from camera_studio.domain.types import (
    BodyTechnology,
    CameraBody,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmStock,
    Kit,
    Lens,
    NegativeFormat,
    PhotoSession,
    SessionStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Detalle Sesión"])


def _parse_positive_iso(raw_value: str) -> int:
    cleaned = raw_value.strip()
    if not cleaned:
        raise ValueError("El ISO efectivo es obligatorio.")
    try:
        iso_value = int(cleaned)
    except ValueError as exc:
        raise ValueError("El ISO efectivo debe ser un número entero positivo.") from exc
    if iso_value <= 0:
        raise ValueError("El ISO efectivo debe ser un número entero positivo.")
    return iso_value


def _format_lens_label(lens: Lens) -> str:
    focal = (
        f"{lens.focal_length_min_mm:g}mm"
        if lens.focal_length_min_mm == lens.focal_length_max_mm
        else f"{lens.focal_length_min_mm:g}-{lens.focal_length_max_mm:g}mm"
    )
    return f"{lens.brand} {lens.model} ({focal} f/{lens.max_aperture:g})"


def _build_session_context(
    deps: AppDependencies,
    session_id: str,
    *,
    edit_exp_id: str | None = None,
    msg: str | None = None,
    warn: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_values: dict[str, str] | None = None,
) -> tuple[dict[str, object], bool]:
    dataset = deps.repository.load_dataset()
    session: PhotoSession | None = next(
        (item for item in dataset.photo_sessions if item.id == session_id),
        None,
    )
    if session is None:
        return (
            {
                "active_nav": "sessions",
                "not_found": True,
                "session": None,
                "error_message": (
                    error_message or f"No se encontró la sesión fotográfica '{session_id}'."
                ),
                "error_details": error_details,
            },
            False,
        )

    kit: Kit | None = next((item for item in dataset.kits if item.id == session.kit_id), None)
    body: CameraBody | None = next(
        (item for item in dataset.camera_bodies if item.id == session.body_id),
        None,
    )
    roll: FilmRoll | None = (
        next((item for item in dataset.film_rolls if item.id == session.film_roll_id), None)
        if session.film_roll_id is not None
        else None
    )
    film_stock: FilmStock | None = (
        next((item for item in dataset.film_stocks if item.id == roll.film_stock_id), None)
        if roll is not None
        else None
    )
    frame_format: NegativeFormat | None = (
        next(
            (item for item in dataset.negative_formats if item.id == session.frame_format_id),
            None,
        )
        if session.frame_format_id is not None
        else None
    )

    lenses_by_id = {item.id: item for item in dataset.lenses}
    kit_lenses: list[Lens] = []
    if kit is not None:
        for lens_id in get_kit_lens_ids(kit):
            lens = lenses_by_id.get(lens_id)
            if lens is not None:
                kit_lenses.append(lens)

    lens_labels: dict[str, str] = {
        lens_id: _format_lens_label(lens) for lens_id, lens in lenses_by_id.items()
    }
    kit_lens_options: list[dict[str, object]] = [
        {
            "id": lens.id,
            "label": _format_lens_label(lens),
            "is_default": kit is not None and lens.id == kit.default_lens_id,
        }
        for lens in kit_lenses
    ]

    exposures_view = select_session_exposures(dataset, session.id)
    exposures: tuple[Exposure, ...] = exposures_view.exposures

    if roll is not None:
        default_iso = roll.planned_effective_iso
    elif exposures:
        default_iso = exposures[-1].effective_iso
    else:
        default_iso = 400

    plate_limit_reached = bool(
        roll is not None
        and roll.modality is FilmModality.SHEET_HOLDER
        and exposures_view.active_count >= 1
    )
    roll_over_capacity = bool(
        roll is not None
        and roll.modality is FilmModality.ROLL
        and exposures_view.active_count >= roll.expected_exposures
    )

    warning_message: str | None = None
    if roll_over_capacity and roll is not None:
        warning_message = (
            f"Este rollo alcanzó o superó las {roll.expected_exposures} exposiciones "
            f"esperadas ({exposures_view.active_count} activas). Puedes seguir registrando "
            f"tomas adicionales si aún queda película."
        )
    elif warn:
        warning_message = (
            "Se alcanzó o superó la cantidad esperada de exposiciones del rollo."
            if warn == "1"
            else warn
        )

    is_in_progress = session.status is SessionStatus.IN_PROGRESS
    can_edit_exposures = session.status in (SessionStatus.IN_PROGRESS, SessionStatus.FINISHED)
    is_interchangeable_lens = bool(body is not None and body.interchangeable_lens)
    is_analog = session.type is BodyTechnology.ANALOG

    context: dict[str, object] = {
        "active_nav": "sessions",
        "not_found": False,
        "session": session,
        "kit": kit,
        "body": body,
        "roll": roll,
        "film_stock": film_stock,
        "frame_format": frame_format,
        "kit_lenses": kit_lenses,
        "kit_lens_options": kit_lens_options,
        "lens_labels": lens_labels,
        "default_lens_id": kit.default_lens_id if kit is not None else None,
        "default_iso": default_iso,
        "exposures": exposures,
        "active_count": exposures_view.active_count,
        "annulled_count": exposures_view.annulled_count,
        "plate_limit_reached": plate_limit_reached,
        "roll_over_capacity": roll_over_capacity,
        "is_in_progress": is_in_progress,
        "can_edit_exposures": can_edit_exposures,
        "is_interchangeable_lens": is_interchangeable_lens,
        "is_analog": is_analog,
        "status_active_value": ExposureStatus.ACTIVE.value,
        "status_annulled_value": ExposureStatus.ANNULLED.value,
        "edit_exp_id": edit_exp_id,
        "success_message": msg,
        "warning_message": warning_message,
        "error_message": error_message,
        "error_details": error_details,
        "form_values": form_values or {},
    }
    return context, True


def _is_htmx(request: Request) -> bool:
    return request.headers.get("HX-Request") == "true"


def _render_detail(
    request: Request,
    deps: AppDependencies,
    session_id: str,
    *,
    status_code: int = 200,
    hx_partial: str | None = None,
    edit_exp_id: str | None = None,
    msg: str | None = None,
    warn: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_values: dict[str, str] | None = None,
) -> HTMLResponse:
    context, found = _build_session_context(
        deps,
        session_id,
        edit_exp_id=edit_exp_id,
        msg=msg,
        warn=warn,
        error_message=error_message,
        error_details=error_details,
        form_values=form_values,
    )
    resolved_status = status_code if found else 404
    return render_page(
        request,
        "session_detail.html",
        context,
        deps,
        status_code=resolved_status,
        hx_partial=hx_partial,
    )


def _redirect_to_detail(
    session_id: str,
    *,
    msg: str | None = None,
    warn: str | None = None,
) -> RedirectResponse:
    params: list[str] = []
    if msg:
        params.append(f"msg={quote(msg)}")
    if warn:
        params.append(f"warn={quote(warn)}")
    query = f"?{'&'.join(params)}" if params else ""
    return RedirectResponse(url=f"/sesiones/{session_id}{query}", status_code=303)


@router.get("/sesiones/{session_id}", response_class=HTMLResponse)
def session_detail_page(
    request: Request,
    session_id: str,
    edit_exp_id: str | None = None,
    msg: str | None = None,
    warn: str | None = None,
) -> HTMLResponse:
    """Renderiza el detalle de una sesión fotográfica y su bitácora de exposiciones.

    Devuelve ``404`` en HTML si la sesión no existe. Calcula ISO efectivo por
    defecto, lentes estrictamente del Kit y banderas ``plate_limit_reached`` y
    ``roll_over_capacity``.

    See: REQ-029..REQ-032 (AC-029.1..AC-032.2), INV-03, INV-05, INV-07, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    return _render_detail(
        request,
        deps,
        session_id,
        edit_exp_id=edit_exp_id,
        msg=msg,
        warn=warn,
    )


@router.post("/sesiones/{session_id}/exposiciones", response_class=HTMLResponse)
def add_exposure_action(
    request: Request,
    session_id: str,
    effective_iso: Annotated[str, Form()] = "",
    lens_id: Annotated[str | None, Form()] = None,
    shutter_speed: Annotated[str, Form()] = "",
    aperture: Annotated[str, Form()] = "",
    exposure_compensation: Annotated[str, Form()] = "",
    filter_text: Annotated[str, Form(alias="filter")] = "",
    notes: Annotated[str, Form()] = "",
) -> Response:
    """Registra una nueva exposición en una sesión ``En curso``.

    Ante advertencia suave de capacidad en ``Rollo`` (``exceeded_expected_warning``)
    permite el registro y notifica mediante ``warning_banner`` o ``?warn=1``.
    Ante ``DomainError`` o ``ValueError`` renderiza ``error_banner`` sin perder
    los datos enviados.

    See: REQ-029..REQ-030 (AC-029.1..AC-030.3), INV-03, INV-05, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    normalized_lens_id = lens_id.strip() or None if lens_id is not None else None
    form_values: dict[str, str] = {
        "lens_id": normalized_lens_id or "",
        "effective_iso": effective_iso.strip(),
        "shutter_speed": shutter_speed.strip(),
        "aperture": aperture.strip(),
        "exposure_compensation": exposure_compensation.strip(),
        "filter": filter_text.strip(),
        "notes": notes.strip(),
    }
    hx_partial = "exposures_section" if _is_htmx(request) else None

    try:
        iso_value = _parse_positive_iso(effective_iso)
        exposure, exceeded_warning = add_exposure_use_case(
            deps,
            session_id,
            CreateExposureInput(
                lens_id=normalized_lens_id,
                effective_iso=iso_value,
                shutter_speed=shutter_speed,
                aperture=aperture,
                exposure_compensation=exposure_compensation,
                filter=filter_text,
                notes=notes,
            ),
        )
    except ValueError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=422,
            hx_partial=hx_partial,
            error_message=str(exc),
            form_values=form_values,
        )
    except DomainError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=map_domain_error_to_http_status(exc),
            hx_partial=hx_partial,
            error_message=exc.message,
            error_details=exc.details or None,
            form_values=form_values,
        )

    msg = f"Exposición #{exposure.frame_number} registrada correctamente."
    warn = "1" if exceeded_warning else None
    if _is_htmx(request):
        return _render_detail(
            request,
            deps,
            session_id,
            hx_partial="exposures_section",
            msg=msg,
            warn=warn,
        )
    return _redirect_to_detail(session_id, msg=msg, warn=warn)


@router.post(
    "/sesiones/{session_id}/exposiciones/{exp_id}/editar",
    response_class=HTMLResponse,
)
def edit_exposure_action(
    request: Request,
    session_id: str,
    exp_id: str,
    effective_iso: Annotated[str, Form()] = "",
    lens_id: Annotated[str | None, Form()] = None,
    shutter_speed: Annotated[str, Form()] = "",
    aperture: Annotated[str, Form()] = "",
    exposure_compensation: Annotated[str, Form()] = "",
    filter_text: Annotated[str, Form(alias="filter")] = "",
    notes: Annotated[str, Form()] = "",
) -> Response:
    """Edita los metadatos de una exposición existente en sesión ``En curso`` o ``Finalizada``.

    See: REQ-031 (AC-031.1), INV-05, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    normalized_lens_id = lens_id.strip() or None if lens_id is not None else None
    hx_partial = "exposures_section" if _is_htmx(request) else None

    try:
        iso_value = _parse_positive_iso(effective_iso)
        updated = update_exposure_use_case(
            deps,
            session_id,
            exp_id,
            UpdateExposureInput(
                lens_id=normalized_lens_id,
                effective_iso=iso_value,
                shutter_speed=shutter_speed,
                aperture=aperture,
                exposure_compensation=exposure_compensation,
                filter=filter_text,
                notes=notes,
            ),
        )
    except ValueError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=422,
            hx_partial=hx_partial,
            edit_exp_id=exp_id,
            error_message=str(exc),
        )
    except DomainError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=map_domain_error_to_http_status(exc),
            hx_partial=hx_partial,
            edit_exp_id=exp_id,
            error_message=exc.message,
            error_details=exc.details or None,
        )

    msg = f"Exposición #{updated.frame_number} actualizada."
    if _is_htmx(request):
        return _render_detail(
            request,
            deps,
            session_id,
            hx_partial="exposures_section",
            msg=msg,
        )
    return _redirect_to_detail(session_id, msg=msg)


@router.post(
    "/sesiones/{session_id}/exposiciones/{exp_id}/anular",
    response_class=HTMLResponse,
)
def annul_exposure_action(
    request: Request,
    session_id: str,
    exp_id: str,
) -> Response:
    """Anula una exposición sin borrarla físicamente ni renumerar las demás.

    See: REQ-031 (AC-031.1, AC-031.2), INV-07, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    hx_partial = "exposures_section" if _is_htmx(request) else None

    try:
        annulled = annul_exposure_use_case(deps, session_id, exp_id)
    except DomainError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=map_domain_error_to_http_status(exc),
            hx_partial=hx_partial,
            error_message=exc.message,
            error_details=exc.details or None,
        )

    msg = f"Exposición #{annulled.frame_number} marcada como Anulada sin renumerar."
    if _is_htmx(request):
        return _render_detail(
            request,
            deps,
            session_id,
            hx_partial="exposures_section",
            msg=msg,
        )
    return _redirect_to_detail(session_id, msg=msg)


@router.post("/sesiones/{session_id}/finalizar", response_class=HTMLResponse)
def finish_session_action(
    request: Request,
    session_id: str,
) -> Response:
    """Finaliza una sesión ``En curso`` incluso con ``0`` exposiciones.

    En sesiones analógicas transiciona atómicamente el rollo o placa vinculado
    a ``Expuesto (Por revelar)``.

    See: REQ-032 (AC-032.1, AC-032.2), INV-02, NFR-004, NFR-008
    """
    deps = get_app_dependencies(request)
    try:
        finished = finish_photo_session_use_case(deps, session_id)
    except DomainError as exc:
        return _render_detail(
            request,
            deps,
            session_id,
            status_code=map_domain_error_to_http_status(exc),
            error_message=exc.message,
            error_details=exc.details or None,
        )

    msg = (
        f"Sesión '{finished.title}' finalizada."
        if finished.type is BodyTechnology.DIGITAL
        else (
            f"Sesión '{finished.title}' finalizada. "
            "Rollo/placa marcado como Expuesto (Por revelar)."
        )
    )
    return _redirect_to_detail(session_id, msg=msg)
