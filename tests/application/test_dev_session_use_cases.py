"""Pruebas de integración para casos de uso de sesiones de revelado y temporizador.

Verifica persistencia real sobre SQLite, tanda multi-formato, recuperación exacta
tras cierre/recarga, proceso cruzado con confirmación explícita y registro manual.

See: REQ-034..REQ-041 (AC-036.1, AC-039.1, AC-040.1, AC-041.1), INV-02, INV-08,
    NFR-003, NFR-005
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from camera_studio.application.dev_session_use_cases import (
    advance_dev_timer_step_use_case,
    complete_dev_session_use_case,
    create_dev_session_use_case,
    pause_dev_timer_use_case,
    resume_dev_timer_use_case,
    skip_dev_timer_step_use_case,
    start_dev_timer_use_case,
)
from camera_studio.application.services import AppDependencies, initialize_application_storage
from camera_studio.domain.dev_session_rules import CreateDevSessionInput, DevSessionStepInput
from camera_studio.domain.errors import CrossProcessConfirmationError, EntityNotFoundError
from camera_studio.domain.timer_engine import compute_timer_snapshot
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSessionStatus,
    DevStepStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    IsoTimestamp,
    NegativeFormat,
)
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import WriteBatch
from camera_studio.infrastructure.system_adapters import UuidGenerator


class FakeClock:
    """Reloj controlable en memoria para pruebas deterministas de temporizador.

    See: REQ-039 (AC-039.1), INV-08, NFR-003
    """

    def __init__(self, initial_ms: int) -> None:
        self._now_ms = initial_ms

    def advance_seconds(self, seconds: int) -> None:
        """Avanza el reloj falso en la cantidad exacta de segundos indicada."""
        self._now_ms += seconds * 1000

    def now_ms(self) -> int:
        """Devuelve la marca temporal actual en milisegundos epoch UTC."""
        return self._now_ms

    def now_iso(self) -> IsoTimestamp:
        """Devuelve la marca temporal actual formateada en ISO 8601 UTC."""
        dt = datetime.fromtimestamp(self._now_ms / 1000, tz=UTC)
        return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"

    def current_local_year(self) -> int:
        """Devuelve el año calendario actual."""
        return datetime.fromtimestamp(self._now_ms / 1000, tz=UTC).year


def _build_deps(sqlite_url: str, clock: FakeClock) -> AppDependencies:
    """Crea dependencias sobre un archivo SQLite real con el reloj controlable."""
    engine = create_sqlite_engine(sqlite_url)
    repo = SqlAlchemyRepository(engine)
    return AppDependencies(
        repository=repo,
        clock=clock,
        id_generator=UuidGenerator(),
    )


def _find_process_and_formula(
    deps: AppDependencies,
) -> tuple[DevProcess, DevFormula]:
    """Obtiene un proceso y su primera fórmula activa desde la semilla."""
    dataset = deps.repository.load_dataset()
    for formula in dataset.dev_formulas:
        process = next(
            (item for item in dataset.dev_processes if item.id == formula.process_id),
            None,
        )
        if process is not None:
            return process, formula
    raise AssertionError("La semilla debe incluir al menos un proceso y una fórmula.")


def _find_stock_for_process(deps: AppDependencies, process_id: str) -> FilmStock:
    """Obtiene un tipo de película cuyo proceso recomendado coincida."""
    dataset = deps.repository.load_dataset()
    stock = next(
        (item for item in dataset.film_stocks if item.recommended_process_id == process_id),
        None,
    )
    if stock is None:
        raise AssertionError(f"No se encontró película recomendada para el proceso {process_id}.")
    return stock


def _find_other_process_stock(deps: AppDependencies, process_id: str) -> FilmStock:
    """Obtiene un tipo de película con un proceso recomendado diferente."""
    dataset = deps.repository.load_dataset()
    stock = next(
        (item for item in dataset.film_stocks if item.recommended_process_id != process_id),
        None,
    )
    if stock is None:
        raise AssertionError("No se encontró película de otro proceso para probar cruce.")
    return stock


def _find_format(deps: AppDependencies, category: AnalogFormatCategory) -> NegativeFormat:
    """Obtiene un formato de negativo para la categoría analógica solicitada."""
    dataset = deps.repository.load_dataset()
    fmt = next(
        (item for item in dataset.negative_formats if item.category.value == category.value),
        None,
    )
    if fmt is None:
        raise AssertionError(f"No se encontró formato para categoría {category.value}.")
    return fmt


def _make_exposed_roll(
    *,
    roll_id: str,
    code: str,
    stock: FilmStock,
    negative_format: NegativeFormat,
    modality: FilmModality,
    expected_exposures: int,
    now_iso: IsoTimestamp,
) -> FilmRoll:
    """Construye un rollo o placa en estado ``Expuesto (Por revelar)``."""
    return FilmRoll(
        id=roll_id,
        code=code,
        film_stock_id=stock.id,
        format_id=negative_format.id,
        format_category=AnalogFormatCategory(negative_format.category.value),
        modality=modality,
        expected_exposures=expected_exposures,
        planned_effective_iso=stock.nominal_iso,
        holder_label="Chasis A" if modality is FilmModality.SHEET_HOLDER else "",
        status=FilmRollStatus.EXPOSED,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )


def test_multiformat_timer_lifecycle_reload_recovery_and_complete(
    tmp_sqlite_url: str,
    fixed_now_ms: int,
) -> None:
    """Valida tanda 35mm+120, pausa/reanudación, recarga SQLite y cierre atómico.

    See: REQ-037, REQ-039 (AC-039.1), REQ-041 (AC-041.1), INV-02, INV-08, NFR-003
    """
    clock = FakeClock(fixed_now_ms)
    deps = _build_deps(tmp_sqlite_url, clock)
    try:
        initialize_application_storage(deps)
        process, formula = _find_process_and_formula(deps)
        stock = _find_stock_for_process(deps, process.id)
        fmt_35 = _find_format(deps, AnalogFormatCategory.MM35)
        fmt_120 = _find_format(deps, AnalogFormatCategory.MEDIUM_120)

        now_iso = clock.now_iso()
        roll_35 = _make_exposed_roll(
            roll_id="roll-35",
            code="35-2026-001",
            stock=stock,
            negative_format=fmt_35,
            modality=FilmModality.ROLL,
            expected_exposures=36,
            now_iso=now_iso,
        )
        roll_120 = _make_exposed_roll(
            roll_id="roll-120",
            code="120-2026-001",
            stock=stock,
            negative_format=fmt_120,
            modality=FilmModality.ROLL,
            expected_exposures=12,
            now_iso=now_iso,
        )
        deps.repository.commit_batch(WriteBatch(film_rolls=(roll_35, roll_120)))

        dev_input = CreateDevSessionInput(
            mode=DevRecordMode.TIMER,
            film_roll_ids=("roll-35", "roll-120"),
            process_id=process.id,
            formula_id=formula.id,
            dilution="1+1",
            actual_temp_c=20.0,
            push_pull_stops=0.0,
            chemistry_prep_notes="Agua filtrada a 20 C",
            cross_process_confirmed=False,
            steps=(
                DevSessionStepInput(
                    name="Revelador",
                    planned_duration_seconds=300,
                    agitation_notes="Inicial 30s, luego 10s cada minuto",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=60,
                        duration_seconds=10,
                    ),
                ),
                DevSessionStepInput(
                    name="Baño de paro",
                    planned_duration_seconds=60,
                    agitation_notes="Agitation continua suave",
                    agitation_config=None,
                ),
                DevSessionStepInput(
                    name="Fijador",
                    planned_duration_seconds=240,
                    agitation_notes="10s cada minuto",
                    agitation_config=None,
                ),
            ),
            result_notes="",
        )

        created = create_dev_session_use_case(deps, dev_input)
        assert created.status is DevSessionStatus.PAUSED
        assert created.timer_state is not None
        assert len(created.steps) == 3

        started, snap_start = start_dev_timer_use_case(deps, created.id)
        assert started.status is DevSessionStatus.IN_PROGRESS
        assert snap_start.is_running is True
        assert snap_start.elapsed_ms == 0

        clock.advance_seconds(90)
        paused, snap_pause = pause_dev_timer_use_case(deps, created.id)
        assert paused.status is DevSessionStatus.PAUSED
        assert snap_pause.is_running is False
        assert snap_pause.elapsed_ms == 90_000

        clock.advance_seconds(30)
        resumed, snap_resume = resume_dev_timer_use_case(deps, created.id)
        assert resumed.status is DevSessionStatus.IN_PROGRESS
        assert snap_resume.is_running is True
        assert snap_resume.elapsed_ms == 90_000
    finally:
        deps.repository.close()

    # Simula cierre y recarga con un nuevo repositorio sobre el mismo SQLite 45 s después.
    clock.advance_seconds(45)
    reloaded_deps = _build_deps(tmp_sqlite_url, clock)
    try:
        reloaded_dataset = reloaded_deps.repository.load_dataset()
        reloaded_session = next(
            item for item in reloaded_dataset.dev_sessions if item.id == created.id
        )
        reloaded_snapshot = compute_timer_snapshot(reloaded_session, clock.now_ms())
        assert reloaded_snapshot.elapsed_ms == 135_000
        assert reloaded_snapshot.remaining_ms == 165_000
        assert reloaded_snapshot.is_running is True

        advanced, snap_adv = advance_dev_timer_step_use_case(reloaded_deps, created.id)
        assert advanced.steps[0].status is DevStepStatus.COMPLETED
        assert advanced.steps[0].actual_duration_ms == 135_000
        assert snap_adv.active_step_index == 1
        assert snap_adv.elapsed_ms == 0

        clock.advance_seconds(10)
        skipped, snap_skip = skip_dev_timer_step_use_case(reloaded_deps, created.id)
        assert skipped.steps[1].status is DevStepStatus.SKIPPED
        assert skipped.steps[1].actual_duration_ms == 10_000
        assert snap_skip.active_step_index == 2

        clock.advance_seconds(25)
        completed = complete_dev_session_use_case(
            reloaded_deps,
            created.id,
            result_notes="Negativos con excelente contraste",
        )
        assert completed.status is DevSessionStatus.COMPLETED
        assert completed.timer_state is None
        assert completed.result_notes == "Negativos con excelente contraste"
        assert completed.steps[2].status is DevStepStatus.COMPLETED
        assert completed.steps[2].actual_duration_ms == 25_000

        final_dataset = reloaded_deps.repository.load_dataset()
        rolls_by_id = {roll.id: roll for roll in final_dataset.film_rolls}
        assert rolls_by_id["roll-35"].status is FilmRollStatus.DEVELOPED
        assert rolls_by_id["roll-120"].status is FilmRollStatus.DEVELOPED
        assert rolls_by_id["roll-35"].dev_session_id == created.id
        assert rolls_by_id["roll-120"].dev_session_id == created.id
    finally:
        reloaded_deps.repository.close()


def test_cross_process_requires_confirmation_then_succeeds(
    tmp_sqlite_url: str,
    fixed_now_ms: int,
) -> None:
    """Exige confirmación explícita ante proceso cruzado y permite continuar al confirmar.

    See: REQ-036 (AC-036.1)
    """
    clock = FakeClock(fixed_now_ms)
    deps = _build_deps(tmp_sqlite_url, clock)
    try:
        initialize_application_storage(deps)
        process, formula = _find_process_and_formula(deps)
        other_stock = _find_other_process_stock(deps, process.id)
        fmt_35 = _find_format(deps, AnalogFormatCategory.MM35)

        roll = _make_exposed_roll(
            roll_id="roll-cross",
            code="35-2026-099",
            stock=other_stock,
            negative_format=fmt_35,
            modality=FilmModality.ROLL,
            expected_exposures=36,
            now_iso=clock.now_iso(),
        )
        deps.repository.commit_batch(WriteBatch(film_rolls=(roll,)))

        base_input = CreateDevSessionInput(
            mode=DevRecordMode.TIMER,
            film_roll_ids=("roll-cross",),
            process_id=process.id,
            formula_id=formula.id,
            dilution="Stock",
            actual_temp_c=20.0,
            push_pull_stops=0.0,
            chemistry_prep_notes="",
            cross_process_confirmed=False,
            steps=(
                DevSessionStepInput(
                    name="Revelador",
                    planned_duration_seconds=360,
                    agitation_notes="",
                    agitation_config=None,
                ),
            ),
            result_notes="",
        )

        with pytest.raises(CrossProcessConfirmationError):
            create_dev_session_use_case(deps, base_input)

        confirmed_input = CreateDevSessionInput(
            mode=base_input.mode,
            film_roll_ids=base_input.film_roll_ids,
            process_id=base_input.process_id,
            formula_id=base_input.formula_id,
            dilution=base_input.dilution,
            actual_temp_c=base_input.actual_temp_c,
            push_pull_stops=base_input.push_pull_stops,
            chemistry_prep_notes=base_input.chemistry_prep_notes,
            cross_process_confirmed=True,
            steps=base_input.steps,
            result_notes=base_input.result_notes,
        )
        created = create_dev_session_use_case(deps, confirmed_input)
        assert created.cross_process_confirmed is True
        assert created.film_roll_ids == ("roll-cross",)
    finally:
        deps.repository.close()


def test_manual_mode_saves_completed_and_develops_sheet_holder(
    tmp_sqlite_url: str,
    fixed_now_ms: int,
) -> None:
    """Guarda en modo Manual como Completada y transiciona la placa a Revelado.

    See: REQ-040 (AC-040.1), INV-02
    """
    clock = FakeClock(fixed_now_ms)
    deps = _build_deps(tmp_sqlite_url, clock)
    try:
        initialize_application_storage(deps)
        process, formula = _find_process_and_formula(deps)
        stock = _find_stock_for_process(deps, process.id)
        fmt_lf = _find_format(deps, AnalogFormatCategory.LARGE_FORMAT)

        sheet = _make_exposed_roll(
            roll_id="sheet-4x5",
            code="4X5-2026-001",
            stock=stock,
            negative_format=fmt_lf,
            modality=FilmModality.SHEET_HOLDER,
            expected_exposures=1,
            now_iso=clock.now_iso(),
        )
        deps.repository.commit_batch(WriteBatch(film_rolls=(sheet,)))

        manual_input = CreateDevSessionInput(
            mode=DevRecordMode.MANUAL,
            film_roll_ids=("sheet-4x5",),
            process_id=process.id,
            formula_id=formula.id,
            dilution="1+3",
            actual_temp_c=20.0,
            push_pull_stops=1.0,
            chemistry_prep_notes="Bandeja individual 4x5",
            cross_process_confirmed=False,
            steps=(
                DevSessionStepInput(
                    name="Revelador",
                    planned_duration_seconds=480,
                    actual_duration_seconds=500,
                    agitation_notes="Continua suave",
                    agitation_config=None,
                ),
            ),
            result_notes="Placa nítida sin marcas de borde",
        )

        created = create_dev_session_use_case(deps, manual_input)
        assert created.status is DevSessionStatus.COMPLETED
        assert created.timer_state is None
        assert created.completed_at == clock.now_iso()
        assert created.steps[0].status is DevStepStatus.COMPLETED
        assert created.steps[0].actual_duration_ms == 500_000

        dataset = deps.repository.load_dataset()
        reloaded_sheet = next(roll for roll in dataset.film_rolls if roll.id == "sheet-4x5")
        assert reloaded_sheet.status is FilmRollStatus.DEVELOPED
        assert reloaded_sheet.dev_session_id == created.id
    finally:
        deps.repository.close()


def test_timer_and_complete_raise_not_found_for_unknown_session(
    tmp_sqlite_url: str,
    fixed_now_ms: int,
) -> None:
    """Lanza ``EntityNotFoundError`` al operar sobre una sesión inexistente.

    See: REQ-037, REQ-041
    """
    clock = FakeClock(fixed_now_ms)
    deps = _build_deps(tmp_sqlite_url, clock)
    try:
        initialize_application_storage(deps)
        with pytest.raises(EntityNotFoundError):
            start_dev_timer_use_case(deps, "missing-id")
        with pytest.raises(EntityNotFoundError):
            complete_dev_session_use_case(deps, "missing-id")
    finally:
        deps.repository.close()
