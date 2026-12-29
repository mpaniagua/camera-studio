"""Motor puro y determinista del temporizador de revelado casero.

Calcula tiempo transcurrido, tiempo restante, estado de agitación y
transiciones de pasos estrictamente a partir de marcas temporales (epoch ms)
inyectadas sin usar reloj del sistema ni librerías externas.

See: REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1),
    INV-08, NFR-003
"""

from __future__ import annotations

import math
from dataclasses import replace

from camera_studio.domain.errors import InvalidStateTransitionError, ValidationError
from camera_studio.domain.types import (
    AgitationConfig,
    AgitationPhase,
    AgitationStatus,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevStepStatus,
    DevTimerState,
    IsoTimestamp,
    TimerSnapshot,
)


def _validate_timer_session(session: DevSession) -> DevTimerState:
    """Valida que la sesión opere con temporizador y tenga un índice de paso válido."""
    if session.mode != DevRecordMode.TIMER:
        raise ValidationError(
            "La sesión de revelado debe estar en modo Temporizador.",
            {"mode": session.mode.value},
        )
    if session.timer_state is None:
        raise ValidationError("La sesión de revelado no tiene estado de temporizador.")
    timer_state = session.timer_state
    if timer_state.active_step_index < 0 or timer_state.active_step_index >= len(session.steps):
        raise ValidationError(
            "El índice de paso activo del temporizador está fuera de rango.",
            {
                "active_step_index": timer_state.active_step_index,
                "steps_count": len(session.steps),
            },
        )
    return timer_state


def _compute_elapsed_ms(timer_state: DevTimerState, now_ms: int) -> int:
    """Calcula los milisegundos transcurridos acumulados para el paso activo."""
    if timer_state.segment_started_at_ms is None:
        return timer_state.accumulated_before_segment_ms
    return timer_state.accumulated_before_segment_ms + max(
        0, now_ms - timer_state.segment_started_at_ms
    )


def compute_agitation_status(
    elapsed_ms: int,
    planned_duration_ms: int,
    config: AgitationConfig | None,
) -> AgitationStatus:
    """Calcula la fase instantánea de agitación según la fórmula oficial de INV-08.

    See: REQ-038 (AC-038.1), INV-08
    """
    if (
        config is None
        or planned_duration_ms <= 0
        or elapsed_ms >= planned_duration_ms
        or (
            config.initial_seconds == 0
            and (config.interval_seconds == 0 or config.duration_seconds == 0)
        )
    ):
        return AgitationStatus(
            is_agitating=False,
            phase=AgitationPhase.NONE,
            seconds_until_next_transition=None,
        )

    t = max(0, elapsed_ms) / 1000.0
    total_s = planned_duration_ms / 1000.0
    initial_s = config.initial_seconds
    interval_s = config.interval_seconds
    duration_s = config.duration_seconds

    if initial_s > 0 and 0.0 <= t < initial_s:
        return AgitationStatus(
            is_agitating=True,
            phase=AgitationPhase.INITIAL,
            seconds_until_next_transition=math.ceil(min(initial_s, total_s) - t),
        )

    if interval_s > 0 and duration_s > 0:
        if t < interval_s:
            return AgitationStatus(
                is_agitating=False,
                phase=AgitationPhase.REST,
                seconds_until_next_transition=(
                    math.ceil(interval_s - t) if interval_s < total_s else None
                ),
            )

        cycle_pos = t % interval_s
        if cycle_pos < duration_s:
            return AgitationStatus(
                is_agitating=True,
                phase=AgitationPhase.RECURRING,
                seconds_until_next_transition=math.ceil(
                    min(duration_s - cycle_pos, total_s - t)
                ),
            )

        next_start = t + (interval_s - cycle_pos)
        return AgitationStatus(
            is_agitating=False,
            phase=AgitationPhase.REST,
            seconds_until_next_transition=(
                math.ceil(interval_s - cycle_pos) if next_start < total_s else None
            ),
        )

    return AgitationStatus(
        is_agitating=False,
        phase=AgitationPhase.REST,
        seconds_until_next_transition=None,
    )


def compute_timer_snapshot(session: DevSession, now_ms: int) -> TimerSnapshot:
    """Genera una instantánea determinista del estado actual del temporizador.

    See: REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1),
        INV-08, NFR-003
    """
    timer_state = _validate_timer_session(session)
    step = session.steps[timer_state.active_step_index]
    elapsed_ms = _compute_elapsed_ms(timer_state, now_ms)
    planned_duration_ms = step.planned_duration_seconds * 1000
    remaining_ms = max(0, planned_duration_ms - elapsed_ms)
    is_step_overtime = elapsed_ms >= planned_duration_ms
    is_running = timer_state.segment_started_at_ms is not None
    agitation = compute_agitation_status(elapsed_ms, planned_duration_ms, step.agitation_config)

    return TimerSnapshot(
        active_step_index=timer_state.active_step_index,
        step_name=step.name,
        planned_duration_ms=planned_duration_ms,
        elapsed_ms=elapsed_ms,
        remaining_ms=remaining_ms,
        is_step_overtime=is_step_overtime,
        is_running=is_running,
        agitation=agitation,
    )


def start_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession:
    """Inicia la ejecución del temporizador sobre el paso activo.

    See: REQ-037 (AC-037.1, AC-037.2), INV-08
    """
    if session.mode != DevRecordMode.TIMER:
        raise ValidationError(
            "La sesión de revelado debe estar en modo Temporizador.",
            {"mode": session.mode.value},
        )
    if session.status == DevSessionStatus.COMPLETED:
        raise InvalidStateTransitionError(
            session.status.value,
            DevSessionStatus.IN_PROGRESS.value,
            "No se puede iniciar el temporizador en una sesión completada.",
        )
    timer_state = _validate_timer_session(session)
    if timer_state.segment_started_at_ms is not None:
        raise InvalidStateTransitionError(
            session.status.value,
            DevSessionStatus.IN_PROGRESS.value,
            "El temporizador ya está en ejecución.",
        )

    steps_list = list(session.steps)
    active_step = steps_list[timer_state.active_step_index]
    steps_list[timer_state.active_step_index] = replace(
        active_step,
        status=DevStepStatus.IN_PROGRESS,
    )
    new_timer_state = replace(
        timer_state,
        segment_started_at_ms=now_ms,
        last_updated_at_ms=now_ms,
    )
    return replace(
        session,
        status=DevSessionStatus.IN_PROGRESS,
        steps=tuple(steps_list),
        timer_state=new_timer_state,
        updated_at=now_iso,
    )


def pause_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession:
    """Pausa el temporizador acumulando con exactitud el tiempo transcurrido.

    See: REQ-037 (AC-037.1), REQ-039 (AC-039.1), INV-08
    """
    timer_state = _validate_timer_session(session)
    if session.status == DevSessionStatus.COMPLETED:
        raise InvalidStateTransitionError(
            session.status.value,
            DevSessionStatus.PAUSED.value,
            "No se puede pausar el temporizador en una sesión completada.",
        )
    if timer_state.segment_started_at_ms is None:
        raise InvalidStateTransitionError(
            session.status.value,
            DevSessionStatus.PAUSED.value,
            "El temporizador no está en ejecución.",
        )

    elapsed_ms = _compute_elapsed_ms(timer_state, now_ms)
    steps_list = list(session.steps)
    active_step = steps_list[timer_state.active_step_index]
    steps_list[timer_state.active_step_index] = replace(
        active_step,
        actual_duration_ms=elapsed_ms,
    )
    new_timer_state = replace(
        timer_state,
        segment_started_at_ms=None,
        accumulated_before_segment_ms=elapsed_ms,
        last_updated_at_ms=now_ms,
    )
    return replace(
        session,
        status=DevSessionStatus.PAUSED,
        steps=tuple(steps_list),
        timer_state=new_timer_state,
        updated_at=now_iso,
    )


def resume_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession:
    """Reanuda un temporizador previamente pausado sin perder tiempo acumulado.

    See: REQ-037 (AC-037.1), REQ-039 (AC-039.1), INV-08
    """
    timer_state = _validate_timer_session(session)
    if (
        session.status != DevSessionStatus.PAUSED
        or timer_state.segment_started_at_ms is not None
    ):
        raise InvalidStateTransitionError(
            session.status.value,
            DevSessionStatus.IN_PROGRESS.value,
            "Solo se puede reanudar un temporizador en estado Pausada.",
        )

    new_timer_state = replace(
        timer_state,
        segment_started_at_ms=now_ms,
        last_updated_at_ms=now_ms,
    )
    return replace(
        session,
        status=DevSessionStatus.IN_PROGRESS,
        timer_state=new_timer_state,
        updated_at=now_iso,
    )


def _transition_timer_step(
    session: DevSession,
    now_ms: int,
    now_iso: IsoTimestamp,
    finished_status: DevStepStatus,
) -> DevSession:
    """Cierra el paso activo con el estado indicado y avanza al siguiente si existe."""
    timer_state = _validate_timer_session(session)
    if session.status == DevSessionStatus.COMPLETED:
        raise InvalidStateTransitionError(
            session.status.value,
            session.status.value,
            "No se puede avanzar o saltar pasos en una sesión completada.",
        )

    elapsed_ms = _compute_elapsed_ms(timer_state, now_ms)
    was_running = timer_state.segment_started_at_ms is not None
    active_idx = timer_state.active_step_index

    steps_list = list(session.steps)
    steps_list[active_idx] = replace(
        steps_list[active_idx],
        status=finished_status,
        actual_duration_ms=elapsed_ms,
    )

    if active_idx + 1 < len(steps_list):
        next_idx = active_idx + 1
        steps_list[next_idx] = replace(
            steps_list[next_idx],
            status=DevStepStatus.IN_PROGRESS,
        )
        new_timer_state = replace(
            timer_state,
            active_step_index=next_idx,
            segment_started_at_ms=now_ms if was_running else None,
            accumulated_before_segment_ms=0,
            last_updated_at_ms=now_ms,
        )
        new_status = DevSessionStatus.IN_PROGRESS if was_running else DevSessionStatus.PAUSED
    else:
        new_timer_state = replace(
            timer_state,
            segment_started_at_ms=None,
            accumulated_before_segment_ms=elapsed_ms,
            last_updated_at_ms=now_ms,
        )
        new_status = DevSessionStatus.PAUSED

    return replace(
        session,
        status=new_status,
        steps=tuple(steps_list),
        timer_state=new_timer_state,
        updated_at=now_iso,
    )


def advance_dev_timer_step(
    session: DevSession,
    now_ms: int,
    now_iso: IsoTimestamp,
) -> DevSession:
    """Completa el paso activo registrando su duración real y avanza al siguiente.

    See: REQ-037 (AC-037.1), REQ-039 (AC-039.1), INV-08
    """
    return _transition_timer_step(session, now_ms, now_iso, DevStepStatus.COMPLETED)


def skip_dev_timer_step(
    session: DevSession,
    now_ms: int,
    now_iso: IsoTimestamp,
) -> DevSession:
    """Marca el paso activo como saltado registrando su duración real y avanza al siguiente.

    See: REQ-037 (AC-037.1), INV-08
    """
    return _transition_timer_step(session, now_ms, now_iso, DevStepStatus.SKIPPED)
