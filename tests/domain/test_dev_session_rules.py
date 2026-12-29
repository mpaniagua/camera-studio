"""Pruebas unitarias para las reglas de sesiones de revelado casero.

See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-035.1, AC-036.1, AC-036.2,
    AC-040.1, AC-041.1), INV-02, INV-08
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from camera_studio.domain.dev_session_rules import (
    CreateDevSessionInput,
    DevSessionStepInput,
    complete_dev_session,
    create_dev_session,
    detect_cross_process_rolls,
)
from camera_studio.domain.errors import (
    CrossProcessConfirmationError,
    DomainErrorCode,
    EntityNotFoundError,
    InvalidStateTransitionError,
    RollAssignmentError,
    ValidationError,
)
from camera_studio.domain.timer_engine import (
    advance_dev_timer_step,
    skip_dev_timer_step,
    start_dev_timer,
)
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevStepStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FormulaStep,
    RecordStatus,
)

NOW_ISO = "2026-12-29T18:00:00.000Z"
LATER_ISO = "2026-12-29T18:20:00.000Z"
NOW_MS = 1_767_031_200_000


def _make_process(
    process_id: str,
    name: str,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> DevProcess:
    return DevProcess(
        id=process_id,
        name=name,
        description="",
        status=status,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )


def _make_formula(
    formula_id: str,
    name: str,
    process_id: str,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> DevFormula:
    return DevFormula(
        id=formula_id,
        name=name,
        process_id=process_id,
        preparation_notes="",
        base_dilution="1+1",
        target_temp_c=20.0,
        steps=(
            FormulaStep(
                id=f"{formula_id}-s1",
                order=1,
                name="Revelado",
                duration_seconds=600,
                agitation_notes="Inicial 30s y luego 10s/min",
                agitation_config=AgitationConfig(
                    initial_seconds=30,
                    interval_seconds=60,
                    duration_seconds=10,
                ),
            ),
        ),
        status=status,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )


def _make_stock(stock_id: str, name: str, recommended_process_id: str) -> FilmStock:
    return FilmStock(
        id=stock_id,
        name=name,
        manufacturer_id="mfg-1",
        nominal_iso=400,
        recommended_process_id=recommended_process_id,
        available_categories=(
            AnalogFormatCategory.MM35,
            AnalogFormatCategory.MEDIUM_120,
            AnalogFormatCategory.LARGE_FORMAT,
        ),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )


def _make_roll(
    roll_id: str,
    code: str,
    stock_id: str,
    category: AnalogFormatCategory = AnalogFormatCategory.MM35,
    modality: FilmModality = FilmModality.ROLL,
    status: FilmRollStatus = FilmRollStatus.EXPOSED,
    dev_session_id: str | None = None,
) -> FilmRoll:
    return FilmRoll(
        id=roll_id,
        code=code,
        film_stock_id=stock_id,
        format_id=f"fmt-{category.name.lower()}",
        format_category=category,
        modality=modality,
        expected_exposures=1 if modality is FilmModality.SHEET_HOLDER else 36,
        planned_effective_iso=400,
        holder_label="",
        status=status,
        session_id=f"sess-{roll_id}",
        dev_session_id=dev_session_id,
        archive_reason="",
        notes="",
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )


def _default_steps() -> tuple[DevSessionStepInput, ...]:
    return (
        DevSessionStepInput(
            name="Revelado",
            planned_duration_seconds=660,
            agitation_notes="30s inicial, 10s cada minuto",
            agitation_config=AgitationConfig(
                initial_seconds=30,
                interval_seconds=60,
                duration_seconds=10,
            ),
        ),
        DevSessionStepInput(
            name="Fijado",
            planned_duration_seconds=300,
            agitation_notes="Continuo 30s, luego 10s cada minuto",
            agitation_config=None,
        ),
    )


def test_create_dev_session_timer_multi_format_ac_035_1() -> None:
    """Permite mezclar rollos 35mm y 120 en una tanda Temporizador (AC-035.1)."""
    proc_bn = _make_process("proc-bn", "B&N")
    formula_d76 = _make_formula("form-d76", "Kodak D-76", "proc-bn")
    stock_trix = _make_stock("stock-trix", "Kodak Tri-X 400", "proc-bn")
    roll_35 = _make_roll("r-35", "35-2026-001", "stock-trix", AnalogFormatCategory.MM35)
    roll_120 = _make_roll(
        "r-120", "120-2026-002", "stock-trix", AnalogFormatCategory.MEDIUM_120
    )

    data = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-35", "r-120"),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution=" 1+1 ",
        actual_temp_c=20.0,
        push_pull_stops=1.0,
        chemistry_prep_notes=" Agua filtrada ",
        cross_process_confirmed=False,
        steps=_default_steps(),
        result_notes="",
    )

    session, updated_rolls = create_dev_session(
        dev_session_id="dev-1",
        data=data,
        step_ids=("step-1", "step-2"),
        film_rolls=(roll_35, roll_120),
        film_stocks=(stock_trix,),
        processes=(proc_bn,),
        formulas=(formula_d76,),
        existing_dev_sessions=(),
        now_ms=NOW_MS,
        now_iso=NOW_ISO,
    )

    assert session.id == "dev-1"
    assert session.mode is DevRecordMode.TIMER
    assert session.status is DevSessionStatus.PAUSED
    assert session.film_roll_ids == ("r-35", "r-120")
    assert session.dilution == "1+1"
    assert session.push_pull_stops == 1.0
    assert session.chemistry_prep_notes == "Agua filtrada"
    assert session.completed_at is None
    assert session.timer_state is not None
    assert session.timer_state.active_step_index == 0
    assert session.timer_state.segment_started_at_ms is None
    assert session.timer_state.accumulated_before_segment_ms == 0
    assert session.timer_state.last_updated_at_ms == NOW_MS
    assert [s.id for s in session.steps] == ["step-1", "step-2"]
    assert all(
        s.status is DevStepStatus.PENDING and s.actual_duration_ms == 0
        for s in session.steps
    )
    assert all(r.status is FilmRollStatus.EXPOSED for r in updated_rolls)
    assert all(r.dev_session_id == "dev-1" for r in updated_rolls)


def test_cross_process_detection_and_confirmation_ac_036_1() -> None:
    """Rechaza proceso cruzado sin confirmar y permite tras confirmación (AC-036.1)."""
    proc_bn = _make_process("proc-bn", "B&N")
    proc_c41 = _make_process("proc-c41", "C-41")
    proc_e6 = _make_process("proc-e6", "E-6")
    formula_c41 = _make_formula("form-c41", "C-41 Estándar", "proc-c41")

    stock_provia = _make_stock("stock-provia", "Fujifilm Provia 100F", proc_e6.id)
    stock_portra = _make_stock("stock-portra", "Kodak Portra 400", proc_c41.id)
    roll_e6 = _make_roll("r-e6", "35-2026-005", stock_provia.id)
    roll_c41 = _make_roll("r-c41", "35-2026-006", stock_portra.id)

    mismatched = detect_cross_process_rolls(
        ("r-c41", "r-e6"),
        proc_c41.id,
        (roll_e6, roll_c41),
        (stock_provia, stock_portra),
    )
    assert mismatched == (roll_e6,)

    base_data = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-c41", "r-e6"),
        process_id=proc_c41.id,
        formula_id=formula_c41.id,
        dilution="Stock",
        actual_temp_c=38.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=_default_steps(),
        result_notes="",
    )

    with pytest.raises(CrossProcessConfirmationError) as exc_info:
        create_dev_session(
            dev_session_id="dev-xpro",
            data=base_data,
            step_ids=("s1", "s2"),
            film_rolls=(roll_e6, roll_c41),
            film_stocks=(stock_provia, stock_portra),
            processes=(proc_bn, proc_c41, proc_e6),
            formulas=(formula_c41,),
            existing_dev_sessions=(),
            now_ms=NOW_MS,
            now_iso=NOW_ISO,
        )
    assert exc_info.value.code is DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED
    assert exc_info.value.mismatched_roll_codes == ("35-2026-005",)
    assert exc_info.value.target_process_name == "C-41"

    confirmed_data = replace(base_data, cross_process_confirmed=True)
    session, _ = create_dev_session(
        dev_session_id="dev-xpro",
        data=confirmed_data,
        step_ids=("s1", "s2"),
        film_rolls=(roll_e6, roll_c41),
        film_stocks=(stock_provia, stock_portra),
        processes=(proc_bn, proc_c41, proc_e6),
        formulas=(formula_c41,),
        existing_dev_sessions=(),
        now_ms=NOW_MS,
        now_iso=NOW_ISO,
    )
    assert session.cross_process_confirmed is True


def test_rejects_roll_in_active_dev_session_and_non_exposed_ac_036_2() -> None:
    """Bloquea rollos ya en revelado activo y rollos no Expuestos (AC-036.2)."""
    proc_bn = _make_process("proc-bn", "B&N")
    formula_d76 = _make_formula("form-d76", "Kodak D-76", "proc-bn")
    stock_hp5 = _make_stock("stock-hp5", "Ilford HP5", "proc-bn")
    roll_exposed = _make_roll("r-1", "35-2026-001", stock_hp5.id)
    roll_loaded = _make_roll(
        "r-2", "35-2026-002", stock_hp5.id, status=FilmRollStatus.LOADED
    )

    active_dev = DevSession(
        id="dev-active",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.IN_PROGRESS,
        film_roll_ids=("r-1",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(),
        timer_state=None,
        result_notes="",
        started_at=NOW_ISO,
        completed_at=None,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    data_active = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-1",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=_default_steps(),
        result_notes="",
    )

    with pytest.raises(RollAssignmentError) as exc_active:
        create_dev_session(
            dev_session_id="dev-2",
            data=data_active,
            step_ids=("s1", "s2"),
            film_rolls=(roll_exposed,),
            film_stocks=(stock_hp5,),
            processes=(proc_bn,),
            formulas=(formula_d76,),
            existing_dev_sessions=(active_dev,),
            now_ms=NOW_MS,
            now_iso=NOW_ISO,
        )
    assert exc_active.value.code is DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION

    data_paused = replace(data_active)
    paused_dev = replace(active_dev, status=DevSessionStatus.PAUSED)
    with pytest.raises(RollAssignmentError):
        create_dev_session(
            dev_session_id="dev-2",
            data=data_paused,
            step_ids=("s1", "s2"),
            film_rolls=(roll_exposed,),
            film_stocks=(stock_hp5,),
            processes=(proc_bn,),
            formulas=(formula_d76,),
            existing_dev_sessions=(paused_dev,),
            now_ms=NOW_MS,
            now_iso=NOW_ISO,
        )

    data_loaded = replace(data_active, film_roll_ids=("r-2",))
    with pytest.raises(InvalidStateTransitionError):
        create_dev_session(
            dev_session_id="dev-3",
            data=data_loaded,
            step_ids=("s1", "s2"),
            film_rolls=(roll_loaded,),
            film_stocks=(stock_hp5,),
            processes=(proc_bn,),
            formulas=(formula_d76,),
            existing_dev_sessions=(),
            now_ms=NOW_MS,
            now_iso=NOW_ISO,
        )


def test_create_dev_session_manual_sheet_transitions_developed_ac_040_1() -> None:
    """Modo Manual sobre placa 4×5\" crea sesión Completada y placa Revelada (AC-040.1)."""
    proc_bn = _make_process("proc-bn", "B&N")
    formula_rodinal = _make_formula("form-rod", "Rodinal", "proc-bn")
    stock_fp4 = _make_stock("stock-fp4", "Ilford FP4 Plus", "proc-bn")
    sheet = _make_roll(
        "sheet-1",
        "4X5-2026-001",
        stock_fp4.id,
        category=AnalogFormatCategory.LARGE_FORMAT,
        modality=FilmModality.SHEET_HOLDER,
    )

    steps = (
        DevSessionStepInput(
            name="Revelado",
            planned_duration_seconds=540,
            agitation_notes="Agitación suave",
            agitation_config=None,
            actual_duration_seconds=560,
        ),
        DevSessionStepInput(
            name="Fijado",
            planned_duration_seconds=300,
            agitation_notes="Continuo",
            agitation_config=None,
            actual_duration_seconds=None,
        ),
    )

    data = CreateDevSessionInput(
        mode=DevRecordMode.MANUAL,
        film_roll_ids=("sheet-1",),
        process_id="proc-bn",
        formula_id="form-rod",
        dilution="1+50",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=steps,
        result_notes=" Negativo denso y limpio ",
    )

    session, updated_rolls = create_dev_session(
        dev_session_id="dev-manual",
        data=data,
        step_ids=("s1", "s2"),
        film_rolls=(sheet,),
        film_stocks=(stock_fp4,),
        processes=(proc_bn,),
        formulas=(formula_rodinal,),
        existing_dev_sessions=(),
        now_ms=NOW_MS,
        now_iso=NOW_ISO,
    )

    assert session.mode is DevRecordMode.MANUAL
    assert session.status is DevSessionStatus.COMPLETED
    assert session.timer_state is None
    assert session.completed_at == NOW_ISO
    assert session.result_notes == "Negativo denso y limpio"
    assert [s.status for s in session.steps] == [
        DevStepStatus.COMPLETED,
        DevStepStatus.COMPLETED,
    ]
    assert [s.actual_duration_ms for s in session.steps] == [560_000, 300_000]
    assert len(updated_rolls) == 1
    assert updated_rolls[0].status is FilmRollStatus.DEVELOPED
    assert updated_rolls[0].dev_session_id == "dev-manual"
    assert updated_rolls[0].updated_at == NOW_ISO


def test_complete_dev_session_freezes_active_step_and_develops_rolls_ac_041_1() -> None:
    """Completar tanda con temporizador en marcha congela paso activo y revela rollos (AC-041.1)."""
    proc_bn = _make_process("proc-bn", "B&N")
    formula_d76 = _make_formula("form-d76", "Kodak D-76", "proc-bn")
    stock_trix = _make_stock("stock-trix", "Kodak Tri-X 400", "proc-bn")
    roll_35 = _make_roll("r-35", "35-2026-001", stock_trix.id, AnalogFormatCategory.MM35)
    roll_120 = _make_roll(
        "r-120", "120-2026-002", stock_trix.id, AnalogFormatCategory.MEDIUM_120
    )

    data = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-35", "r-120"),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(
            DevSessionStepInput("Revelado", 600, "", None),
            DevSessionStepInput("Paro", 60, "", None),
            DevSessionStepInput("Fijado", 300, "", None),
        ),
        result_notes="",
    )

    created, created_rolls = create_dev_session(
        dev_session_id="dev-timer",
        data=data,
        step_ids=("s1", "s2", "s3"),
        film_rolls=(roll_35, roll_120),
        film_stocks=(stock_trix,),
        processes=(proc_bn,),
        formulas=(formula_d76,),
        existing_dev_sessions=(),
        now_ms=NOW_MS,
        now_iso=NOW_ISO,
    )

    started = start_dev_timer(created, NOW_MS, NOW_ISO)
    after_step_1 = advance_dev_timer_step(started, NOW_MS + 605_000, NOW_ISO)
    after_step_2 = skip_dev_timer_step(after_step_1, NOW_MS + 615_000, NOW_ISO)

    completed, developed_rolls = complete_dev_session(
        after_step_2,
        " Excelente contraste ",
        created_rolls,
        NOW_MS + 900_000,
        LATER_ISO,
    )

    assert completed.status is DevSessionStatus.COMPLETED
    assert completed.timer_state is None
    assert completed.completed_at == LATER_ISO
    assert completed.updated_at == LATER_ISO
    assert completed.result_notes == "Excelente contraste"
    assert completed.steps[0].status is DevStepStatus.COMPLETED
    assert completed.steps[0].actual_duration_ms == 605_000
    assert completed.steps[1].status is DevStepStatus.SKIPPED
    assert completed.steps[1].actual_duration_ms == 10_000
    assert completed.steps[2].status is DevStepStatus.COMPLETED
    assert completed.steps[2].actual_duration_ms == 285_000
    assert all(r.status is FilmRollStatus.DEVELOPED for r in developed_rolls)
    assert all(r.updated_at == LATER_ISO for r in developed_rolls)

    with pytest.raises(InvalidStateTransitionError):
        complete_dev_session(completed, "otra nota", developed_rolls, NOW_MS + 950_000, LATER_ISO)


def test_complete_dev_session_preserves_already_completed_last_step() -> None:
    """No sobreescribe el último paso si ya estaba en Completado o Saltado."""
    proc_bn = _make_process("proc-bn", "B&N")
    formula_d76 = _make_formula("form-d76", "Kodak D-76", "proc-bn")
    stock_trix = _make_stock("stock-trix", "Kodak Tri-X 400", "proc-bn")
    roll_35 = _make_roll("r-35", "35-2026-001", stock_trix.id)

    data = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-35",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(DevSessionStepInput("Revelado", 600, "", None),),
        result_notes="",
    )
    created, created_rolls = create_dev_session(
        dev_session_id="dev-1",
        data=data,
        step_ids=("s1",),
        film_rolls=(roll_35,),
        film_stocks=(stock_trix,),
        processes=(proc_bn,),
        formulas=(formula_d76,),
        existing_dev_sessions=(),
        now_ms=NOW_MS,
        now_iso=NOW_ISO,
    )
    started = start_dev_timer(created, NOW_MS, NOW_ISO)
    last_done = advance_dev_timer_step(started, NOW_MS + 600_000, NOW_ISO)
    completed, _ = complete_dev_session(
        last_done, "listo", created_rolls, NOW_MS + 650_000, LATER_ISO
    )

    assert completed.steps[0].status is DevStepStatus.COMPLETED
    assert completed.steps[0].actual_duration_ms == 600_000


def test_validation_errors_on_create_and_complete() -> None:
    """Verifica validaciones de entradas, catálogos, pasos y entidades inexistentes."""
    proc_bn = _make_process("proc-bn", "B&N")
    proc_arch = _make_process("proc-arch", "Archivado", status=RecordStatus.ARCHIVED)
    proc_c41 = _make_process("proc-c41", "C-41")
    formula_d76 = _make_formula("form-d76", "Kodak D-76", "proc-bn")
    formula_arch = _make_formula("form-arch", "Vieja", "proc-bn", status=RecordStatus.ARCHIVED)
    formula_c41 = _make_formula("form-c41", "C-41", "proc-c41")
    stock_trix = _make_stock("stock-trix", "Kodak Tri-X 400", "proc-bn")
    roll_35 = _make_roll("r-35", "35-2026-001", stock_trix.id)

    base = CreateDevSessionInput(
        mode=DevRecordMode.TIMER,
        film_roll_ids=("r-35",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=_default_steps(),
        result_notes="",
    )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, film_roll_ids=()), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, film_roll_ids=("r-35", "r-35")), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(EntityNotFoundError):
        create_dev_session(
            "d", replace(base, film_roll_ids=("missing",)), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(EntityNotFoundError):
        create_dev_session(
            "d", replace(base, process_id="missing"), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, process_id="proc-arch"), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_arch,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, formula_id="form-arch"), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_arch,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, formula_id="form-c41"), ("s1", "s2"),
            (roll_35,), (stock_trix,), (proc_bn, proc_c41), (formula_c41,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d", replace(base, steps=()), (),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d",
            replace(base, steps=(DevSessionStepInput(" ", 60, "", None),)),
            ("s1",),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d",
            replace(base, steps=(DevSessionStepInput("Rev", 0, "", None),)),
            ("s1",),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d",
            base,
            ("only-one-id",),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d",
            replace(
                base,
                steps=(
                    DevSessionStepInput(
                        "Rev",
                        60,
                        "",
                        AgitationConfig(
                            initial_seconds=10,
                            interval_seconds=30,
                            duration_seconds=45,
                        ),
                    ),
                ),
            ),
            ("s1",),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )

    with pytest.raises(ValidationError):
        create_dev_session(
            "d",
            replace(
                base,
                mode=DevRecordMode.MANUAL,
                steps=(DevSessionStepInput("Rev", 60, "", None, actual_duration_seconds=-5),),
            ),
            ("s1",),
            (roll_35,), (stock_trix,), (proc_bn,), (formula_d76,), (), NOW_MS, NOW_ISO
        )
