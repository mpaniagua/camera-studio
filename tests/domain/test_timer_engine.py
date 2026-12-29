"""Pruebas unitarias del motor determinista de temporizador de revelado casero.

See: REQ-037 (AC-037.1, AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1),
    INV-08, NFR-003
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from camera_studio.domain.errors import InvalidStateTransitionError, ValidationError
from camera_studio.domain.timer_engine import (
    advance_dev_timer_step,
    compute_agitation_status,
    compute_timer_snapshot,
    pause_dev_timer,
    resume_dev_timer,
    skip_dev_timer_step,
    start_dev_timer,
)
from camera_studio.domain.types import (
    AgitationConfig,
    AgitationPhase,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
)


def _make_dev_session(
    *,
    mode: DevRecordMode = DevRecordMode.TIMER,
    status: DevSessionStatus = DevSessionStatus.IN_PROGRESS,
    steps: tuple[DevSessionStep, ...] | None = None,
    timer_state: DevTimerState | None = None,
) -> DevSession:
    default_steps = (
        DevSessionStep(
            id="step-1",
            order=1,
            name="Prehumectado",
            planned_duration_seconds=60,
            actual_duration_ms=0,
            agitation_notes="Suave",
            agitation_config=None,
            status=DevStepStatus.PENDING,
        ),
        DevSessionStep(
            id="step-2",
            order=2,
            name="Revelado",
            planned_duration_seconds=600,
            actual_duration_ms=0,
            agitation_notes="30 s iniciales, luego 10 s cada minuto",
            agitation_config=AgitationConfig(
                initial_seconds=30,
                interval_seconds=60,
                duration_seconds=10,
            ),
            status=DevStepStatus.PENDING,
        ),
        DevSessionStep(
            id="step-3",
            order=3,
            name="Fijado",
            planned_duration_seconds=300,
            actual_duration_ms=0,
            agitation_notes="Continuo 30 s",
            agitation_config=AgitationConfig(
                initial_seconds=30,
                interval_seconds=0,
                duration_seconds=0,
            ),
            status=DevStepStatus.PENDING,
        ),
    )
    resolved_timer = (
        timer_state
        if timer_state is not None or mode == DevRecordMode.MANUAL
        else DevTimerState(
            active_step_index=0,
            segment_started_at_ms=None,
            accumulated_before_segment_ms=0,
            last_updated_at_ms=0,
        )
    )
    return DevSession(
        id="dev-1",
        mode=mode,
        status=status,
        film_roll_ids=("roll-1",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=steps if steps is not None else default_steps,
        timer_state=resolved_timer,
        result_notes="",
        started_at="2026-12-29T10:00:00.000Z",
        completed_at=None,
        created_at="2026-12-29T10:00:00.000Z",
        updated_at="2026-12-29T10:00:00.000Z",
    )


def test_ac_037_1_pause_resume_and_advance_exact_duration() -> None:
    """AC-037.1: pausa 30 s en T0+120s, reanuda T0+150s, avanza T0+630s -> 600_000 ms."""
    t0 = 1_700_000_000_000
    step = DevSessionStep(
        id="step-dev",
        order=1,
        name="Revelado",
        planned_duration_seconds=600,
        actual_duration_ms=0,
        agitation_notes="",
        agitation_config=None,
        status=DevStepStatus.PENDING,
    )
    next_step = DevSessionStep(
        id="step-stop",
        order=2,
        name="Baño de paro",
        planned_duration_seconds=60,
        actual_duration_ms=0,
        agitation_notes="",
        agitation_config=None,
        status=DevStepStatus.PENDING,
    )
    session = _make_dev_session(steps=(step, next_step))

    started = start_dev_timer(session, t0, "2026-12-29T10:00:00.000Z")
    paused = pause_dev_timer(started, t0 + 120_000, "2026-12-29T10:02:00.000Z")
    assert paused.status == DevSessionStatus.PAUSED
    assert paused.timer_state is not None
    assert paused.timer_state.segment_started_at_ms is None
    assert paused.timer_state.accumulated_before_segment_ms == 120_000

    resumed = resume_dev_timer(paused, t0 + 150_000, "2026-12-29T10:02:30.000Z")
    assert resumed.status == DevSessionStatus.IN_PROGRESS

    advanced = advance_dev_timer_step(resumed, t0 + 630_000, "2026-12-29T10:10:30.000Z")
    assert advanced.steps[0].status == DevStepStatus.COMPLETED
    assert advanced.steps[0].actual_duration_ms == 600_000
    assert advanced.steps[1].status == DevStepStatus.IN_PROGRESS
    assert advanced.timer_state is not None
    assert advanced.timer_state.active_step_index == 1
    assert advanced.timer_state.accumulated_before_segment_ms == 0
    assert advanced.timer_state.segment_started_at_ms == t0 + 630_000
    assert advanced.status == DevSessionStatus.IN_PROGRESS


def test_ac_037_2_background_suspension_185s_zero_drift() -> None:
    """AC-037.2: suspensión de 185 s en paso de 300 s -> 115 s restantes con deriva 0 ms."""
    t0 = 1_700_000_000_000
    step = DevSessionStep(
        id="step-fix",
        order=1,
        name="Fijado",
        planned_duration_seconds=300,
        actual_duration_ms=0,
        agitation_notes="",
        agitation_config=None,
        status=DevStepStatus.PENDING,
    )
    session = start_dev_timer(_make_dev_session(steps=(step,)), t0, "2026-12-29T10:00:00.000Z")

    snap = compute_timer_snapshot(session, t0 + 185_000)
    assert snap.elapsed_ms == 185_000
    assert snap.remaining_ms == 115_000
    assert snap.is_step_overtime is False
    assert snap.is_running is True


def test_nfr_003_60_min_suspension_zero_drift() -> None:
    """NFR-003: tras 60 min de suspensión, el reloj por timestamps mantiene deriva 0 ms."""
    t0 = 1_700_000_000_000
    step = DevSessionStep(
        id="step-stand",
        order=1,
        name="Revelado stand",
        planned_duration_seconds=3600,
        actual_duration_ms=0,
        agitation_notes="",
        agitation_config=None,
        status=DevStepStatus.PENDING,
    )
    session = start_dev_timer(_make_dev_session(steps=(step,)), t0, "2026-12-29T10:00:00.000Z")

    snap = compute_timer_snapshot(session, t0 + 3_600_000)
    assert snap.elapsed_ms == 3_600_000
    assert snap.remaining_ms == 0
    assert snap.is_step_overtime is True
    assert snap.is_running is True


def test_ac_038_1_agitation_schedule_phases() -> None:
    """AC-038.1: agitación inicial 30 s, luego cada 60 s durante 10 s."""
    config = AgitationConfig(initial_seconds=30, interval_seconds=60, duration_seconds=10)
    planned_ms = 600_000

    # t = 0 s -> inicial
    s0 = compute_agitation_status(0, planned_ms, config)
    assert s0.is_agitating is True
    assert s0.phase == AgitationPhase.INITIAL
    assert s0.seconds_until_next_transition == 30

    # t = 29.5 s -> sigue inicial
    s29 = compute_agitation_status(29_500, planned_ms, config)
    assert s29.is_agitating is True
    assert s29.phase == AgitationPhase.INITIAL
    assert s29.seconds_until_next_transition == 1

    # t = 30 s -> descanso hasta t = 60 s
    s30 = compute_agitation_status(30_000, planned_ms, config)
    assert s30.is_agitating is False
    assert s30.phase == AgitationPhase.REST
    assert s30.seconds_until_next_transition == 30

    # t = 60 s -> recurrente
    s60 = compute_agitation_status(60_000, planned_ms, config)
    assert s60.is_agitating is True
    assert s60.phase == AgitationPhase.RECURRING
    assert s60.seconds_until_next_transition == 10

    # t = 65 s -> recurrente con 5 s restantes
    s65 = compute_agitation_status(65_000, planned_ms, config)
    assert s65.is_agitating is True
    assert s65.phase == AgitationPhase.RECURRING
    assert s65.seconds_until_next_transition == 5

    # t = 70 s -> descanso hasta t = 120 s
    s70 = compute_agitation_status(70_000, planned_ms, config)
    assert s70.is_agitating is False
    assert s70.phase == AgitationPhase.REST
    assert s70.seconds_until_next_transition == 50

    # t = 595 s -> último descanso, no hay otro inicio antes de 600 s
    s595 = compute_agitation_status(595_000, planned_ms, config)
    assert s595.is_agitating is False
    assert s595.phase == AgitationPhase.REST
    assert s595.seconds_until_next_transition is None

    # t = 600 s -> paso finalizado, sin agitación
    s600 = compute_agitation_status(600_000, planned_ms, config)
    assert s600.is_agitating is False
    assert s600.phase == AgitationPhase.NONE
    assert s600.seconds_until_next_transition is None


def test_agitation_edge_cases() -> None:
    """Sin config, paso terminado, solo inicial o duración <= 0."""
    assert compute_agitation_status(0, 60_000, None).phase == AgitationPhase.NONE
    assert (
        compute_agitation_status(
            0,
            0,
            AgitationConfig(initial_seconds=10, interval_seconds=0, duration_seconds=0),
        ).phase
        == AgitationPhase.NONE
    )
    assert (
        compute_agitation_status(
            0,
            60_000,
            AgitationConfig(initial_seconds=0, interval_seconds=0, duration_seconds=0),
        ).phase
        == AgitationPhase.NONE
    )
    # Solo agitación inicial
    initial_only = AgitationConfig(initial_seconds=30, interval_seconds=0, duration_seconds=0)
    assert compute_agitation_status(15_000, 60_000, initial_only).phase == AgitationPhase.INITIAL
    rest_after_initial = compute_agitation_status(30_000, 60_000, initial_only)
    assert rest_after_initial.is_agitating is False
    assert rest_after_initial.phase == AgitationPhase.REST
    assert rest_after_initial.seconds_until_next_transition is None
    # Agitación inicial más larga que el paso
    short_step = compute_agitation_status(5_000, 10_000, initial_only)
    assert short_step.seconds_until_next_transition == 5


def test_ac_039_1_resume_after_reload_45s_later() -> None:
    """AC-039.1: recarga 45 s después en paso 2 con 90 s previos -> 135 s reales."""
    t0 = 1_700_000_000_000
    session = _make_dev_session()
    s1 = start_dev_timer(session, t0, "2026-12-29T10:00:00.000Z")
    # Completa paso 1 a los 60 s
    s2 = advance_dev_timer_step(s1, t0 + 60_000, "2026-12-29T10:01:00.000Z")
    # Recarga simulada 45 s después de que ya iban 90 s en paso 2
    t_reload_before = t0 + 60_000 + 90_000
    snap_before = compute_timer_snapshot(s2, t_reload_before)
    assert snap_before.active_step_index == 1
    assert snap_before.step_name == "Revelado"
    assert snap_before.elapsed_ms == 90_000

    snap_after = compute_timer_snapshot(s2, t_reload_before + 45_000)
    assert snap_after.active_step_index == 1
    assert snap_after.elapsed_ms == 135_000
    assert s2.steps[0].status == DevStepStatus.COMPLETED
    assert s2.steps[0].actual_duration_ms == 60_000


def test_skip_step_and_last_step_pauses_session() -> None:
    """Saltar paso registra SKIPPED y avanzar desde el último paso deja la sesión pausada."""
    t0 = 1_700_000_000_000
    session = start_dev_timer(_make_dev_session(), t0, "2026-12-29T10:00:00.000Z")

    skipped = skip_dev_timer_step(session, t0 + 15_000, "2026-12-29T10:00:15.000Z")
    assert skipped.steps[0].status == DevStepStatus.SKIPPED
    assert skipped.steps[0].actual_duration_ms == 15_000
    assert skipped.timer_state is not None
    assert skipped.timer_state.active_step_index == 1
    assert skipped.status == DevSessionStatus.IN_PROGRESS

    paused_step2 = pause_dev_timer(skipped, t0 + 25_000, "2026-12-29T10:00:25.000Z")
    # Avanzar mientras está pausado mantiene el siguiente paso pausado
    advanced_paused = advance_dev_timer_step(
        paused_step2, t0 + 40_000, "2026-12-29T10:00:40.000Z"
    )
    assert advanced_paused.status == DevSessionStatus.PAUSED
    assert advanced_paused.steps[1].status == DevStepStatus.COMPLETED
    assert advanced_paused.steps[1].actual_duration_ms == 10_000
    assert advanced_paused.steps[2].status == DevStepStatus.IN_PROGRESS
    assert advanced_paused.timer_state is not None
    assert advanced_paused.timer_state.active_step_index == 2
    assert advanced_paused.timer_state.segment_started_at_ms is None

    resumed_last = resume_dev_timer(advanced_paused, t0 + 50_000, "2026-12-29T10:00:50.000Z")
    finished_last = advance_dev_timer_step(
        resumed_last, t0 + 350_000, "2026-12-29T10:05:50.000Z"
    )
    assert finished_last.status == DevSessionStatus.PAUSED
    assert finished_last.steps[2].status == DevStepStatus.COMPLETED
    assert finished_last.steps[2].actual_duration_ms == 300_000
    assert finished_last.timer_state is not None
    assert finished_last.timer_state.active_step_index == 2
    assert finished_last.timer_state.segment_started_at_ms is None
    assert finished_last.timer_state.accumulated_before_segment_ms == 300_000


def test_invalid_transitions_and_validation_errors() -> None:
    """Verifica errores en sesiones manuales, completadas y transiciones inválidas."""
    t0 = 1_700_000_000_000
    manual = _make_dev_session(mode=DevRecordMode.MANUAL, status=DevSessionStatus.COMPLETED)
    with pytest.raises(ValidationError):
        compute_timer_snapshot(manual, t0)
    with pytest.raises(ValidationError):
        start_dev_timer(manual, t0, "2026-12-29T10:00:00.000Z")

    no_state = _make_dev_session(mode=DevRecordMode.TIMER, timer_state=None)
    no_state_cleared = replace(no_state, timer_state=None)
    with pytest.raises(ValidationError):
        compute_timer_snapshot(no_state_cleared, t0)

    out_of_range = _make_dev_session(
        timer_state=DevTimerState(
            active_step_index=99,
            segment_started_at_ms=None,
            accumulated_before_segment_ms=0,
            last_updated_at_ms=0,
        )
    )
    with pytest.raises(ValidationError):
        compute_timer_snapshot(out_of_range, t0)

    completed = _make_dev_session(status=DevSessionStatus.COMPLETED)
    with pytest.raises(InvalidStateTransitionError):
        start_dev_timer(completed, t0, "2026-12-29T10:00:00.000Z")
    with pytest.raises(InvalidStateTransitionError):
        pause_dev_timer(completed, t0, "2026-12-29T10:00:00.000Z")
    with pytest.raises(InvalidStateTransitionError):
        advance_dev_timer_step(completed, t0, "2026-12-29T10:00:00.000Z")
    with pytest.raises(InvalidStateTransitionError):
        skip_dev_timer_step(completed, t0, "2026-12-29T10:00:00.000Z")

    not_running = _make_dev_session(status=DevSessionStatus.PAUSED)
    with pytest.raises(InvalidStateTransitionError):
        pause_dev_timer(not_running, t0, "2026-12-29T10:00:00.000Z")

    running = start_dev_timer(_make_dev_session(), t0, "2026-12-29T10:00:00.000Z")
    with pytest.raises(InvalidStateTransitionError):
        start_dev_timer(running, t0 + 1000, "2026-12-29T10:00:01.000Z")
    with pytest.raises(InvalidStateTransitionError):
        resume_dev_timer(running, t0 + 1000, "2026-12-29T10:00:01.000Z")
