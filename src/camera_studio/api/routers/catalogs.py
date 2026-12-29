"""Router REST para los 7 catálogos maestros de Camera Studio (/api/v1/catalogs/*).

Expone operaciones de listado, alta, edición y archivado/reactivación sin
endpoints ``DELETE`` (prohibición de borrado físico ``INV-07``). Delega toda
la lógica de negocio y persistencia en ``camera_studio.application.catalog_use_cases``.

See: REQ-001..REQ-007 (AC-001.1..AC-007.1), INV-01, INV-07
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    AccessoryTypeResponse,
    DevFormulaRequest,
    DevFormulaResponse,
    DevProcessResponse,
    FilmManufacturerResponse,
    FilmStockRequest,
    FilmStockResponse,
    LensMountResponse,
    NegativeFormatRequest,
    NegativeFormatResponse,
    RecordStatusPatchRequest,
    SimpleCatalogRequest,
)
from camera_studio.application.catalog_use_cases import (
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
from camera_studio.domain.types import (
    AgitationConfig,
    EntityId,
    FormatCategory,
    RecordStatus,
)

router = APIRouter(prefix="/api/v1/catalogs", tags=["Catálogos Maestros"])

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


def _matches_status(record_status: RecordStatus, include_archived: bool) -> bool:
    """Evalúa si un registro cumple el filtro de estado activo/archivado."""
    return include_archived or record_status is RecordStatus.ACTIVE


def _matches_query(query: str, *fields: str) -> bool:
    """Evalúa búsqueda textual insensible a mayúsculas sobre los campos dados."""
    normalized = query.strip().casefold()
    if not normalized:
        return True
    return any(normalized in field.casefold() for field in fields)


def _to_negative_format_input(payload: NegativeFormatRequest) -> NegativeFormatInput:
    """Convierte el esquema HTTP de formato al contrato puro de dominio."""
    return NegativeFormatInput(
        name=payload.name,
        category=payload.category,
        code_prefix=payload.code_prefix,
        dimensions=payload.dimensions,
        standard_capacity=payload.standard_capacity,
    )


def _to_simple_catalog_input(payload: SimpleCatalogRequest) -> SimpleCatalogInput:
    """Convierte el esquema HTTP simple al contrato puro de dominio."""
    return SimpleCatalogInput(
        name=payload.name,
        notes_or_description=payload.notes_or_description,
    )


def _to_film_stock_input(payload: FilmStockRequest) -> FilmStockInput:
    """Convierte el esquema HTTP de película al contrato puro de dominio."""
    return FilmStockInput(
        name=payload.name,
        manufacturer_id=payload.manufacturer_id,
        nominal_iso=payload.nominal_iso,
        recommended_process_id=payload.recommended_process_id,
        available_categories=tuple(payload.available_categories),
        notes=payload.notes,
    )


def _to_dev_formula_input(payload: DevFormulaRequest) -> DevFormulaInput:
    """Convierte el esquema HTTP de fórmula de revelado al contrato puro de dominio."""
    steps = tuple(
        FormulaStepInput(
            id=step.id,
            name=step.name,
            duration_seconds=step.duration_seconds,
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
        )
        for step in payload.steps
    )
    return DevFormulaInput(
        name=payload.name,
        process_id=payload.process_id,
        preparation_notes=payload.preparation_notes,
        base_dilution=payload.base_dilution,
        target_temp_c=payload.target_temp_c,
        steps=steps,
    )


# ============================================================================
# Formatos de Negativo / Sensor (/formats)
# ============================================================================


@router.get("/formats", response_model=list[NegativeFormatResponse])
def list_formats(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
    category: FormatCategory | None = None,
) -> list[NegativeFormatResponse]:
    """Lista los formatos de negativo o sensor con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-002 (AC-002.1, AC-002.2), INV-07
    """
    dataset = deps.repository.load_dataset()
    items = [
        NegativeFormatResponse.model_validate(item)
        for item in dataset.negative_formats
        if _matches_status(item.status, include_archived)
        and (category is None or item.category is category)
        and _matches_query(query, item.name, item.dimensions, item.code_prefix or "")
    ]
    return items


@router.post(
    "/formats",
    response_model=NegativeFormatResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_format(payload: NegativeFormatRequest, deps: Deps) -> NegativeFormatResponse:
    """Crea un nuevo formato de negativo o sensor en el catálogo maestro.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    created = save_negative_format(deps, _to_negative_format_input(payload))
    return NegativeFormatResponse.model_validate(created)


@router.put("/formats/{record_id}", response_model=NegativeFormatResponse)
def update_format(
    record_id: EntityId,
    payload: NegativeFormatRequest,
    deps: Deps,
) -> NegativeFormatResponse:
    """Edita un formato de negativo o sensor existente.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    updated = save_negative_format(
        deps,
        _to_negative_format_input(payload),
        record_id=record_id,
    )
    return NegativeFormatResponse.model_validate(updated)


@router.patch("/formats/{record_id}/status", response_model=NegativeFormatResponse)
def patch_format_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> NegativeFormatResponse:
    """Archiva o reactiva un formato de negativo o sensor.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "negative_formats", record_id, payload.status)
    return NegativeFormatResponse.model_validate(updated)


# ============================================================================
# Monturas de Lente (/mounts)
# ============================================================================


@router.get("/mounts", response_model=list[LensMountResponse])
def list_mounts(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
) -> list[LensMountResponse]:
    """Lista las monturas de lente con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-003 (AC-003.1), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        LensMountResponse.model_validate(item)
        for item in dataset.lens_mounts
        if _matches_status(item.status, include_archived)
        and _matches_query(query, item.name, item.notes)
    ]


@router.post(
    "/mounts",
    response_model=LensMountResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_mount(payload: SimpleCatalogRequest, deps: Deps) -> LensMountResponse:
    """Crea una nueva montura de lente en el catálogo maestro.

    See: REQ-003 (AC-003.1)
    """
    created = save_lens_mount(deps, _to_simple_catalog_input(payload))
    return LensMountResponse.model_validate(created)


@router.put("/mounts/{record_id}", response_model=LensMountResponse)
def update_mount(
    record_id: EntityId,
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> LensMountResponse:
    """Edita una montura de lente existente.

    See: REQ-003 (AC-003.1)
    """
    updated = save_lens_mount(
        deps,
        _to_simple_catalog_input(payload),
        record_id=record_id,
    )
    return LensMountResponse.model_validate(updated)


@router.patch("/mounts/{record_id}/status", response_model=LensMountResponse)
def patch_mount_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> LensMountResponse:
    """Archiva o reactiva una montura de lente.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "lens_mounts", record_id, payload.status)
    return LensMountResponse.model_validate(updated)


# ============================================================================
# Tipos de Accesorios (/accessory-types)
# ============================================================================


@router.get("/accessory-types", response_model=list[AccessoryTypeResponse])
def list_accessory_types(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
) -> list[AccessoryTypeResponse]:
    """Lista los tipos de accesorios fotográficos con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-003 (AC-003.1), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        AccessoryTypeResponse.model_validate(item)
        for item in dataset.accessory_types
        if _matches_status(item.status, include_archived)
        and _matches_query(query, item.name, item.description)
    ]


@router.post(
    "/accessory-types",
    response_model=AccessoryTypeResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_accessory_type(
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> AccessoryTypeResponse:
    """Crea un nuevo tipo de accesorio en el catálogo maestro.

    See: REQ-003 (AC-003.1)
    """
    created = save_accessory_type(deps, _to_simple_catalog_input(payload))
    return AccessoryTypeResponse.model_validate(created)


@router.put("/accessory-types/{record_id}", response_model=AccessoryTypeResponse)
def update_accessory_type(
    record_id: EntityId,
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> AccessoryTypeResponse:
    """Edita un tipo de accesorio existente.

    See: REQ-003 (AC-003.1)
    """
    updated = save_accessory_type(
        deps,
        _to_simple_catalog_input(payload),
        record_id=record_id,
    )
    return AccessoryTypeResponse.model_validate(updated)


@router.patch("/accessory-types/{record_id}/status", response_model=AccessoryTypeResponse)
def patch_accessory_type_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> AccessoryTypeResponse:
    """Archiva o reactiva un tipo de accesorio.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "accessory_types", record_id, payload.status)
    return AccessoryTypeResponse.model_validate(updated)


# ============================================================================
# Fabricantes de Película (/manufacturers)
# ============================================================================


@router.get("/manufacturers", response_model=list[FilmManufacturerResponse])
def list_manufacturers(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
) -> list[FilmManufacturerResponse]:
    """Lista los fabricantes de película analógica con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-003 (AC-003.1), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        FilmManufacturerResponse.model_validate(item)
        for item in dataset.film_manufacturers
        if _matches_status(item.status, include_archived)
        and _matches_query(query, item.name, item.country_or_notes)
    ]


@router.post(
    "/manufacturers",
    response_model=FilmManufacturerResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_manufacturer(
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> FilmManufacturerResponse:
    """Crea un nuevo fabricante de película en el catálogo maestro.

    See: REQ-003 (AC-003.1)
    """
    created = save_film_manufacturer(deps, _to_simple_catalog_input(payload))
    return FilmManufacturerResponse.model_validate(created)


@router.put("/manufacturers/{record_id}", response_model=FilmManufacturerResponse)
def update_manufacturer(
    record_id: EntityId,
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> FilmManufacturerResponse:
    """Edita un fabricante de película existente.

    See: REQ-003 (AC-003.1)
    """
    updated = save_film_manufacturer(
        deps,
        _to_simple_catalog_input(payload),
        record_id=record_id,
    )
    return FilmManufacturerResponse.model_validate(updated)


@router.patch("/manufacturers/{record_id}/status", response_model=FilmManufacturerResponse)
def patch_manufacturer_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> FilmManufacturerResponse:
    """Archiva o reactiva un fabricante de película.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "film_manufacturers", record_id, payload.status)
    return FilmManufacturerResponse.model_validate(updated)


# ============================================================================
# Tipos de Película Analógica (/film-stocks)
# ============================================================================


@router.get("/film-stocks", response_model=list[FilmStockResponse])
def list_film_stocks(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
    manufacturer_id: EntityId | None = None,
    process_id: EntityId | None = None,
) -> list[FilmStockResponse]:
    """Lista los tipos de película analógica con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-004 (AC-004.1, AC-004.2), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        FilmStockResponse.model_validate(item)
        for item in dataset.film_stocks
        if _matches_status(item.status, include_archived)
        and (manufacturer_id is None or item.manufacturer_id == manufacturer_id)
        and (process_id is None or item.recommended_process_id == process_id)
        and _matches_query(query, item.name, item.notes)
    ]


@router.post(
    "/film-stocks",
    response_model=FilmStockResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_film_stock(payload: FilmStockRequest, deps: Deps) -> FilmStockResponse:
    """Crea un nuevo tipo de película analógica.

    See: REQ-004 (AC-004.1, AC-004.2)
    """
    created = save_film_stock(deps, _to_film_stock_input(payload))
    return FilmStockResponse.model_validate(created)


@router.put("/film-stocks/{record_id}", response_model=FilmStockResponse)
def update_film_stock(
    record_id: EntityId,
    payload: FilmStockRequest,
    deps: Deps,
) -> FilmStockResponse:
    """Edita un tipo de película analógica existente.

    See: REQ-004 (AC-004.1, AC-004.2)
    """
    updated = save_film_stock(
        deps,
        _to_film_stock_input(payload),
        record_id=record_id,
    )
    return FilmStockResponse.model_validate(updated)


@router.patch("/film-stocks/{record_id}/status", response_model=FilmStockResponse)
def patch_film_stock_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> FilmStockResponse:
    """Archiva o reactiva un tipo de película analógica.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "film_stocks", record_id, payload.status)
    return FilmStockResponse.model_validate(updated)


# ============================================================================
# Procesos de Revelado (/processes)
# ============================================================================


@router.get("/processes", response_model=list[DevProcessResponse])
def list_processes(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
) -> list[DevProcessResponse]:
    """Lista los procesos químicos de revelado con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-003 (AC-003.1), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        DevProcessResponse.model_validate(item)
        for item in dataset.dev_processes
        if _matches_status(item.status, include_archived)
        and _matches_query(query, item.name, item.description)
    ]


@router.post(
    "/processes",
    response_model=DevProcessResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_process(payload: SimpleCatalogRequest, deps: Deps) -> DevProcessResponse:
    """Crea un nuevo proceso químico de revelado.

    See: REQ-003 (AC-003.1)
    """
    created = save_dev_process(deps, _to_simple_catalog_input(payload))
    return DevProcessResponse.model_validate(created)


@router.put("/processes/{record_id}", response_model=DevProcessResponse)
def update_process(
    record_id: EntityId,
    payload: SimpleCatalogRequest,
    deps: Deps,
) -> DevProcessResponse:
    """Edita un proceso químico de revelado existente.

    See: REQ-003 (AC-003.1)
    """
    updated = save_dev_process(
        deps,
        _to_simple_catalog_input(payload),
        record_id=record_id,
    )
    return DevProcessResponse.model_validate(updated)


@router.patch("/processes/{record_id}/status", response_model=DevProcessResponse)
def patch_process_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> DevProcessResponse:
    """Archiva o reactiva un proceso químico de revelado.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "dev_processes", record_id, payload.status)
    return DevProcessResponse.model_validate(updated)


# ============================================================================
# Fórmulas de Revelado (/formulas)
# ============================================================================


@router.get("/formulas", response_model=list[DevFormulaResponse])
def list_formulas(
    deps: Deps,
    include_archived: bool = False,
    query: str = "",
    process_id: EntityId | None = None,
) -> list[DevFormulaResponse]:
    """Lista las fórmulas de revelado con filtros opcionales.

    See: REQ-001 (AC-001.1), REQ-005 (AC-005.1, AC-005.2), INV-07
    """
    dataset = deps.repository.load_dataset()
    return [
        DevFormulaResponse.model_validate(item)
        for item in dataset.dev_formulas
        if _matches_status(item.status, include_archived)
        and (process_id is None or item.process_id == process_id)
        and _matches_query(query, item.name, item.base_dilution, item.preparation_notes)
    ]


@router.post(
    "/formulas",
    response_model=DevFormulaResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_formula(payload: DevFormulaRequest, deps: Deps) -> DevFormulaResponse:
    """Crea una nueva fórmula de revelado con al menos un paso sugerido.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    created = save_dev_formula(deps, _to_dev_formula_input(payload))
    return DevFormulaResponse.model_validate(created)


@router.put("/formulas/{record_id}", response_model=DevFormulaResponse)
def update_formula(
    record_id: EntityId,
    payload: DevFormulaRequest,
    deps: Deps,
) -> DevFormulaResponse:
    """Edita una fórmula de revelado existente y sus pasos sugeridos.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    updated = save_dev_formula(
        deps,
        _to_dev_formula_input(payload),
        record_id=record_id,
    )
    return DevFormulaResponse.model_validate(updated)


@router.patch("/formulas/{record_id}/status", response_model=DevFormulaResponse)
def patch_formula_status(
    record_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> DevFormulaResponse:
    """Archiva o reactiva una fórmula de revelado.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    updated = set_catalog_record_status(deps, "dev_formulas", record_id, payload.status)
    return DevFormulaResponse.model_validate(updated)
