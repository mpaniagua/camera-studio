"""Reglas puras de dominio para sesiones de revelado casero.

Implementa la detección de proceso cruzado, creación de tandas en modo
``Temporizador`` o ``Manual`` (multi-formato y multi-modalidad), protección
contra doble revelado activo y cierre atómico con transición de rollos/placas
a estado ``Revelado`` (``INV-02``).

See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-035.1, AC-036.1, AC-036.2,
    AC-040.1, AC-041.1), INV-02
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, replace

from camera_studio.domain.errors import (
    CrossProcessConfirmationError,
    DomainErrorCode,
    EntityNotFoundError,
    InvalidStateTransitionError,
    RollAssignmentError,
    ValidationError,
)
from camera_studio.domain.film_roll_rules import assert_valid_film_roll_transition
from camera_studio.domain.timer_engine import compute_timer_snapshot
from camera_studio.domain.types import (
    AgitationConfig,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
    EntityId,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    IsoTimestamp,
    RecordStatus,
)


@dataclass(frozen=True, slots=True)
class DevSessionStepInput:
    """Datos de entrada para un paso efectivo dentro de una sesión de revelado.

    See: REQ-035 (AC-035.1), REQ-040 (AC-040.1)
    """

    name: str
    planned_duration_seconds: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    actual_duration_seconds: int | None = None
    id: EntityId | None = None


@dataclass(frozen=True, slots=True)
class CreateDevSessionInput:
    """Datos de entrada para crear una sesión de revelado casero.

    See: REQ-034..REQ-036, REQ-040 (AC-035.1, AC-036.1, AC-036.2, AC-040.1), INV-02
    """

    mode: DevRecordMode
    film_roll_ids: tuple[EntityId, ...]
    process_id: EntityId
    formula_id: EntityId
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    chemistry_prep_notes: str
    cross_process_confirmed: bool
    steps: tuple[DevSessionStepInput, ...]
    result_notes: str


def _is_valid_int(value: object) -> bool:
    """Verifica que un valor sea un entero real (excluyendo booleanos)."""
    return isinstance(value, int) and not isinstance(value, bool)


def _validate_agitation_config(config: AgitationConfig, step_index: int) -> None:
    """Valida los parámetros estructurados de una pauta de agitación."""
    if not _is_valid_int(config.initial_seconds) or config.initial_seconds < 0:
        raise ValidationError(
            f"La agitación inicial del paso #{step_index + 1} debe ser un entero >= 0.",
            {"step_index": step_index, "initial_seconds": config.initial_seconds},
        )
    if not _is_valid_int(config.interval_seconds) or config.interval_seconds < 0:
        raise ValidationError(
            f"El intervalo de agitación del paso #{step_index + 1} debe ser un entero >= 0.",
            {"step_index": step_index, "interval_seconds": config.interval_seconds},
        )
    if not _is_valid_int(config.duration_seconds) or config.duration_seconds < 0:
        raise ValidationError(
            f"La duración de agitación del paso #{step_index + 1} debe ser un entero >= 0.",
            {"step_index": step_index, "duration_seconds": config.duration_seconds},
        )
    if config.interval_seconds == 0 and config.duration_seconds != 0:
        raise ValidationError(
            f"El paso #{step_index + 1} no puede definir duración de agitación "
            "si el intervalo es 0.",
            {
                "step_index": step_index,
                "interval_seconds": config.interval_seconds,
                "duration_seconds": config.duration_seconds,
            },
        )
    if config.interval_seconds > 0 and config.duration_seconds > config.interval_seconds:
        raise ValidationError(
            f"La duración de agitación del paso #{step_index + 1} no puede superar el intervalo.",
            {
                "step_index": step_index,
                "interval_seconds": config.interval_seconds,
                "duration_seconds": config.duration_seconds,
            },
        )


def _build_session_steps(
    step_inputs: tuple[DevSessionStepInput, ...],
    step_ids: Sequence[EntityId],
    mode: DevRecordMode,
) -> tuple[DevSessionStep, ...]:
    """Valida e instancia los pasos efectivos de una sesión de revelado."""
    if not step_inputs:
        raise ValidationError("La sesión de revelado debe incluir al menos un paso.")

    step_id_iter = iter(step_ids)
    built_steps: list[DevSessionStep] = []

    for idx, step_input in enumerate(step_inputs):
        clean_name = step_input.name.strip()
        if not clean_name:
            raise ValidationError(
                f"El nombre del paso #{idx + 1} no puede estar vacío.",
                {"step_index": idx},
            )
        if (
            not _is_valid_int(step_input.planned_duration_seconds)
            or step_input.planned_duration_seconds <= 0
        ):
            raise ValidationError(
                f"La duración planificada del paso '{clean_name}' debe ser un entero positivo.",
                {
                    "step_index": idx,
                    "planned_duration_seconds": step_input.planned_duration_seconds,
                },
            )
        if step_input.agitation_config is not None:
            _validate_agitation_config(step_input.agitation_config, idx)

        if step_input.id is not None:
            resolved_id = step_input.id
        else:
            try:
                resolved_id = next(step_id_iter)
            except StopIteration as exc:
                raise ValidationError(
                    "No se proporcionaron suficientes identificadores para los pasos de revelado.",
                    {"step_index": idx, "required_steps": len(step_inputs)},
                ) from exc

        if mode is DevRecordMode.MANUAL:
            if step_input.actual_duration_seconds is not None:
                if (
                    not _is_valid_int(step_input.actual_duration_seconds)
                    or step_input.actual_duration_seconds < 0
                ):
                    raise ValidationError(
                        f"La duración real del paso '{clean_name}' debe ser un entero >= 0.",
                        {
                            "step_index": idx,
                            "actual_duration_seconds": step_input.actual_duration_seconds,
                        },
                    )
                actual_duration_ms = step_input.actual_duration_seconds * 1000
            else:
                actual_duration_ms = step_input.planned_duration_seconds * 1000
            step_status = DevStepStatus.COMPLETED
        else:
            actual_duration_ms = 0
            step_status = DevStepStatus.PENDING

        built_steps.append(
            DevSessionStep(
                id=resolved_id,
                order=idx + 1,
                name=clean_name,
                planned_duration_seconds=step_input.planned_duration_seconds,
                actual_duration_ms=actual_duration_ms,
                agitation_notes=step_input.agitation_notes.strip(),
                agitation_config=step_input.agitation_config,
                status=step_status,
            )
        )

    return tuple(built_steps)


def detect_cross_process_rolls(
    roll_ids: Sequence[EntityId],
    target_process_id: EntityId,
    film_rolls: Sequence[FilmRoll],
    film_stocks: Sequence[FilmStock],
) -> tuple[FilmRoll, ...]:
    """Detecta los rollos/placas cuyo proceso recomendado difiere del proceso destino.

    Retorna los rollos incompatibles preservando el orden de ``roll_ids``.

    See: REQ-036 (AC-036.1)
    """
    rolls_by_id = {roll.id: roll for roll in film_rolls}
    stocks_by_id = {stock.id: stock for stock in film_stocks}
    mismatched: list[FilmRoll] = []

    for roll_id in roll_ids:
        roll = rolls_by_id.get(roll_id)
        if roll is None:
            raise EntityNotFoundError("el rollo o placa", roll_id)
        stock = stocks_by_id.get(roll.film_stock_id)
        if stock is None:
            raise EntityNotFoundError("el tipo de película", roll.film_stock_id)
        if stock.recommended_process_id != target_process_id:
            mismatched.append(roll)

    return tuple(mismatched)


def create_dev_session(
    dev_session_id: EntityId,
    data: CreateDevSessionInput,
    step_ids: Sequence[EntityId],
    film_rolls: Sequence[FilmRoll],
    film_stocks: Sequence[FilmStock],
    processes: Sequence[DevProcess],
    formulas: Sequence[DevFormula],
    existing_dev_sessions: Sequence[DevSession],
    now_ms: int,
    now_iso: IsoTimestamp,
) -> tuple[DevSession, tuple[FilmRoll, ...]]:
    """Crea una sesión de revelado en modo ``Temporizador`` o ``Manual``.

    Permite combinar múltiples formatos y modalidades (`35mm`, `120`, `4×5"`).
    Exige que todos los rollos/placas estén en ``Expuesto (Por revelar)``, no
    pertenezcan a otra sesión de revelado activa y confirma explícitamente
    cualquier proceso cruzado.

    En modo ``Manual``, completa la sesión de inmediato y transiciona
    atómicamente todos los rollos/placas a ``Revelado`` (``INV-02``).

    See: REQ-034..REQ-036, REQ-040 (AC-035.1, AC-036.1, AC-036.2, AC-040.1), INV-02
    """
    if not data.film_roll_ids:
        raise ValidationError("Debe seleccionar al menos un rollo o placa para revelar.")
    if len(set(data.film_roll_ids)) != len(data.film_roll_ids):
        raise ValidationError("La tanda de revelado contiene rollos o placas duplicados.")

    rolls_by_id = {roll.id: roll for roll in film_rolls}
    active_roll_ids: set[EntityId] = {
        roll_id
        for existing in existing_dev_sessions
        if existing.status in (DevSessionStatus.IN_PROGRESS, DevSessionStatus.PAUSED)
        for roll_id in existing.film_roll_ids
    }

    selected_rolls: list[FilmRoll] = []
    for roll_id in data.film_roll_ids:
        roll = rolls_by_id.get(roll_id)
        if roll is None:
            raise EntityNotFoundError("el rollo o placa", roll_id)
        if roll.status is not FilmRollStatus.EXPOSED:
            raise InvalidStateTransitionError(
                roll.status.value,
                FilmRollStatus.DEVELOPED.value,
                reason=(
                    f"El rollo o placa '{roll.code}' debe estar en estado "
                    f"'{FilmRollStatus.EXPOSED.value}' para incluirse en un revelado."
                ),
            )
        if roll.id in active_roll_ids:
            raise RollAssignmentError(
                DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION,
                f"El rollo o placa '{roll.code}' ya tiene una sesión de revelado activa.",
                {"roll_id": roll.id, "roll_code": roll.code},
            )
        selected_rolls.append(roll)

    process = next((item for item in processes if item.id == data.process_id), None)
    if process is None:
        raise EntityNotFoundError("el proceso de revelado", data.process_id)
    if process.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"El proceso de revelado '{process.name}' está archivado y no puede usarse.",
            {"process_id": process.id, "status": process.status.value},
        )

    formula = next((item for item in formulas if item.id == data.formula_id), None)
    if formula is None:
        raise EntityNotFoundError("la fórmula de revelado", data.formula_id)
    if formula.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"La fórmula de revelado '{formula.name}' está archivada y no puede usarse.",
            {"formula_id": formula.id, "status": formula.status.value},
        )
    if formula.process_id != process.id:
        raise ValidationError(
            f"La fórmula '{formula.name}' no pertenece al proceso '{process.name}'.",
            {
                "formula_id": formula.id,
                "formula_process_id": formula.process_id,
                "target_process_id": process.id,
            },
        )

    if isinstance(data.actual_temp_c, bool) or not math.isfinite(data.actual_temp_c):
        raise ValidationError(
            "La temperatura de revelado debe ser un número finito válido.",
            {"actual_temp_c": data.actual_temp_c},
        )
    if isinstance(data.push_pull_stops, bool) or not math.isfinite(data.push_pull_stops):
        raise ValidationError(
            "El ajuste push/pull debe ser un número finito válido.",
            {"push_pull_stops": data.push_pull_stops},
        )

    built_steps = _build_session_steps(data.steps, step_ids, data.mode)

    mismatched_rolls = detect_cross_process_rolls(
        data.film_roll_ids,
        process.id,
        selected_rolls,
        film_stocks,
    )
    if mismatched_rolls and not data.cross_process_confirmed:
        raise CrossProcessConfirmationError(
            tuple(roll.code for roll in mismatched_rolls),
            process.name,
        )

    if data.mode is DevRecordMode.MANUAL:
        status = DevSessionStatus.COMPLETED
        timer_state: DevTimerState | None = None
        completed_at: IsoTimestamp | None = now_iso
        updated_rolls = []
        for roll in selected_rolls:
            assert_valid_film_roll_transition(roll.status, FilmRollStatus.DEVELOPED)
            updated_rolls.append(
                replace(
                    roll,
                    status=FilmRollStatus.DEVELOPED,
                    dev_session_id=dev_session_id,
                    updated_at=now_iso,
                )
            )
    else:
        status = DevSessionStatus.PAUSED
        timer_state = DevTimerState(
            active_step_index=0,
            segment_started_at_ms=None,
            accumulated_before_segment_ms=0,
            last_updated_at_ms=now_ms,
        )
        completed_at = None
        updated_rolls = [
            replace(
                roll,
                dev_session_id=dev_session_id,
                updated_at=now_iso,
            )
            for roll in selected_rolls
        ]

    dev_session = DevSession(
        id=dev_session_id,
        mode=data.mode,
        status=status,
        film_roll_ids=data.film_roll_ids,
        process_id=process.id,
        formula_id=formula.id,
        dilution=data.dilution.strip(),
        actual_temp_c=float(data.actual_temp_c),
        push_pull_stops=float(data.push_pull_stops),
        chemistry_prep_notes=data.chemistry_prep_notes.strip(),
        cross_process_confirmed=bool(data.cross_process_confirmed),
        steps=built_steps,
        timer_state=timer_state,
        result_notes=data.result_notes.strip(),
        started_at=now_iso,
        completed_at=completed_at,
        created_at=now_iso,
        updated_at=now_iso,
    )
    return dev_session, tuple(updated_rolls)


def complete_dev_session(
    dev_session: DevSession,
    result_notes: str,
    rolls: Sequence[FilmRoll],
    now_ms: int,
    now_iso: IsoTimestamp,
) -> tuple[DevSession, tuple[FilmRoll, ...]]:
    """Completa una sesión de revelado y transiciona sus rollos/placas a ``Revelado``.

    Si la sesión tiene temporizador activo o pausado, congela el tiempo real
    transcurrido del paso activo (sin sobreescribir pasos ya ``Completado`` o
    ``Saltado``).

    See: REQ-041 (AC-041.1), INV-02, INV-08
    """
    if dev_session.status is DevSessionStatus.COMPLETED:
        raise InvalidStateTransitionError(
            dev_session.status.value,
            DevSessionStatus.COMPLETED.value,
            reason="La sesión de revelado ya está completada.",
        )

    rolls_by_id = {roll.id: roll for roll in rolls}
    updated_rolls: list[FilmRoll] = []
    for roll_id in dev_session.film_roll_ids:
        roll = rolls_by_id.get(roll_id)
        if roll is None:
            raise EntityNotFoundError("el rollo o placa", roll_id)
        assert_valid_film_roll_transition(roll.status, FilmRollStatus.DEVELOPED)
        updated_rolls.append(
            replace(
                roll,
                status=FilmRollStatus.DEVELOPED,
                dev_session_id=dev_session.id,
                updated_at=now_iso,
            )
        )

    steps_list = list(dev_session.steps)
    if dev_session.timer_state is not None:
        snapshot = compute_timer_snapshot(dev_session, now_ms)
        active_idx = dev_session.timer_state.active_step_index
        active_step = steps_list[active_idx]
        if active_step.status in (DevStepStatus.IN_PROGRESS, DevStepStatus.PENDING):
            steps_list[active_idx] = replace(
                active_step,
                status=DevStepStatus.COMPLETED,
                actual_duration_ms=snapshot.elapsed_ms,
            )

    completed_session = replace(
        dev_session,
        status=DevSessionStatus.COMPLETED,
        steps=tuple(steps_list),
        timer_state=None,
        result_notes=result_notes.strip(),
        completed_at=now_iso,
        updated_at=now_iso,
    )
    return completed_session, tuple(updated_rolls)
