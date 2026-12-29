"""Casos de uso para sesiones de revelado casero y control del temporizador.

Orquesta las reglas puras de ``dev_session_rules.py`` y ``timer_engine.py``
sobre ``StorageRepositoryPort``, garantizando persistencia atómica SQLite
para tandas multi-formato, recuperación exacta del temporizador tras recarga o
reinicio y cierre atómico con transición de rollos/placas a ``Revelado``.

See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
"""

from __future__ import annotations

from collections.abc import Callable

from camera_studio.application.services import AppDependencies
from camera_studio.domain.dev_session_rules import (
    CreateDevSessionInput,
    complete_dev_session,
    create_dev_session,
)
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.timer_engine import (
    advance_dev_timer_step,
    compute_timer_snapshot,
    pause_dev_timer,
    resume_dev_timer,
    skip_dev_timer_step,
    start_dev_timer,
)
from camera_studio.domain.types import (
    CameraStudioDataset,
    DevSession,
    EntityId,
    IsoTimestamp,
    TimerSnapshot,
)
from camera_studio.infrastructure.ports import WriteBatch

_TimerTransitionFn = Callable[[DevSession, int, IsoTimestamp], DevSession]


def _find_dev_session(dataset: CameraStudioDataset, dev_session_id: EntityId) -> DevSession:
    """Obtiene una sesión de revelado por ID o lanza ``EntityNotFoundError``."""
    session = next((item for item in dataset.dev_sessions if item.id == dev_session_id), None)
    if session is None:
        raise EntityNotFoundError("la sesión de revelado", dev_session_id)
    return session


def _apply_timer_transition(
    deps: AppDependencies,
    dev_session_id: EntityId,
    transition: _TimerTransitionFn,
) -> tuple[DevSession, TimerSnapshot]:
    """Ejecuta una transición pura del temporizador, persiste y retorna instantánea."""
    dataset = deps.repository.load_dataset()
    session = _find_dev_session(dataset, dev_session_id)
    now_ms = deps.clock.now_ms()
    now_iso = deps.clock.now_iso()
    updated = transition(session, now_ms, now_iso)
    deps.repository.commit_batch(WriteBatch(dev_sessions=(updated,)))
    snapshot = compute_timer_snapshot(updated, now_ms)
    return updated, snapshot


def create_dev_session_use_case(
    deps: AppDependencies,
    data: CreateDevSessionInput,
) -> DevSession:
    """Crea una sesión de revelado y persiste atómicamente sesión y rollos/placas.

    Genera el ``dev_session_id`` y los identificadores faltantes para pasos sin
    ``id``, delega la validación integral a ``create_dev_session`` y confirma
    ambas colecciones en un único ``WriteBatch``.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    dataset = deps.repository.load_dataset()
    dev_session_id = deps.id_generator.generate_id()
    step_ids = tuple(
        deps.id_generator.generate_id() for step in data.steps if step.id is None
    )
    now_ms = deps.clock.now_ms()
    now_iso = deps.clock.now_iso()

    dev_session, updated_rolls = create_dev_session(
        dev_session_id=dev_session_id,
        data=data,
        step_ids=step_ids,
        film_rolls=dataset.film_rolls,
        film_stocks=dataset.film_stocks,
        processes=dataset.dev_processes,
        formulas=dataset.dev_formulas,
        existing_dev_sessions=dataset.dev_sessions,
        now_ms=now_ms,
        now_iso=now_iso,
    )
    deps.repository.commit_batch(
        WriteBatch(film_rolls=updated_rolls, dev_sessions=(dev_session,))
    )
    return dev_session


def start_dev_timer_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
) -> tuple[DevSession, TimerSnapshot]:
    """Inicia el temporizador de la sesión de revelado y persiste su estado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    return _apply_timer_transition(deps, dev_session_id, start_dev_timer)


def pause_dev_timer_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
) -> tuple[DevSession, TimerSnapshot]:
    """Pausa el temporizador acumulando el tiempo real y persiste su estado.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    return _apply_timer_transition(deps, dev_session_id, pause_dev_timer)


def resume_dev_timer_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
) -> tuple[DevSession, TimerSnapshot]:
    """Reanuda un temporizador pausado y persiste la nueva marca temporal.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    return _apply_timer_transition(deps, dev_session_id, resume_dev_timer)


def advance_dev_timer_step_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
) -> tuple[DevSession, TimerSnapshot]:
    """Completa el paso activo del temporizador, avanza al siguiente y persiste.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    return _apply_timer_transition(deps, dev_session_id, advance_dev_timer_step)


def skip_dev_timer_step_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
) -> tuple[DevSession, TimerSnapshot]:
    """Salta el paso activo del temporizador, avanza al siguiente y persiste.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    return _apply_timer_transition(deps, dev_session_id, skip_dev_timer_step)


def complete_dev_session_use_case(
    deps: AppDependencies,
    dev_session_id: EntityId,
    result_notes: str = "",
) -> DevSession:
    """Completa la sesión de revelado y transiciona todos sus rollos a ``Revelado``.

    Persiste atómicamente la sesión en estado ``Completada`` y todos los rollos
    o placas de la tanda en estado ``Revelado`` dentro de un único ``WriteBatch``.

    See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-08, NFR-003, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session = _find_dev_session(dataset, dev_session_id)
    now_ms = deps.clock.now_ms()
    now_iso = deps.clock.now_iso()

    completed_session, updated_rolls = complete_dev_session(
        dev_session=session,
        result_notes=result_notes,
        rolls=dataset.film_rolls,
        now_ms=now_ms,
        now_iso=now_iso,
    )
    deps.repository.commit_batch(
        WriteBatch(film_rolls=updated_rolls, dev_sessions=(completed_session,))
    )
    return completed_session
