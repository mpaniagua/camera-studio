"""Motor de plantillas Jinja2 y renderizado SSR con contexto global de revelado.

Configura los filtros de presentación temporal en español y provee el helper
``render_page`` que inyecta el estado de la cola de revelado pendiente, la
sesión de revelado activa y la instantánea del temporizador en cada vista.

See: REQ-037..REQ-039 (AC-037.2, AC-038.1, AC-039.1), NFR-001, NFR-003, NFR-008
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from fastapi import Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

from camera_studio.application.selectors import (
    select_active_dev_session,
    select_pending_dev_rolls,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.timer_engine import compute_timer_snapshot
from camera_studio.domain.types import DevRecordMode, TimerSnapshot

TEMPLATES_DIR = Path(__file__).resolve().parent / "templates"
templates = Jinja2Templates(directory=str(TEMPLATES_DIR))


def format_duration(seconds: int) -> str:
    """Formatea segundos enteros en ``MM:SS`` o ``HH:MM:SS`` si es ``>= 3600``.

    Acota valores negativos a ``00:00``.

    See: REQ-037..REQ-039 (AC-037.2, AC-038.1, AC-039.1), NFR-003, NFR-008
    """
    clamped = max(0, int(seconds))
    hours, remainder = divmod(clamped, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def format_duration_ms(ms: int) -> str:
    """Convierte milisegundos (redondeando a segundos) a ``MM:SS`` o ``HH:MM:SS``.

    Acota valores negativos a ``00:00``.

    See: REQ-037..REQ-039 (AC-037.2, AC-038.1, AC-039.1), NFR-003, NFR-008
    """
    clamped_ms = max(0, int(ms))
    seconds = round(clamped_ms / 1000)
    return format_duration(seconds)


def format_iso_date(iso_value: str | None) -> str:
    """Convierte un timestamp ISO 8601 UTC a ``YYYY-MM-DD HH:MM`` en hora local.

    Devuelve ``"—"`` si el valor es ``None`` o vacío, y retorna el texto
    original sin lanzar excepciones ante formatos inesperados.

    See: REQ-037..REQ-039 (AC-037.2, AC-038.1, AC-039.1), NFR-008, NFR-009
    """
    if iso_value is None:
        return "—"
    cleaned = iso_value.strip()
    if not cleaned:
        return "—"
    try:
        parsed = datetime.fromisoformat(cleaned)
    except ValueError:
        return cleaned
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone()
    return parsed.strftime("%Y-%m-%d %H:%M")


templates.env.filters["format_duration"] = format_duration
templates.env.filters["format_duration_ms"] = format_duration_ms
templates.env.filters["format_iso_date"] = format_iso_date


def render_page(
    request: Request,
    template_name: str,
    context: dict[str, object],
    deps: AppDependencies,
    *,
    status_code: int = 200,
    hx_partial: str | None = None,
) -> HTMLResponse:
    """Renderiza una plantilla Jinja2 inyectando el contexto global de Camera Studio.

    Agrega ``pending_dev_count``, ``active_dev_session``, ``active_dev_snapshot``,
    ``server_now_ms``, ``is_htmx`` y ``hx_partial`` respetando cualquier clave
    explícita suministrada en ``context``.

    See: REQ-037..REQ-039 (AC-037.2, AC-038.1, AC-039.1), NFR-001, NFR-003, NFR-008
    """
    dataset = deps.repository.load_dataset()
    pending_dev_count = len(select_pending_dev_rolls(dataset))
    active_dev_session = select_active_dev_session(dataset)
    server_now_ms = deps.clock.now_ms()

    active_dev_snapshot: TimerSnapshot | None = None
    if (
        active_dev_session is not None
        and active_dev_session.mode == DevRecordMode.TIMER
        and active_dev_session.timer_state is not None
    ):
        active_dev_snapshot = compute_timer_snapshot(active_dev_session, server_now_ms)

    is_htmx = request.headers.get("HX-Request") == "true"

    base_context: dict[str, object] = {
        "pending_dev_count": pending_dev_count,
        "active_dev_session": active_dev_session,
        "active_dev_snapshot": active_dev_snapshot,
        "server_now_ms": server_now_ms,
        "is_htmx": is_htmx,
        "hx_partial": hx_partial,
    }
    merged: dict[str, object] = {**base_context, **context}

    return templates.TemplateResponse(
        request=request,
        name=template_name,
        context=merged,
        status_code=status_code,
    )
