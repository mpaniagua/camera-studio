"""Casos de uso para la gestión de los 7 catálogos maestros de Camera Studio.

Orquesta lectura del repositorio, validación pura en ``domain.catalog_rules``
y persistencia atómica mediante ``WriteBatch``, sin dependencias de web ni ORM.

See: REQ-002..REQ-007 (AC-002.1..AC-007.1), INV-01, INV-07
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal

from camera_studio.application.services import AppDependencies
from camera_studio.domain.catalog_rules import (
    DevFormulaInput,
    FilmStockInput,
    NegativeFormatInput,
    SimpleCatalogInput,
    create_accessory_type,
    create_dev_formula,
    create_dev_process,
    create_film_manufacturer,
    create_film_stock,
    create_lens_mount,
    create_negative_format,
    set_master_record_status,
    update_accessory_type,
    update_dev_formula,
    update_dev_process,
    update_film_manufacturer,
    update_film_stock,
    update_lens_mount,
    update_negative_format,
)
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.types import (
    AccessoryType,
    DevFormula,
    DevProcess,
    EntityId,
    FilmManufacturer,
    FilmStock,
    LensMount,
    NegativeFormat,
    RecordStatus,
)
from camera_studio.infrastructure.ports import WriteBatch

CatalogKind = Literal[
    "negative_formats",
    "lens_mounts",
    "accessory_types",
    "film_manufacturers",
    "film_stocks",
    "dev_processes",
    "dev_formulas",
]

CatalogRecord = (
    NegativeFormat
    | LensMount
    | AccessoryType
    | FilmManufacturer
    | FilmStock
    | DevProcess
    | DevFormula
)


def _find_by_id[T: CatalogRecord](
    records: Sequence[T],
    record_id: EntityId,
    entity_label: str,
) -> T:
    """Busca un registro de catálogo por identificador o lanza error."""
    for record in records:
        if record.id == record_id:
            return record
    raise EntityNotFoundError(entity_label, record_id)


def save_negative_format(
    deps: AppDependencies,
    data: NegativeFormatInput,
    record_id: EntityId | None = None,
) -> NegativeFormat:
    """Crea o edita un formato de negativo o sensor digital.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_negative_format(new_id, data, dataset.negative_formats, now_iso)
    else:
        current = _find_by_id(
            dataset.negative_formats,
            record_id,
            "el formato de negativo/sensor",
        )
        saved = update_negative_format(current, data, dataset.negative_formats, now_iso)

    deps.repository.commit_batch(WriteBatch(negative_formats=(saved,)))
    return saved


def save_lens_mount(
    deps: AppDependencies,
    data: SimpleCatalogInput,
    record_id: EntityId | None = None,
) -> LensMount:
    """Crea o edita una montura de lente.

    See: REQ-003 (AC-003.1)
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_lens_mount(new_id, data, dataset.lens_mounts, now_iso)
    else:
        current = _find_by_id(dataset.lens_mounts, record_id, "la montura de lente")
        saved = update_lens_mount(current, data, dataset.lens_mounts, now_iso)

    deps.repository.commit_batch(WriteBatch(lens_mounts=(saved,)))
    return saved


def save_accessory_type(
    deps: AppDependencies,
    data: SimpleCatalogInput,
    record_id: EntityId | None = None,
) -> AccessoryType:
    """Crea o edita un tipo de accesorio fotográfico.

    See: REQ-003 (AC-003.1)
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_accessory_type(new_id, data, dataset.accessory_types, now_iso)
    else:
        current = _find_by_id(dataset.accessory_types, record_id, "el tipo de accesorio")
        saved = update_accessory_type(current, data, dataset.accessory_types, now_iso)

    deps.repository.commit_batch(WriteBatch(accessory_types=(saved,)))
    return saved


def save_film_manufacturer(
    deps: AppDependencies,
    data: SimpleCatalogInput,
    record_id: EntityId | None = None,
) -> FilmManufacturer:
    """Crea o edita un fabricante de película analógica.

    See: REQ-003 (AC-003.1)
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_film_manufacturer(new_id, data, dataset.film_manufacturers, now_iso)
    else:
        current = _find_by_id(
            dataset.film_manufacturers,
            record_id,
            "el fabricante de película",
        )
        saved = update_film_manufacturer(current, data, dataset.film_manufacturers, now_iso)

    deps.repository.commit_batch(WriteBatch(film_manufacturers=(saved,)))
    return saved


def save_film_stock(
    deps: AppDependencies,
    data: FilmStockInput,
    record_id: EntityId | None = None,
) -> FilmStock:
    """Crea o edita un tipo de película analógica.

    See: REQ-004 (AC-004.1, AC-004.2), REQ-007
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_film_stock(
            new_id,
            data,
            dataset.film_stocks,
            dataset.film_manufacturers,
            dataset.dev_processes,
            now_iso,
        )
    else:
        current = _find_by_id(dataset.film_stocks, record_id, "el tipo de película")
        saved = update_film_stock(
            current,
            data,
            dataset.film_stocks,
            dataset.film_manufacturers,
            dataset.dev_processes,
            now_iso,
        )

    deps.repository.commit_batch(WriteBatch(film_stocks=(saved,)))
    return saved


def save_dev_process(
    deps: AppDependencies,
    data: SimpleCatalogInput,
    record_id: EntityId | None = None,
) -> DevProcess:
    """Crea o edita un proceso químico de revelado.

    See: REQ-003 (AC-003.1), REQ-005
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_dev_process(new_id, data, dataset.dev_processes, now_iso)
    else:
        current = _find_by_id(dataset.dev_processes, record_id, "el proceso de revelado")
        saved = update_dev_process(current, data, dataset.dev_processes, now_iso)

    deps.repository.commit_batch(WriteBatch(dev_processes=(saved,)))
    return saved


def save_dev_formula(
    deps: AppDependencies,
    data: DevFormulaInput,
    record_id: EntityId | None = None,
) -> DevFormula:
    """Crea o edita una fórmula de revelado generando IDs para pasos nuevos.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()
    missing_step_ids = sum(
        1 for step in data.steps if step.id is None or step.id.strip() == ""
    )
    step_ids = tuple(deps.id_generator.generate_id() for _ in range(missing_step_ids))

    if record_id is None:
        new_id = deps.id_generator.generate_id()
        saved = create_dev_formula(
            new_id,
            data,
            step_ids,
            dataset.dev_formulas,
            dataset.dev_processes,
            now_iso,
        )
    else:
        current = _find_by_id(dataset.dev_formulas, record_id, "la fórmula de revelado")
        saved = update_dev_formula(
            current,
            data,
            step_ids,
            dataset.dev_formulas,
            dataset.dev_processes,
            now_iso,
        )

    deps.repository.commit_batch(WriteBatch(dev_formulas=(saved,)))
    return saved


def set_catalog_record_status(
    deps: AppDependencies,
    catalog: CatalogKind,
    record_id: EntityId,
    status: RecordStatus,
) -> CatalogRecord:
    """Archiva o reactiva un registro de cualquiera de los 7 catálogos maestros.

    See: REQ-006 (AC-006.1, AC-006.2), REQ-007 (AC-007.1), INV-07
    """
    dataset = deps.repository.load_dataset()
    now_iso = deps.clock.now_iso()

    if catalog == "negative_formats":
        current_fmt = _find_by_id(
            dataset.negative_formats,
            record_id,
            "el formato de negativo/sensor",
        )
        updated_fmt = set_master_record_status(current_fmt, status, now_iso)
        deps.repository.commit_batch(WriteBatch(negative_formats=(updated_fmt,)))
        return updated_fmt

    if catalog == "lens_mounts":
        current_mount = _find_by_id(dataset.lens_mounts, record_id, "la montura de lente")
        updated_mount = set_master_record_status(current_mount, status, now_iso)
        deps.repository.commit_batch(WriteBatch(lens_mounts=(updated_mount,)))
        return updated_mount

    if catalog == "accessory_types":
        current_type = _find_by_id(
            dataset.accessory_types,
            record_id,
            "el tipo de accesorio",
        )
        updated_type = set_master_record_status(current_type, status, now_iso)
        deps.repository.commit_batch(WriteBatch(accessory_types=(updated_type,)))
        return updated_type

    if catalog == "film_manufacturers":
        current_mfg = _find_by_id(
            dataset.film_manufacturers,
            record_id,
            "el fabricante de película",
        )
        updated_mfg = set_master_record_status(current_mfg, status, now_iso)
        deps.repository.commit_batch(WriteBatch(film_manufacturers=(updated_mfg,)))
        return updated_mfg

    if catalog == "film_stocks":
        current_stock = _find_by_id(dataset.film_stocks, record_id, "el tipo de película")
        updated_stock = set_master_record_status(current_stock, status, now_iso)
        deps.repository.commit_batch(WriteBatch(film_stocks=(updated_stock,)))
        return updated_stock

    if catalog == "dev_processes":
        current_proc = _find_by_id(
            dataset.dev_processes,
            record_id,
            "el proceso de revelado",
        )
        updated_proc = set_master_record_status(current_proc, status, now_iso)
        deps.repository.commit_batch(WriteBatch(dev_processes=(updated_proc,)))
        return updated_proc

    current_formula = _find_by_id(
        dataset.dev_formulas,
        record_id,
        "la fórmula de revelado",
    )
    updated_formula = set_master_record_status(current_formula, status, now_iso)
    deps.repository.commit_batch(WriteBatch(dev_formulas=(updated_formula,)))
    return updated_formula
