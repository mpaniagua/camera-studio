"""Vistas SSR y controles HTMX del temporizador interactivo de cuarto oscuro.

Expone la pantalla de ejecución y recuperación del temporizador determinista
de revelado casero, delegando toda transición de estado en los casos de uso
de aplicación y persistiendo cada cambio en SQLite antes de re-renderizar.

See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
    INV-08, NFR-003, NFR-004, NFR-008
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Final
from urllib.parse import quote

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.dev_session_use_cases import (
    advance_dev_timer_step_use_case,
    complete_dev_session_use_case,
    pause_dev_timer_use_case,
    resume_dev_timer_use_case,
    skip_dev_timer_step_use_case,
    start_dev_timer_use_case,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import DomainError, EntityNotFoundError
from camera_studio.domain.timer_engine import compute_timer_snapshot
from camera_studio.domain.types import (
    CameraStudioDataset,
    DevRecordMode,
    DevSession,
    DevSessionStep,
    FilmRoll,
    TimerSnapshot,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Temporizador Revelado"])

_TIMER_TEMPLATE: Final[str] = "dev_timer.html"
_TimerUseCase = Callable[[AppDependencies, str], tuple[DevSession, TimerSnapshot]]
_Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


def _find_dev_session_or_404(
    dataset: CameraStudioDataset,
    dev_session_id: str,
) -> DevSession:
    """Busca una sesión de revelado por ID o lanza HTTP 404 si no existe."""
    session = next(
        (item for item in dataset.dev_sessions if item.id == dev_session_id),
        None,
    )
    if session is None:
        raise HTTPException(
            status_code=404,
            detail=f"No se encontró la sesión de revelado '{dev_session_id}'.",
        )
    return session


def _build_timer_context(
    dataset: CameraStudioDataset,
    session: DevSession,
    server_now_ms: int,
    *,
    success_message: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
) -> dict[str, object]:
    """Construye el contexto completo requerido por ``dev_timer.html``."""
    process = next(
        (item for item in dataset.dev_processes if item.id == session.process_id),
        None,
    )
    formula = next(
        (item for item in dataset.dev_formulas if item.id == session.formula_id),
        None,
    )
    rolls_by_id: dict[str, FilmRoll] = {roll.id: roll for roll in dataset.film_rolls}
    included_rolls: tuple[FilmRoll, ...] = tuple(
        rolls_by_id[roll_id]
        for roll_id in session.film_roll_ids
        if roll_id in rolls_by_id
    )
    stocks_by_id: dict[str, str] = {
        stock.id: stock.name for stock in dataset.film_stocks
    }

    snapshot: TimerSnapshot | None = None
    active_step: DevSessionStep | None = None
    if (
        session.mode == DevRecordMode.TIMER
        and session.timer_state is not None
    ):
        snapshot = compute_timer_snapshot(session, server_now_ms)
        if 0 <= snapshot.active_step_index < len(session.steps):
            active_step = session.steps[snapshot.active_step_index]

    return {
        "active_nav": "developing",
        "dev_session": session,
        "process": process,
        "formula": formula,
        "included_rolls": included_rolls,
        "stocks_by_id": stocks_by_id,
        "snapshot": snapshot,
        "active_step": active_step,
        "server_now_ms": server_now_ms,
        "success_message": success_message,
        "error_message": error_message,
        "error_details": error_details,
    }


def _render_timer_page(
    request: Request,
    deps: AppDependencies,
    dev_session_id: str,
    *,
    hx_partial: str | None = None,
    status_code: int = 200,
    success_message: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
) -> HTMLResponse:
    """Carga datos frescos desde SQLite y renderiza ``dev_timer.html``."""
    dataset = deps.repository.load_dataset()
    session = _find_dev_session_or_404(dataset, dev_session_id)
    server_now_ms = deps.clock.now_ms()
    context = _build_timer_context(
        dataset,
        session,
        server_now_ms,
        success_message=success_message,
        error_message=error_message,
        error_details=error_details,
    )
    return render_page(
        request=request,
        template_name=_TIMER_TEMPLATE,
        context=context,
        deps=deps,
        status_code=status_code,
        hx_partial=hx_partial,
    )


def _handle_timer_action(
    request: Request,
    deps: AppDependencies,
    dev_session_id: str,
    use_case: _TimerUseCase,
) -> Response:
    """Ejecuta una transición del temporizador respondiendo con fragmento HTMX o 303."""
    is_htmx = request.headers.get("HX-Request") == "true"
    try:
        use_case(deps, dev_session_id)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    except DomainError as exc:
        return _render_timer_page(
            request,
            deps,
            dev_session_id,
            hx_partial="timer_panel" if is_htmx else None,
            status_code=200 if is_htmx else map_domain_error_to_http_status(exc),
            error_message=exc.message,
            error_details=exc.details or None,
        )

    if is_htmx:
        return _render_timer_page(
            request,
            deps,
            dev_session_id,
            hx_partial="timer_panel",
            status_code=200,
        )
    return RedirectResponse(
        url=f"/revelado/{dev_session_id}/temporizador",
        status_code=303,
    )


@router.get("/revelado/{dev_session_id}/temporizador", response_class=HTMLResponse)
def dev_timer_page(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
    msg: str | None = None,
) -> HTMLResponse:
    """Renderiza la pantalla de temporizador de cuarto oscuro de una sesión.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _render_timer_page(
        request,
        deps,
        dev_session_id,
        success_message=msg,
    )


@router.post("/revelado/{dev_session_id}/temporizador/start", response_model=None)
def dev_timer_start_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
) -> Response:
    """Inicia el temporizador de la sesión de revelado y persiste su estado.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _handle_timer_action(
        request,
        deps,
        dev_session_id,
        start_dev_timer_use_case,
    )


@router.post("/revelado/{dev_session_id}/temporizador/pause", response_model=None)
def dev_timer_pause_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
) -> Response:
    """Pausa el temporizador acumulando el tiempo real transcurrido en SQLite.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _handle_timer_action(
        request,
        deps,
        dev_session_id,
        pause_dev_timer_use_case,
    )


@router.post("/revelado/{dev_session_id}/temporizador/resume", response_model=None)
def dev_timer_resume_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
) -> Response:
    """Reanuda el temporizador desde la marca temporal actual sin perder progreso.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _handle_timer_action(
        request,
        deps,
        dev_session_id,
        resume_dev_timer_use_case,
    )


@router.post("/revelado/{dev_session_id}/temporizador/advance", response_model=None)
def dev_timer_advance_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
) -> Response:
    """Completa el paso activo del temporizador y avanza al siguiente paso.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _handle_timer_action(
        request,
        deps,
        dev_session_id,
        advance_dev_timer_step_use_case,
    )


@router.post("/revelado/{dev_session_id}/temporizador/skip", response_model=None)
def dev_timer_skip_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
) -> Response:
    """Marca el paso activo como saltado y avanza al siguiente paso.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    return _handle_timer_action(
        request,
        deps,
        dev_session_id,
        skip_dev_timer_step_use_case,
    )


@router.post("/revelado/{dev_session_id}/temporizador/complete", response_model=None)
def dev_timer_complete_action(
    request: Request,
    dev_session_id: str,
    deps: _Deps,
    result_notes: str = Form(""),
) -> Response:
    """Finaliza la sesión de revelado y transiciona todos los rollos a ``Revelado``.

    See: REQ-037..REQ-039, REQ-041 (AC-037.1..AC-039.1, AC-041.1),
        INV-08, NFR-003, NFR-004, NFR-008
    """
    is_htmx = request.headers.get("HX-Request") == "true"
    try:
        complete_dev_session_use_case(
            deps,
            dev_session_id,
            result_notes=result_notes,
        )
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    except DomainError as exc:
        return _render_timer_page(
            request,
            deps,
            dev_session_id,
            hx_partial="timer_panel" if is_htmx else None,
            status_code=200 if is_htmx else map_domain_error_to_http_status(exc),
            error_message=exc.message,
            error_details=exc.details or None,
        )

    message = quote(
        "Sesión de revelado completada. Todos los rollos o placas pasaron a Revelado."
    )
    return RedirectResponse(url=f"/revelado?msg={message}", status_code=303)
