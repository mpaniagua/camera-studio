"""Router REST para sesiones de revelado casero y temporizador determinista.

Expone endpoints síncronos bajo ``/api/v1/developing`` delegando toda la
lógica de dominio a ``dev_session_use_cases``, ``selectors`` y
``timer_engine.compute_timer_snapshot``. Prohibido exponer rutas ``DELETE``
(``INV-07``) o ejecutar consultas SQL directas.

See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-07, INV-08, NFR-003
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    DevSessionCompleteRequest,
    DevSessionCreateRequest,
    DevSessionDetailResponse,
    DevSessionResponse,
    FilmRollResponse,
    TimerSnapshotResponse,
)
from camera_studio.application.dev_session_use_cases import (
    advance_dev_timer_step_use_case,
    complete_dev_session_use_case,
    create_dev_session_use_case,
    pause_dev_timer_use_case,
    resume_dev_timer_use_case,
    skip_dev_timer_step_use_case,
    start_dev_timer_use_case,
)
from camera_studio.application.selectors import (
    select_active_dev_session,
    select_pending_dev_rolls,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.dev_session_rules import (
    CreateDevSessionInput,
    DevSessionStepInput,
)
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.timer_engine import compute_timer_snapshot
from camera_studio.domain.types import (
    AgitationConfig,
    DevRecordMode,
    DevSession,
    EntityId,
    TimerSnapshot,
)

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]

router = APIRouter(prefix="/api/v1/developing", tags=["Revelado Casero"])


def _to_detail_response(
    session: DevSession,
    snapshot: TimerSnapshot | None,
) -> DevSessionDetailResponse:
    """Construye la respuesta detallada combinando sesión e instantánea opcional."""
    return DevSessionDetailResponse(
        session=DevSessionResponse.model_validate(session),
        timer_snapshot=(
            TimerSnapshotResponse.model_validate(snapshot)
            if snapshot is not None
            else None
        ),
    )


def _build_detail_with_clock(
    session: DevSession,
    deps: AppDependencies,
) -> DevSessionDetailResponse:
    """Calcula la instantánea del temporizador cuando aplica y retorna el detalle."""
    snapshot: TimerSnapshot | None = None
    if session.mode is DevRecordMode.TIMER and session.timer_state is not None:
        snapshot = compute_timer_snapshot(session, deps.clock.now_ms())
    return _to_detail_response(session, snapshot)


def _to_create_input(payload: DevSessionCreateRequest) -> CreateDevSessionInput:
    """Mapea el esquema HTTP ``DevSessionCreateRequest`` al input puro de dominio."""
    steps = tuple(
        DevSessionStepInput(
            name=step.name,
            planned_duration_seconds=step.planned_duration_seconds,
            agitation_notes=step.agitation_notes,
            agitation_config=(
                AgitationConfig(
                    initial_seconds=step.agitation_config.initial_seconds,
                    interval_seconds=step.agitation_config.interval_seconds,
                    duration_seconds=step.agitation_config.duration_seconds,
                )
                if step.agitation_config is not None
                else None
            ),
            actual_duration_seconds=step.actual_duration_seconds,
            id=step.id,
        )
        for step in payload.steps
    )
    return CreateDevSessionInput(
        mode=payload.mode,
        film_roll_ids=tuple(payload.film_roll_ids),
        process_id=payload.process_id,
        formula_id=payload.formula_id,
        dilution=payload.dilution,
        actual_temp_c=payload.actual_temp_c,
        push_pull_stops=payload.push_pull_stops,
        chemistry_prep_notes=payload.chemistry_prep_notes,
        cross_process_confirmed=payload.cross_process_confirmed,
        steps=steps,
        result_notes=payload.result_notes,
    )


@router.get("/pending-rolls", response_model=list[FilmRollResponse])
def list_pending_rolls(deps: Deps) -> list[FilmRollResponse]:
    """Lista rollos y placas expuestos pendientes de entrar a revelado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    dataset = deps.repository.load_dataset()
    rolls = select_pending_dev_rolls(dataset)
    return [FilmRollResponse.model_validate(roll) for roll in rolls]


@router.get("/sessions", response_model=list[DevSessionResponse])
def list_dev_sessions(deps: Deps) -> list[DevSessionResponse]:
    """Lista las sesiones de revelado ordenadas por ``started_at`` descendente.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    dataset = deps.repository.load_dataset()
    ordered = sorted(dataset.dev_sessions, key=lambda item: item.started_at, reverse=True)
    return [DevSessionResponse.model_validate(item) for item in ordered]


@router.get("/active", response_model=DevSessionDetailResponse | None)
def get_active_dev_session(deps: Deps) -> DevSessionDetailResponse | None:
    """Devuelve la sesión de revelado activa con la instantánea de su temporizador.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    dataset = deps.repository.load_dataset()
    session = select_active_dev_session(dataset)
    if session is None:
        return None
    return _build_detail_with_clock(session, deps)


@router.post(
    "/sessions",
    response_model=DevSessionDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_dev_session(
    payload: DevSessionCreateRequest,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Crea una sesión de revelado en modo Temporizador o Manual.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session = create_dev_session_use_case(deps, _to_create_input(payload))
    return _build_detail_with_clock(session, deps)


@router.get("/sessions/{dev_session_id}", response_model=DevSessionDetailResponse)
def get_dev_session_detail(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Devuelve el detalle de una sesión de revelado por su identificador.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    dataset = deps.repository.load_dataset()
    session = next((item for item in dataset.dev_sessions if item.id == dev_session_id), None)
    if session is None:
        raise EntityNotFoundError("la sesión de revelado", dev_session_id)
    return _build_detail_with_clock(session, deps)


@router.post(
    "/sessions/{dev_session_id}/timer/start",
    response_model=DevSessionDetailResponse,
)
def start_dev_timer(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Inicia el temporizador determinista de la sesión de revelado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session, snapshot = start_dev_timer_use_case(deps, dev_session_id)
    return _to_detail_response(session, snapshot)


@router.post(
    "/sessions/{dev_session_id}/timer/pause",
    response_model=DevSessionDetailResponse,
)
def pause_dev_timer(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Pausa el temporizador determinista acumulando el tiempo transcurrido.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session, snapshot = pause_dev_timer_use_case(deps, dev_session_id)
    return _to_detail_response(session, snapshot)


@router.post(
    "/sessions/{dev_session_id}/timer/resume",
    response_model=DevSessionDetailResponse,
)
def resume_dev_timer(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Reanuda el temporizador determinista desde el tiempo acumulado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session, snapshot = resume_dev_timer_use_case(deps, dev_session_id)
    return _to_detail_response(session, snapshot)


@router.post(
    "/sessions/{dev_session_id}/timer/advance",
    response_model=DevSessionDetailResponse,
)
def advance_dev_timer(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Completa el paso activo del temporizador y avanza al siguiente paso.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session, snapshot = advance_dev_timer_step_use_case(deps, dev_session_id)
    return _to_detail_response(session, snapshot)


@router.post(
    "/sessions/{dev_session_id}/timer/skip",
    response_model=DevSessionDetailResponse,
)
def skip_dev_timer(
    dev_session_id: EntityId,
    deps: Deps,
) -> DevSessionDetailResponse:
    """Salta el paso activo del temporizador y avanza al siguiente paso.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    session, snapshot = skip_dev_timer_step_use_case(deps, dev_session_id)
    return _to_detail_response(session, snapshot)


@router.post(
    "/sessions/{dev_session_id}/complete",
    response_model=DevSessionResponse,
)
def complete_dev_session(
    dev_session_id: EntityId,
    deps: Deps,
    payload: DevSessionCompleteRequest | None = None,
) -> DevSessionResponse:
    """Completa una sesión de revelado y marca todos sus rollos/placas como Revelado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08
    """
    result_notes = payload.result_notes if payload is not None else ""
    session = complete_dev_session_use_case(
        deps,
        dev_session_id,
        result_notes=result_notes,
    )
    return DevSessionResponse.model_validate(session)
