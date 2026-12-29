"""Router SSR para la cola de revelado pendiente, alta de tandas e historial.

Expone las rutas web en ``/revelado`` delegando toda la lógica de negocio a
``dev_session_use_cases`` y ``selectors`` sin ejecutar SQL ni exponer rutas
``DELETE`` (``INV-07``).

See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-034.1, AC-035.1, AC-036.1,
    AC-036.2, AC-040.1), NFR-004, NFR-008
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated
from urllib.parse import quote_plus

from fastapi import APIRouter, Depends, Form, Query, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.dev_session_use_cases import (
    create_dev_session_use_case,
)
from camera_studio.application.selectors import select_pending_dev_rolls
from camera_studio.application.services import AppDependencies
from camera_studio.domain.dev_session_rules import (
    CreateDevSessionInput,
    DevSessionStepInput,
)
from camera_studio.domain.errors import CrossProcessConfirmationError, DomainError
from camera_studio.domain.types import (
    AgitationConfig,
    CameraStudioDataset,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSessionStatus,
    EntityId,
    RecordStatus,
)
from camera_studio.ui.template_engine import render_page

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]

router = APIRouter(tags=["UI Revelado"])


@dataclass(frozen=True, slots=True)
class PendingRollView:
    """Vista enriquecida de un rollo o placa pendiente de revelar.

    See: REQ-034 (AC-034.1)
    """

    id: EntityId
    code: str
    stock_name: str
    format_name: str
    modality: str
    recommended_process_id: EntityId
    recommended_process_name: str
    nominal_iso: int | None
    planned_effective_iso: int
    holder_label: str
    session_id: EntityId | None


@dataclass(frozen=True, slots=True)
class EditableStepView:
    """Fila de paso editable precargada en el formulario de nueva tanda.

    See: REQ-035 (AC-035.1), REQ-040 (AC-040.1)
    """

    name: str
    planned_duration_seconds: str
    actual_duration_seconds: str
    agitation_notes: str
    agitation_initial_seconds: str
    agitation_interval_seconds: str
    agitation_duration_seconds: str


@dataclass(frozen=True, slots=True)
class DevHistoryItemView:
    """Fila de presentación para el historial de sesiones de revelado.

    See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-040.1)
    """

    id: EntityId
    started_at: str
    process_name: str
    formula_name: str
    roll_codes: tuple[str, ...]
    mode: DevRecordMode
    status: DevSessionStatus
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    result_notes: str
    is_active_timer: bool


def _is_truthy(value: str) -> bool:
    """Interpreta valores de checkbox HTML como booleano."""
    return value.strip().lower() in {"1", "true", "on", "yes", "si", "sí"}


def _parse_int_field(raw: str, label: str, *, allow_empty: bool = False) -> int | None:
    """Convierte un campo de formulario textual a entero válido."""
    cleaned = raw.strip()
    if not cleaned:
        if allow_empty:
            return None
        raise ValueError(f"El campo '{label}' es obligatorio y debe ser un número entero.")
    try:
        return int(cleaned)
    except ValueError as exc:
        raise ValueError(f"El campo '{label}' debe ser un número entero válido.") from exc


def _parse_float_field(raw: str, label: str, *, default: float | None = None) -> float:
    """Convierte un campo de formulario textual a número decimal válido."""
    cleaned = raw.strip().replace(",", ".")
    if not cleaned:
        if default is not None:
            return default
        raise ValueError(f"El campo '{label}' es obligatorio y debe ser un número válido.")
    try:
        return float(cleaned)
    except ValueError as exc:
        raise ValueError(f"El campo '{label}' debe ser un número válido.") from exc


def _steps_from_formula(formula: DevFormula) -> list[EditableStepView]:
    """Convierte los pasos base de una fórmula en filas editables para SSR/HTMX."""
    ordered = sorted(formula.steps, key=lambda step: step.order)
    rows: list[EditableStepView] = []
    for step in ordered:
        cfg = step.agitation_config
        rows.append(
            EditableStepView(
                name=step.name,
                planned_duration_seconds=str(step.duration_seconds),
                actual_duration_seconds="",
                agitation_notes=step.agitation_notes,
                agitation_initial_seconds=str(cfg.initial_seconds) if cfg is not None else "",
                agitation_interval_seconds=str(cfg.interval_seconds) if cfg is not None else "",
                agitation_duration_seconds=str(cfg.duration_seconds) if cfg is not None else "",
            )
        )
    return rows


def _collect_pending_roll_views(dataset: CameraStudioDataset) -> list[PendingRollView]:
    """Construye la lista enriquecida de rollos/placas pendientes de revelado."""
    pending_rolls = select_pending_dev_rolls(dataset)
    stocks_by_id = {stock.id: stock for stock in dataset.film_stocks}
    formats_by_id = {fmt.id: fmt for fmt in dataset.negative_formats}
    processes_by_id = {proc.id: proc for proc in dataset.dev_processes}

    views: list[PendingRollView] = []
    for roll in pending_rolls:
        stock = stocks_by_id.get(roll.film_stock_id)
        fmt = formats_by_id.get(roll.format_id)
        rec_process = (
            processes_by_id.get(stock.recommended_process_id)
            if stock is not None
            else None
        )
        views.append(
            PendingRollView(
                id=roll.id,
                code=roll.code,
                stock_name=stock.name if stock is not None else "Película desconocida",
                format_name=fmt.name if fmt is not None else roll.format_category.value,
                modality=roll.modality.value,
                recommended_process_id=(
                    stock.recommended_process_id if stock is not None else ""
                ),
                recommended_process_name=(
                    rec_process.name if rec_process is not None else "Sin proceso"
                ),
                nominal_iso=stock.nominal_iso if stock is not None else None,
                planned_effective_iso=roll.planned_effective_iso,
                holder_label=roll.holder_label,
                session_id=roll.session_id,
            )
        )
    return views


def _collect_history_views(dataset: CameraStudioDataset) -> list[DevHistoryItemView]:
    """Construye el historial de sesiones de revelado ordenado por ``started_at`` desc."""
    processes_by_id = {proc.id: proc.name for proc in dataset.dev_processes}
    formulas_by_id = {formula.id: formula.name for formula in dataset.dev_formulas}
    rolls_by_id = {roll.id: roll.code for roll in dataset.film_rolls}

    ordered = sorted(dataset.dev_sessions, key=lambda item: item.started_at, reverse=True)
    return [
        DevHistoryItemView(
            id=session.id,
            started_at=session.started_at,
            process_name=processes_by_id.get(session.process_id, "Proceso desconocido"),
            formula_name=formulas_by_id.get(session.formula_id, "Fórmula desconocida"),
            roll_codes=tuple(
                rolls_by_id.get(roll_id, roll_id) for roll_id in session.film_roll_ids
            ),
            mode=session.mode,
            status=session.status,
            dilution=session.dilution,
            actual_temp_c=session.actual_temp_c,
            push_pull_stops=session.push_pull_stops,
            result_notes=session.result_notes,
            is_active_timer=(
                session.mode is DevRecordMode.TIMER
                and session.status in (DevSessionStatus.IN_PROGRESS, DevSessionStatus.PAUSED)
            ),
        )
        for session in ordered
    ]


def _pick_default_formula(
    active_processes: list[DevProcess],
    active_formulas: list[DevFormula],
) -> DevFormula | None:
    """Selecciona la primera fórmula activa coherente con el primer proceso activo."""
    if not active_formulas:
        return None
    if active_processes:
        first_process_id = active_processes[0].id
        for formula in active_formulas:
            if formula.process_id == first_process_id:
                return formula
    return active_formulas[0]


def _build_developing_context(
    dataset: CameraStudioDataset,
    *,
    selected_roll_ids: list[str] | None = None,
    selected_process_id: str | None = None,
    selected_formula_id: str | None = None,
    mode: str = DevRecordMode.TIMER.value,
    dilution: str | None = None,
    actual_temp_c: str | None = None,
    push_pull_stops: str = "0",
    chemistry_prep_notes: str = "",
    result_notes: str = "",
    step_rows: list[EditableStepView] | None = None,
    cross_process_warning: str | None = None,
    mismatched_roll_codes: tuple[str, ...] = (),
    cross_process_confirmed: bool = False,
    error_message: str | None = None,
    success_message: str | None = None,
) -> dict[str, object]:
    """Construye el contexto completo de la plantilla ``developing.html``."""
    active_processes = [
        proc for proc in dataset.dev_processes if proc.status is RecordStatus.ACTIVE
    ]
    active_formulas = [
        formula for formula in dataset.dev_formulas if formula.status is RecordStatus.ACTIVE
    ]

    default_formula = _pick_default_formula(active_processes, active_formulas)
    resolved_formula: DevFormula | None = None
    if selected_formula_id is not None:
        resolved_formula = next(
            (item for item in active_formulas if item.id == selected_formula_id),
            None,
        )
    elif default_formula is not None:
        resolved_formula = default_formula

    if selected_process_id is not None:
        resolved_process_id = selected_process_id
    elif resolved_formula is not None:
        resolved_process_id = resolved_formula.process_id
    elif active_processes:
        resolved_process_id = active_processes[0].id
    else:
        resolved_process_id = ""

    resolved_formula_id = (
        selected_formula_id
        if selected_formula_id is not None
        else (resolved_formula.id if resolved_formula is not None else "")
    )

    resolved_dilution = (
        dilution
        if dilution is not None
        else (resolved_formula.base_dilution if resolved_formula is not None else "")
    )
    resolved_temp = (
        actual_temp_c
        if actual_temp_c is not None
        else (str(resolved_formula.target_temp_c) if resolved_formula is not None else "20")
    )
    resolved_steps = (
        step_rows
        if step_rows is not None
        else (_steps_from_formula(resolved_formula) if resolved_formula is not None else [])
    )

    return {
        "active_nav": "developing",
        "pending_rolls": _collect_pending_roll_views(dataset),
        "dev_history": _collect_history_views(dataset),
        "active_processes": active_processes,
        "active_formulas": active_formulas,
        "selected_roll_ids": set(selected_roll_ids or []),
        "selected_process_id": resolved_process_id,
        "selected_formula_id": resolved_formula_id,
        "mode": mode,
        "dilution": resolved_dilution,
        "actual_temp_c": resolved_temp,
        "push_pull_stops": push_pull_stops,
        "chemistry_prep_notes": chemistry_prep_notes,
        "result_notes": result_notes,
        "step_rows": resolved_steps,
        "cross_process_warning": cross_process_warning,
        "mismatched_roll_codes": mismatched_roll_codes,
        "cross_process_confirmed": cross_process_confirmed,
        "error_message": error_message,
        "success_message": success_message,
        "formula_error": None,
    }


def _render_formula_steps_partial(
    request: Request,
    deps: AppDependencies,
    formula_id: str | None,
) -> HTMLResponse:
    """Renderiza el fragmento HTMX con dilución, temperatura y pasos de una fórmula."""
    cleaned_id = (formula_id or "").strip()
    if not cleaned_id:
        return render_page(
            request,
            "developing.html",
            {
                "dilution": "",
                "actual_temp_c": "20",
                "step_rows": [],
                "formula_error": None,
            },
            deps,
            hx_partial="formula_steps",
        )

    dataset = deps.repository.load_dataset()
    formula = next((item for item in dataset.dev_formulas if item.id == cleaned_id), None)
    if formula is None:
        return render_page(
            request,
            "developing.html",
            {
                "dilution": "",
                "actual_temp_c": "20",
                "step_rows": [],
                "formula_error": f"No se encontró la fórmula de revelado '{cleaned_id}'.",
            },
            deps,
            status_code=status.HTTP_404_NOT_FOUND,
            hx_partial="formula_steps",
        )

    return render_page(
        request,
        "developing.html",
        {
            "dilution": formula.base_dilution,
            "actual_temp_c": str(formula.target_temp_c),
            "step_rows": _steps_from_formula(formula),
            "formula_error": None,
            "selected_formula_id": formula.id,
        },
        deps,
        hx_partial="formula_steps",
    )


def _get_at(values: list[str], index: int) -> str:
    """Obtiene un elemento seguro por índice o cadena vacía si no existe."""
    return values[index] if index < len(values) else ""


def _build_step_rows_from_form(
    names: list[str],
    planned_seconds: list[str],
    actual_seconds: list[str],
    agitation_notes: list[str],
    agitation_initial: list[str],
    agitation_interval: list[str],
    agitation_duration: list[str],
) -> list[EditableStepView]:
    """Reconstruye filas editables desde los datos POST para preservarlos ante errores."""
    count = max(
        len(names),
        len(planned_seconds),
        len(actual_seconds),
        len(agitation_notes),
        len(agitation_initial),
        len(agitation_interval),
        len(agitation_duration),
        0,
    )
    return [
        EditableStepView(
            name=_get_at(names, idx),
            planned_duration_seconds=_get_at(planned_seconds, idx),
            actual_duration_seconds=_get_at(actual_seconds, idx),
            agitation_notes=_get_at(agitation_notes, idx),
            agitation_initial_seconds=_get_at(agitation_initial, idx),
            agitation_interval_seconds=_get_at(agitation_interval, idx),
            agitation_duration_seconds=_get_at(agitation_duration, idx),
        )
        for idx in range(count)
    ]


def _parse_step_inputs(
    rows: list[EditableStepView],
    record_mode: DevRecordMode,
) -> tuple[DevSessionStepInput, ...]:
    """Convierte filas editables de formulario en ``DevSessionStepInput`` validables."""
    parsed: list[DevSessionStepInput] = []
    for idx, row in enumerate(rows):
        if not row.name.strip() and not row.planned_duration_seconds.strip():
            continue
        planned = _parse_int_field(
            row.planned_duration_seconds,
            f"Duración planificada del paso #{idx + 1}",
        )
        assert planned is not None

        actual: int | None = None
        if record_mode is DevRecordMode.MANUAL and row.actual_duration_seconds.strip():
            actual = _parse_int_field(
                row.actual_duration_seconds,
                f"Duración real del paso #{idx + 1}",
                allow_empty=True,
            )

        agitation_config: AgitationConfig | None = None
        has_any_agitation_num = any(
            val.strip()
            for val in (
                row.agitation_initial_seconds,
                row.agitation_interval_seconds,
                row.agitation_duration_seconds,
            )
        )
        if has_any_agitation_num:
            init_s = (
                _parse_int_field(
                    row.agitation_initial_seconds,
                    f"Agitación inicial del paso #{idx + 1}",
                )
                if row.agitation_initial_seconds.strip()
                else 0
            )
            interval_s = (
                _parse_int_field(
                    row.agitation_interval_seconds,
                    f"Intervalo de agitación del paso #{idx + 1}",
                )
                if row.agitation_interval_seconds.strip()
                else 0
            )
            duration_s = (
                _parse_int_field(
                    row.agitation_duration_seconds,
                    f"Duración de agitación del paso #{idx + 1}",
                )
                if row.agitation_duration_seconds.strip()
                else 0
            )
            assert init_s is not None and interval_s is not None and duration_s is not None
            agitation_config = AgitationConfig(
                initial_seconds=init_s,
                interval_seconds=interval_s,
                duration_seconds=duration_s,
            )

        parsed.append(
            DevSessionStepInput(
                name=row.name,
                planned_duration_seconds=planned,
                agitation_notes=row.agitation_notes,
                agitation_config=agitation_config,
                actual_duration_seconds=actual,
            )
        )
    return tuple(parsed)


@router.get("/revelado", response_class=HTMLResponse)
def developing_page(
    request: Request,
    deps: Deps,
    msg: Annotated[str | None, Query()] = None,
) -> HTMLResponse:
    """Renderiza la cola de pendientes, el formulario de tanda y el historial.

    See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-034.1, AC-035.1, AC-036.1,
        AC-036.2, AC-040.1), NFR-004, NFR-008
    """
    dataset = deps.repository.load_dataset()
    context = _build_developing_context(dataset, success_message=msg)
    return render_page(request, "developing.html", context, deps)


@router.get("/revelado/formula-pasos", response_class=HTMLResponse)
def formula_steps_query_partial(
    request: Request,
    deps: Deps,
    formula_id: Annotated[str | None, Query()] = None,
) -> HTMLResponse:
    """Retorna el fragmento HTMX de pasos usando ``formula_id`` como query param.

    See: REQ-035 (AC-035.1), NFR-004, NFR-008
    """
    return _render_formula_steps_partial(request, deps, formula_id)


@router.get("/revelado/formula-pasos/{formula_id}", response_class=HTMLResponse)
def formula_steps_partial(
    request: Request,
    formula_id: EntityId,
    deps: Deps,
) -> HTMLResponse:
    """Retorna el fragmento HTMX precargando dilución, temperatura y pasos de la fórmula.

    See: REQ-035 (AC-035.1), NFR-004, NFR-008
    """
    return _render_formula_steps_partial(request, deps, formula_id)


@router.post("/revelado/sesiones", response_model=None)
def create_dev_session_submit(
    request: Request,
    deps: Deps,
    film_roll_ids: Annotated[list[str] | None, Form()] = None,
    mode: Annotated[str, Form()] = DevRecordMode.TIMER.value,
    process_id: Annotated[str, Form()] = "",
    formula_id: Annotated[str, Form()] = "",
    dilution: Annotated[str, Form()] = "",
    actual_temp_c: Annotated[str, Form()] = "",
    push_pull_stops: Annotated[str, Form()] = "0",
    chemistry_prep_notes: Annotated[str, Form()] = "",
    result_notes: Annotated[str, Form()] = "",
    cross_process_confirmed: Annotated[str, Form()] = "",
    step_name: Annotated[list[str] | None, Form()] = None,
    step_planned_seconds: Annotated[list[str] | None, Form()] = None,
    step_actual_seconds: Annotated[list[str] | None, Form()] = None,
    step_agitation_notes: Annotated[list[str] | None, Form()] = None,
    step_agitation_initial: Annotated[list[str] | None, Form()] = None,
    step_agitation_interval: Annotated[list[str] | None, Form()] = None,
    step_agitation_duration: Annotated[list[str] | None, Form()] = None,
) -> Response:
    """Crea una tanda de revelado en modo Temporizador o Manual desde el formulario SSR.

    Ante ``CrossProcessConfirmationError`` responde ``409`` mostrando la advertencia
    visible con los códigos afectados y preservando todos los campos enviados para
    su confirmación explícita (``AC-036.1``).

    See: REQ-034..REQ-036, REQ-040, REQ-041 (AC-034.1, AC-035.1, AC-036.1,
        AC-036.2, AC-040.1), NFR-004, NFR-008
    """
    selected_rolls = list(film_roll_ids or [])
    confirmed = _is_truthy(cross_process_confirmed)
    step_rows = _build_step_rows_from_form(
        names=list(step_name or []),
        planned_seconds=list(step_planned_seconds or []),
        actual_seconds=list(step_actual_seconds or []),
        agitation_notes=list(step_agitation_notes or []),
        agitation_initial=list(step_agitation_initial or []),
        agitation_interval=list(step_agitation_interval or []),
        agitation_duration=list(step_agitation_duration or []),
    )

    try:
        try:
            record_mode = DevRecordMode(mode)
        except ValueError as exc:
            raise ValueError(f"Modo de revelado inválido: '{mode}'.") from exc

        temp_c = _parse_float_field(actual_temp_c, "Temperatura real (°C)")
        push_pull = _parse_float_field(push_pull_stops, "Push / Pull (stops)", default=0.0)
        step_inputs = _parse_step_inputs(step_rows, record_mode)

        create_input = CreateDevSessionInput(
            mode=record_mode,
            film_roll_ids=tuple(selected_rolls),
            process_id=process_id.strip(),
            formula_id=formula_id.strip(),
            dilution=dilution,
            actual_temp_c=temp_c,
            push_pull_stops=push_pull,
            chemistry_prep_notes=chemistry_prep_notes,
            cross_process_confirmed=confirmed,
            steps=step_inputs,
            result_notes=result_notes,
        )
        dev_session = create_dev_session_use_case(deps, create_input)
    except CrossProcessConfirmationError as exc:
        dataset = deps.repository.load_dataset()
        context = _build_developing_context(
            dataset,
            selected_roll_ids=selected_rolls,
            selected_process_id=process_id,
            selected_formula_id=formula_id,
            mode=mode,
            dilution=dilution,
            actual_temp_c=actual_temp_c,
            push_pull_stops=push_pull_stops,
            chemistry_prep_notes=chemistry_prep_notes,
            result_notes=result_notes,
            step_rows=step_rows,
            cross_process_warning=exc.message,
            mismatched_roll_codes=exc.mismatched_roll_codes,
            cross_process_confirmed=False,
        )
        return render_page(
            request,
            "developing.html",
            context,
            deps,
            status_code=status.HTTP_409_CONFLICT,
        )
    except DomainError as exc:
        dataset = deps.repository.load_dataset()
        context = _build_developing_context(
            dataset,
            selected_roll_ids=selected_rolls,
            selected_process_id=process_id,
            selected_formula_id=formula_id,
            mode=mode,
            dilution=dilution,
            actual_temp_c=actual_temp_c,
            push_pull_stops=push_pull_stops,
            chemistry_prep_notes=chemistry_prep_notes,
            result_notes=result_notes,
            step_rows=step_rows,
            cross_process_confirmed=confirmed,
            error_message=exc.message,
        )
        return render_page(
            request,
            "developing.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )
    except ValueError as exc:
        dataset = deps.repository.load_dataset()
        context = _build_developing_context(
            dataset,
            selected_roll_ids=selected_rolls,
            selected_process_id=process_id,
            selected_formula_id=formula_id,
            mode=mode,
            dilution=dilution,
            actual_temp_c=actual_temp_c,
            push_pull_stops=push_pull_stops,
            chemistry_prep_notes=chemistry_prep_notes,
            result_notes=result_notes,
            step_rows=step_rows,
            cross_process_confirmed=confirmed,
            error_message=str(exc),
        )
        return render_page(
            request,
            "developing.html",
            context,
            deps,
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    if dev_session.mode is DevRecordMode.TIMER:
        return RedirectResponse(
            url=f"/revelado/{dev_session.id}/temporizador",
            status_code=status.HTTP_303_SEE_OTHER,
        )

    message = quote_plus(
        "Sesión de revelado manual registrada y rollos/placas marcados como Revelado."
    )
    return RedirectResponse(
        url=f"/revelado?msg={message}",
        status_code=status.HTTP_303_SEE_OTHER,
    )
