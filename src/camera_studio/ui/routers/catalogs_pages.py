"""Router SSR para la gestión de los 7 catálogos maestros de Camera Studio.

Expone las vistas y formularios HTML bajo ``/catalogos`` utilizando Jinja2 y
fragmentos HTMX sin exponer rutas ``DELETE`` (``INV-07``) ni ejecutar SQL.

See: REQ-001..REQ-007 (AC-002.1..AC-007.1), NFR-004, NFR-008
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated
from urllib.parse import quote_plus

from fastapi import APIRouter, Depends, Form, Query, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.catalog_use_cases import (
    CatalogKind,
    CatalogRecord,
    save_accessory_type,
    save_dev_formula,
    save_dev_process,
    save_film_manufacturer,
    save_film_stock,
    save_lens_mount,
    save_negative_format,
    set_catalog_record_status,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.catalog_rules import (
    DevFormulaInput,
    FilmStockInput,
    FormulaStepInput,
    NegativeFormatInput,
    SimpleCatalogInput,
)
from camera_studio.domain.errors import DomainError
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    CameraStudioDataset,
    DevFormula,
    EntityId,
    FilmStock,
    FormatCategory,
    NegativeFormat,
    RecordStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Catálogos"])

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


@dataclass(frozen=True, slots=True)
class CatalogTabMeta:
    """Metadatos de presentación para cada pestaña de catálogo maestro.

    See: REQ-001..REQ-007 (AC-002.1..AC-007.1), NFR-008
    """

    slug: str
    catalog_kind: CatalogKind
    label: str
    title: str
    singular: str
    description: str


CATALOG_TABS: tuple[CatalogTabMeta, ...] = (
    CatalogTabMeta(
        slug="formats",
        catalog_kind="negative_formats",
        label="Formatos",
        title="Formatos de Negativo / Sensor",
        singular="formato de negativo/sensor",
        description=(
            "Define formatos analógicos con prefijo de código para rollos/placas "
            "y formatos de sensor digital."
        ),
    ),
    CatalogTabMeta(
        slug="mounts",
        catalog_kind="lens_mounts",
        label="Monturas",
        title="Monturas de Lente",
        singular="montura de lente",
        description="Catálogo de monturas ópticas para cuerpos y lentes intercambiables.",
    ),
    CatalogTabMeta(
        slug="accessory-types",
        catalog_kind="accessory_types",
        label="Tipos de Accesorio",
        title="Tipos de Accesorio",
        singular="tipo de accesorio",
        description="Categorías para organizar filtros, trípodes, fotómetros y chasis.",
    ),
    CatalogTabMeta(
        slug="manufacturers",
        catalog_kind="film_manufacturers",
        label="Fabricantes",
        title="Fabricantes de Película",
        singular="fabricante de película",
        description="Marcas y casas productoras de película fotográfica analógica.",
    ),
    CatalogTabMeta(
        slug="film-stocks",
        catalog_kind="film_stocks",
        label="Películas",
        title="Tipos de Película",
        singular="tipo de película",
        description="Películas analógicas con ISO nominal, proceso recomendado y formatos.",
    ),
    CatalogTabMeta(
        slug="processes",
        catalog_kind="dev_processes",
        label="Procesos",
        title="Procesos de Revelado",
        singular="proceso de revelado",
        description="Procesos químicos como B&N, C-41, E-6, ECN-2 y variantes personalizadas.",
    ),
    CatalogTabMeta(
        slug="formulas",
        catalog_kind="dev_formulas",
        label="Fórmulas",
        title="Fórmulas de Revelado",
        singular="fórmula de revelado",
        description=(
            "Recetas asociadas a un proceso químico con pasos sugeridos y pauta "
            "de agitación opcional."
        ),
    ),
)

_TAB_BY_SLUG: dict[str, CatalogTabMeta] = {tab.slug: tab for tab in CATALOG_TABS}


def _resolve_tab(tab_slug: str) -> CatalogTabMeta:
    """Devuelve los metadatos de la pestaña o usa ``formats`` como respaldo."""
    return _TAB_BY_SLUG.get(tab_slug, CATALOG_TABS[0])


def _get_catalog_records(
    dataset: CameraStudioDataset,
    tab_slug: str,
) -> tuple[CatalogRecord, ...]:
    """Obtiene la tupla de registros correspondiente al catálogo seleccionado."""
    if tab_slug == "formats":
        return dataset.negative_formats
    if tab_slug == "mounts":
        return dataset.lens_mounts
    if tab_slug == "accessory-types":
        return dataset.accessory_types
    if tab_slug == "manufacturers":
        return dataset.film_manufacturers
    if tab_slug == "film-stocks":
        return dataset.film_stocks
    if tab_slug == "processes":
        return dataset.dev_processes
    return dataset.dev_formulas


def _matches_query(
    record: CatalogRecord,
    query: str,
    manufacturers_by_id: dict[EntityId, str],
    processes_by_id: dict[EntityId, str],
) -> bool:
    """Evalúa búsqueda textual insensible a mayúsculas sobre los campos visibles."""
    normalized = query.strip().casefold()
    if not normalized:
        return True

    fields: list[str] = [record.name, record.status.value]
    if isinstance(record, NegativeFormat):
        fields.extend([record.category.value, record.code_prefix or "", record.dimensions])
    elif isinstance(record, FilmStock):
        fields.extend(
            [
                manufacturers_by_id.get(record.manufacturer_id, ""),
                processes_by_id.get(record.recommended_process_id, ""),
                str(record.nominal_iso),
                record.notes,
                " ".join(cat.value for cat in record.available_categories),
            ]
        )
    elif isinstance(record, DevFormula):
        fields.extend(
            [
                processes_by_id.get(record.process_id, ""),
                record.base_dilution,
                record.preparation_notes,
            ]
        )
    else:
        detail = getattr(record, "notes", None)
        if detail is None:
            detail = getattr(record, "description", None)
        if detail is None:
            detail = getattr(record, "country_or_notes", "")
        fields.append(str(detail))

    return any(normalized in field.casefold() for field in fields)


def _filter_records(
    dataset: CameraStudioDataset,
    tab_slug: str,
    query: str,
    include_archived: bool,
) -> tuple[list[CatalogRecord], dict[EntityId, str], dict[EntityId, str]]:
    """Filtra los registros de un catálogo por búsqueda y estado."""
    manufacturers_by_id = {m.id: m.name for m in dataset.film_manufacturers}
    processes_by_id = {p.id: p.name for p in dataset.dev_processes}
    records = _get_catalog_records(dataset, tab_slug)

    filtered: list[CatalogRecord] = []
    for record in records:
        if not include_archived and record.status is not RecordStatus.ACTIVE:
            continue
        if _matches_query(record, query, manufacturers_by_id, processes_by_id):
            filtered.append(record)
    return filtered, manufacturers_by_id, processes_by_id


def _build_default_step_rows(
    editing_record: CatalogRecord | None,
) -> list[dict[str, str]]:
    """Construye las filas de pasos para el formulario de fórmulas de revelado."""
    rows: list[dict[str, str]] = []
    if isinstance(editing_record, DevFormula):
        for step in editing_record.steps:
            cfg = step.agitation_config
            rows.append(
                {
                    "id": step.id,
                    "name": step.name,
                    "duration_seconds": str(step.duration_seconds),
                    "agitation_notes": step.agitation_notes,
                    "agitation_initial": str(cfg.initial_seconds) if cfg is not None else "",
                    "agitation_interval": str(cfg.interval_seconds) if cfg is not None else "",
                    "agitation_duration": str(cfg.duration_seconds) if cfg is not None else "",
                }
            )
        extra_blank = 2
    else:
        extra_blank = 6

    for _ in range(extra_blank):
        rows.append(
            {
                "id": "",
                "name": "",
                "duration_seconds": "",
                "agitation_notes": "",
                "agitation_initial": "",
                "agitation_interval": "",
                "agitation_duration": "",
            }
        )
    return rows


def _build_context(
    deps: AppDependencies,
    *,
    tab_slug: str,
    query: str = "",
    include_archived: bool = False,
    edit_id: str | None = None,
    msg: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_values: dict[str, object] | None = None,
    step_rows: list[dict[str, str]] | None = None,
) -> dict[str, object]:
    """Prepara el contexto completo de renderizado para ``catalogs.html``."""
    tab = _resolve_tab(tab_slug)
    dataset = deps.repository.load_dataset()
    records, manufacturers_by_id, processes_by_id = _filter_records(
        dataset,
        tab.slug,
        query,
        include_archived,
    )

    all_records = _get_catalog_records(dataset, tab.slug)
    editing_record: CatalogRecord | None = None
    if edit_id:
        for item in all_records:
            if item.id == edit_id:
                editing_record = item
                break

    active_manufacturers = [
        m for m in dataset.film_manufacturers if m.status is RecordStatus.ACTIVE
    ]
    active_processes = [
        p for p in dataset.dev_processes if p.status is RecordStatus.ACTIVE
    ]
    if isinstance(editing_record, FilmStock):
        if all(m.id != editing_record.manufacturer_id for m in active_manufacturers):
            for m in dataset.film_manufacturers:
                if m.id == editing_record.manufacturer_id:
                    active_manufacturers.append(m)
                    break
        if all(p.id != editing_record.recommended_process_id for p in active_processes):
            for p in dataset.dev_processes:
                if p.id == editing_record.recommended_process_id:
                    active_processes.append(p)
                    break
    if isinstance(editing_record, DevFormula) and all(
        p.id != editing_record.process_id for p in active_processes
    ):
        for p in dataset.dev_processes:
            if p.id == editing_record.process_id:
                active_processes.append(p)
                break

    formula_steps = (
        step_rows if step_rows is not None else _build_default_step_rows(editing_record)
    )

    return {
        "active_nav": "catalogs",
        "tabs": CATALOG_TABS,
        "active_tab": tab,
        "tab_slug": tab.slug,
        "query": query,
        "include_archived": include_archived,
        "records": records,
        "total_records": len(all_records),
        "editing_record": editing_record,
        "edit_id": editing_record.id if editing_record is not None else None,
        "manufacturers_by_id": manufacturers_by_id,
        "processes_by_id": processes_by_id,
        "manufacturer_options": active_manufacturers,
        "process_options": active_processes,
        "format_categories": tuple(FormatCategory),
        "analog_categories": tuple(AnalogFormatCategory),
        "formula_steps": formula_steps,
        "form_values": form_values or {},
        "msg": msg,
        "error_message": error_message,
        "error_details": error_details,
    }


def _parse_optional_int(raw: str, field_label: str) -> int | None:
    """Convierte una cadena opcional a entero o lanza ``ValueError`` en español."""
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        return int(cleaned)
    except ValueError as exc:
        raise ValueError(f"{field_label} debe ser un número entero válido.") from exc


def _parse_required_int(raw: str, field_label: str) -> int:
    """Convierte una cadena obligatoria a entero o lanza ``ValueError``."""
    parsed = _parse_optional_int(raw, field_label)
    if parsed is None:
        raise ValueError(f"{field_label} es obligatorio.")
    return parsed


def _parse_required_float(raw: str, field_label: str) -> float:
    """Convierte una cadena obligatoria a número decimal (acepta coma o punto)."""
    cleaned = raw.strip().replace(",", ".")
    if not cleaned:
        raise ValueError(f"{field_label} es obligatorio.")
    try:
        return float(cleaned)
    except ValueError as exc:
        raise ValueError(f"{field_label} debe ser un número válido.") from exc


def _parse_formula_steps(
    step_id: list[str] | None,
    step_name: list[str] | None,
    step_duration_seconds: list[str] | None,
    step_agitation_notes: list[str] | None,
    step_agitation_initial: list[str] | None,
    step_agitation_interval: list[str] | None,
    step_agitation_duration: list[str] | None,
) -> tuple[tuple[FormulaStepInput, ...], list[dict[str, str]]]:
    """Parsea las filas dinámicas de pasos y agitación de una fórmula."""
    ids = step_id or []
    names = step_name or []
    durations = step_duration_seconds or []
    ag_notes = step_agitation_notes or []
    ag_initials = step_agitation_initial or []
    ag_intervals = step_agitation_interval or []
    ag_durations = step_agitation_duration or []

    max_len = max(
        len(ids),
        len(names),
        len(durations),
        len(ag_notes),
        len(ag_initials),
        len(ag_intervals),
        len(ag_durations),
        0,
    )

    raw_rows: list[dict[str, str]] = []
    parsed_steps: list[FormulaStepInput] = []

    def _cell(values: list[str], idx: int) -> str:
        return values[idx].strip() if idx < len(values) else ""

    for idx in range(max_len):
        row = {
            "id": _cell(ids, idx),
            "name": _cell(names, idx),
            "duration_seconds": _cell(durations, idx),
            "agitation_notes": _cell(ag_notes, idx),
            "agitation_initial": _cell(ag_initials, idx),
            "agitation_interval": _cell(ag_intervals, idx),
            "agitation_duration": _cell(ag_durations, idx),
        }
        raw_rows.append(row)

        has_any_value = any(
            row[key]
            for key in (
                "name",
                "duration_seconds",
                "agitation_notes",
                "agitation_initial",
                "agitation_interval",
                "agitation_duration",
            )
        )
        if not has_any_value:
            continue

        row_label = f"Paso {len(parsed_steps) + 1}"
        if not row["name"]:
            raise ValueError(f"El nombre del {row_label} es obligatorio.")
        duration_sec = _parse_required_int(
            row["duration_seconds"],
            f"La duración (segundos) del {row_label}",
        )

        has_ag_config = any(
            (row["agitation_initial"], row["agitation_interval"], row["agitation_duration"])
        )
        agitation_config: AgitationConfig | None = None
        if has_ag_config:
            initial_s = _parse_optional_int(
                row["agitation_initial"],
                f"La agitación inicial del {row_label}",
            )
            interval_s = _parse_optional_int(
                row["agitation_interval"],
                f"El intervalo de agitación del {row_label}",
            )
            duration_s = _parse_optional_int(
                row["agitation_duration"],
                f"La duración de agitación del {row_label}",
            )
            agitation_config = AgitationConfig(
                initial_seconds=initial_s if initial_s is not None else 0,
                interval_seconds=interval_s if interval_s is not None else 0,
                duration_seconds=duration_s if duration_s is not None else 0,
            )

        parsed_steps.append(
            FormulaStepInput(
                id=row["id"] or None,
                name=row["name"],
                duration_seconds=duration_sec,
                agitation_notes=row["agitation_notes"],
                agitation_config=agitation_config,
            )
        )

    return tuple(parsed_steps), raw_rows


def _save_catalog_entry(
    deps: AppDependencies,
    tab: CatalogTabMeta,
    *,
    record_id: EntityId | None,
    name: str,
    notes_or_description: str,
    category: str,
    code_prefix: str,
    dimensions: str,
    standard_capacity: str,
    manufacturer_id: str,
    nominal_iso: str,
    recommended_process_id: str,
    available_categories: list[str] | None,
    notes: str,
    process_id: str,
    preparation_notes: str,
    base_dilution: str,
    target_temp_c: str,
    parsed_steps: tuple[FormulaStepInput, ...],
) -> None:
    """Despacha la creación o edición al caso de uso del catálogo indicado."""
    if tab.slug == "formats":
        try:
            parsed_category = FormatCategory(category.strip())
        except ValueError as exc:
            raise ValueError("Debes seleccionar una categoría de formato válida.") from exc
        fmt_input = NegativeFormatInput(
            name=name,
            category=parsed_category,
            code_prefix=code_prefix.strip() or None,
            dimensions=dimensions,
            standard_capacity=_parse_optional_int(
                standard_capacity,
                "La capacidad estándar",
            ),
        )
        save_negative_format(deps, fmt_input, record_id=record_id)
        return

    if tab.slug == "mounts":
        save_lens_mount(
            deps,
            SimpleCatalogInput(name=name, notes_or_description=notes_or_description),
            record_id=record_id,
        )
        return

    if tab.slug == "accessory-types":
        save_accessory_type(
            deps,
            SimpleCatalogInput(name=name, notes_or_description=notes_or_description),
            record_id=record_id,
        )
        return

    if tab.slug == "manufacturers":
        save_film_manufacturer(
            deps,
            SimpleCatalogInput(name=name, notes_or_description=notes_or_description),
            record_id=record_id,
        )
        return

    if tab.slug == "processes":
        save_dev_process(
            deps,
            SimpleCatalogInput(name=name, notes_or_description=notes_or_description),
            record_id=record_id,
        )
        return

    if tab.slug == "film-stocks":
        selected_categories: list[AnalogFormatCategory] = []
        for raw_cat in available_categories or []:
            cleaned_cat = raw_cat.strip()
            if not cleaned_cat:
                continue
            try:
                selected_categories.append(AnalogFormatCategory(cleaned_cat))
            except ValueError as exc:
                raise ValueError(
                    f"La categoría de película '{cleaned_cat}' no es válida."
                ) from exc
        stock_input = FilmStockInput(
            name=name,
            manufacturer_id=manufacturer_id.strip(),
            nominal_iso=_parse_required_int(nominal_iso, "El ISO nominal"),
            recommended_process_id=recommended_process_id.strip(),
            available_categories=tuple(selected_categories),
            notes=notes,
        )
        save_film_stock(deps, stock_input, record_id=record_id)
        return

    formula_input = DevFormulaInput(
        name=name,
        process_id=process_id.strip(),
        preparation_notes=preparation_notes,
        base_dilution=base_dilution,
        target_temp_c=_parse_required_float(target_temp_c, "La temperatura objetivo (°C)"),
        steps=parsed_steps,
    )
    save_dev_formula(deps, formula_input, record_id=record_id)


@router.get("/catalogos", response_class=HTMLResponse)
def catalogs_page(
    request: Request,
    deps: Deps,
    tab: Annotated[str, Query()] = "formats",
    query: Annotated[str, Query()] = "",
    include_archived: Annotated[bool, Query()] = False,
    edit_id: Annotated[str | None, Query()] = None,
    msg: Annotated[str | None, Query()] = None,
    hx_partial: Annotated[str | None, Query()] = None,
) -> HTMLResponse:
    """Renderiza la vista de catálogos maestros o el fragmento filtrable HTMX.

    See: REQ-001..REQ-007 (AC-002.1..AC-007.1), NFR-004, NFR-008
    """
    is_partial = (
        request.headers.get("HX-Request") == "true" and hx_partial == "catalog_list"
    )
    context = _build_context(
        deps,
        tab_slug=tab,
        query=query,
        include_archived=include_archived,
        edit_id=edit_id,
        msg=msg,
    )
    return render_page(
        request,
        "catalogs.html",
        context,
        deps,
        hx_partial="catalog_list" if is_partial else None,
    )


def _handle_catalog_submit(
    request: Request,
    deps: AppDependencies,
    *,
    tipo: str,
    record_id: EntityId | None,
    name: str,
    notes_or_description: str,
    category: str,
    code_prefix: str,
    dimensions: str,
    standard_capacity: str,
    manufacturer_id: str,
    nominal_iso: str,
    recommended_process_id: str,
    available_categories: list[str] | None,
    notes: str,
    process_id: str,
    preparation_notes: str,
    base_dilution: str,
    target_temp_c: str,
    step_id: list[str] | None,
    step_name: list[str] | None,
    step_duration_seconds: list[str] | None,
    step_agitation_notes: list[str] | None,
    step_agitation_initial: list[str] | None,
    step_agitation_interval: list[str] | None,
    step_agitation_duration: list[str] | None,
) -> Response:
    """Procesa de forma unificada el alta y edición de un registro de catálogo."""
    tab = _TAB_BY_SLUG.get(tipo)
    if tab is None:
        context = _build_context(
            deps,
            tab_slug="formats",
            error_message=f"El catálogo '{tipo}' no existe.",
        )
        return render_page(request, "catalogs.html", context, deps, status_code=404)

    form_values: dict[str, object] = {
        "name": name,
        "notes_or_description": notes_or_description,
        "category": category,
        "code_prefix": code_prefix,
        "dimensions": dimensions,
        "standard_capacity": standard_capacity,
        "manufacturer_id": manufacturer_id,
        "nominal_iso": nominal_iso,
        "recommended_process_id": recommended_process_id,
        "available_categories": list(available_categories or []),
        "notes": notes,
        "process_id": process_id,
        "preparation_notes": preparation_notes,
        "base_dilution": base_dilution,
        "target_temp_c": target_temp_c,
    }
    raw_step_rows: list[dict[str, str]] | None = None

    try:
        parsed_steps: tuple[FormulaStepInput, ...] = ()
        if tab.slug == "formulas":
            parsed_steps, raw_step_rows = _parse_formula_steps(
                step_id,
                step_name,
                step_duration_seconds,
                step_agitation_notes,
                step_agitation_initial,
                step_agitation_interval,
                step_agitation_duration,
            )

        _save_catalog_entry(
            deps,
            tab,
            record_id=record_id,
            name=name,
            notes_or_description=notes_or_description,
            category=category,
            code_prefix=code_prefix,
            dimensions=dimensions,
            standard_capacity=standard_capacity,
            manufacturer_id=manufacturer_id,
            nominal_iso=nominal_iso,
            recommended_process_id=recommended_process_id,
            available_categories=available_categories,
            notes=notes,
            process_id=process_id,
            preparation_notes=preparation_notes,
            base_dilution=base_dilution,
            target_temp_c=target_temp_c,
            parsed_steps=parsed_steps,
        )
    except DomainError as exc:
        status_code = map_domain_error_to_http_status(exc)
        context = _build_context(
            deps,
            tab_slug=tab.slug,
            edit_id=record_id,
            error_message=exc.message,
            error_details=exc.details or None,
            form_values=form_values,
            step_rows=raw_step_rows,
        )
        return render_page(
            request,
            "catalogs.html",
            context,
            deps,
            status_code=status_code,
        )
    except ValueError as exc:
        context = _build_context(
            deps,
            tab_slug=tab.slug,
            edit_id=record_id,
            error_message=str(exc),
            form_values=form_values,
            step_rows=raw_step_rows,
        )
        return render_page(request, "catalogs.html", context, deps, status_code=422)

    action_label = "actualizado" if record_id is not None else "creado"
    message = f"Registro de {tab.singular} {action_label} correctamente."
    return RedirectResponse(
        url=f"/catalogos?tab={tab.slug}&msg={quote_plus(message)}",
        status_code=303,
    )


@router.post("/catalogos/{tipo}", response_class=HTMLResponse)
def create_catalog_record_page(
    request: Request,
    deps: Deps,
    tipo: str,
    name: Annotated[str, Form()] = "",
    notes_or_description: Annotated[str, Form()] = "",
    category: Annotated[str, Form()] = "",
    code_prefix: Annotated[str, Form()] = "",
    dimensions: Annotated[str, Form()] = "",
    standard_capacity: Annotated[str, Form()] = "",
    manufacturer_id: Annotated[str, Form()] = "",
    nominal_iso: Annotated[str, Form()] = "",
    recommended_process_id: Annotated[str, Form()] = "",
    available_categories: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
    process_id: Annotated[str, Form()] = "",
    preparation_notes: Annotated[str, Form()] = "",
    base_dilution: Annotated[str, Form()] = "",
    target_temp_c: Annotated[str, Form()] = "",
    step_id: Annotated[list[str] | None, Form()] = None,
    step_name: Annotated[list[str] | None, Form()] = None,
    step_duration_seconds: Annotated[list[str] | None, Form()] = None,
    step_agitation_notes: Annotated[list[str] | None, Form()] = None,
    step_agitation_initial: Annotated[list[str] | None, Form()] = None,
    step_agitation_interval: Annotated[list[str] | None, Form()] = None,
    step_agitation_duration: Annotated[list[str] | None, Form()] = None,
) -> Response:
    """Crea un nuevo registro en el catálogo maestro indicado.

    See: REQ-001..REQ-007 (AC-002.1..AC-007.1), NFR-004, NFR-008
    """
    return _handle_catalog_submit(
        request,
        deps,
        tipo=tipo,
        record_id=None,
        name=name,
        notes_or_description=notes_or_description,
        category=category,
        code_prefix=code_prefix,
        dimensions=dimensions,
        standard_capacity=standard_capacity,
        manufacturer_id=manufacturer_id,
        nominal_iso=nominal_iso,
        recommended_process_id=recommended_process_id,
        available_categories=available_categories,
        notes=notes,
        process_id=process_id,
        preparation_notes=preparation_notes,
        base_dilution=base_dilution,
        target_temp_c=target_temp_c,
        step_id=step_id,
        step_name=step_name,
        step_duration_seconds=step_duration_seconds,
        step_agitation_notes=step_agitation_notes,
        step_agitation_initial=step_agitation_initial,
        step_agitation_interval=step_agitation_interval,
        step_agitation_duration=step_agitation_duration,
    )


@router.post("/catalogos/{tipo}/{record_id}/editar", response_class=HTMLResponse)
def edit_catalog_record_page(
    request: Request,
    deps: Deps,
    tipo: str,
    record_id: EntityId,
    name: Annotated[str, Form()] = "",
    notes_or_description: Annotated[str, Form()] = "",
    category: Annotated[str, Form()] = "",
    code_prefix: Annotated[str, Form()] = "",
    dimensions: Annotated[str, Form()] = "",
    standard_capacity: Annotated[str, Form()] = "",
    manufacturer_id: Annotated[str, Form()] = "",
    nominal_iso: Annotated[str, Form()] = "",
    recommended_process_id: Annotated[str, Form()] = "",
    available_categories: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
    process_id: Annotated[str, Form()] = "",
    preparation_notes: Annotated[str, Form()] = "",
    base_dilution: Annotated[str, Form()] = "",
    target_temp_c: Annotated[str, Form()] = "",
    step_id: Annotated[list[str] | None, Form()] = None,
    step_name: Annotated[list[str] | None, Form()] = None,
    step_duration_seconds: Annotated[list[str] | None, Form()] = None,
    step_agitation_notes: Annotated[list[str] | None, Form()] = None,
    step_agitation_initial: Annotated[list[str] | None, Form()] = None,
    step_agitation_interval: Annotated[list[str] | None, Form()] = None,
    step_agitation_duration: Annotated[list[str] | None, Form()] = None,
) -> Response:
    """Edita un registro existente del catálogo maestro indicado.

    See: REQ-001..REQ-007 (AC-002.1..AC-007.1), NFR-004, NFR-008
    """
    return _handle_catalog_submit(
        request,
        deps,
        tipo=tipo,
        record_id=record_id,
        name=name,
        notes_or_description=notes_or_description,
        category=category,
        code_prefix=code_prefix,
        dimensions=dimensions,
        standard_capacity=standard_capacity,
        manufacturer_id=manufacturer_id,
        nominal_iso=nominal_iso,
        recommended_process_id=recommended_process_id,
        available_categories=available_categories,
        notes=notes,
        process_id=process_id,
        preparation_notes=preparation_notes,
        base_dilution=base_dilution,
        target_temp_c=target_temp_c,
        step_id=step_id,
        step_name=step_name,
        step_duration_seconds=step_duration_seconds,
        step_agitation_notes=step_agitation_notes,
        step_agitation_initial=step_agitation_initial,
        step_agitation_interval=step_agitation_interval,
        step_agitation_duration=step_agitation_duration,
    )


@router.post("/catalogos/{tipo}/{record_id}/estado", response_class=HTMLResponse)
def change_catalog_record_status_page(
    request: Request,
    deps: Deps,
    tipo: str,
    record_id: EntityId,
    status: Annotated[str, Form()],
) -> Response:
    """Archiva o reactiva un registro de catálogo sin borrado físico (``INV-07``).

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    tab = _TAB_BY_SLUG.get(tipo)
    if tab is None:
        context = _build_context(
            deps,
            tab_slug="formats",
            error_message=f"El catálogo '{tipo}' no existe.",
        )
        return render_page(request, "catalogs.html", context, deps, status_code=404)

    try:
        target_status = RecordStatus(status.strip())
    except ValueError:
        context = _build_context(
            deps,
            tab_slug=tab.slug,
            error_message="El estado solicitado no es válido. Usa 'Activo' o 'Archivado'.",
        )
        return render_page(request, "catalogs.html", context, deps, status_code=422)

    try:
        set_catalog_record_status(deps, tab.catalog_kind, record_id, target_status)
    except DomainError as exc:
        context = _build_context(
            deps,
            tab_slug=tab.slug,
            error_message=exc.message,
            error_details=exc.details or None,
        )
        return render_page(
            request,
            "catalogs.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )

    verb = "archivado" if target_status is RecordStatus.ARCHIVED else "reactivado"
    message = f"Registro de {tab.singular} {verb} correctamente."
    return RedirectResponse(
        url=f"/catalogos?tab={tab.slug}&msg={quote_plus(message)}",
        status_code=303,
    )
