"""Pruebas de integración sobre SQLite real para catalog_use_cases.

See: REQ-002..REQ-007 (AC-002.1..AC-007.1), INV-01, INV-07
"""

from __future__ import annotations

import pytest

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
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.catalog_rules import (
    DevFormulaInput,
    FilmStockInput,
    FormulaStepInput,
    NegativeFormatInput,
    SimpleCatalogInput,
)
from camera_studio.domain.errors import (
    DuplicateNameError,
    EntityNotFoundError,
    ValidationError,
)
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    FormatCategory,
    RecordStatus,
)
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository


def _build_deps(sqlite_url: str) -> AppDependencies:
    deps = create_runtime_dependencies(sqlite_url)
    initialize_application_storage(deps)
    return deps


def _reload_dataset_fresh(deps: AppDependencies, sqlite_url: str) -> AppDependencies:
    assert isinstance(deps.repository, SqlAlchemyRepository)
    deps.repository.invalidate_cache()
    fresh = create_runtime_dependencies(sqlite_url)
    return fresh


def test_negative_format_crud_duplicates_and_persistence(tmp_sqlite_url: str) -> None:
    """Crea, edita, archiva, reactiva y valida duplicados en formatos."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        created = save_negative_format(
            deps,
            NegativeFormatInput(
                name="5x7 Pulgadas Test",
                category=FormatCategory.LARGE_FORMAT,
                code_prefix="5x7",
                dimensions="127x178 mm",
                standard_capacity=1,
            ),
        )
        assert created.code_prefix == "5X7"
        assert created.standard_capacity == 1
        assert created.status == RecordStatus.ACTIVE

        with pytest.raises(DuplicateNameError):
            save_negative_format(
                deps,
                NegativeFormatInput(
                    name="5x7 pulgadas test",
                    category=FormatCategory.LARGE_FORMAT,
                    code_prefix="5X7",
                    dimensions="127x178 mm",
                    standard_capacity=1,
                ),
            )

        updated = save_negative_format(
            deps,
            NegativeFormatInput(
                name="5x7 Placa Especial",
                category=FormatCategory.LARGE_FORMAT,
                code_prefix="5X7B",
                dimensions="127x178 mm",
                standard_capacity=1,
            ),
            record_id=created.id,
        )
        assert updated.id == created.id
        assert updated.name == "5x7 Placa Especial"
        assert updated.code_prefix == "5X7B"

        archived = set_catalog_record_status(
            deps,
            "negative_formats",
            created.id,
            RecordStatus.ARCHIVED,
        )
        assert archived.status == RecordStatus.ARCHIVED

        reactivated = set_catalog_record_status(
            deps,
            "negative_formats",
            created.id,
            RecordStatus.ACTIVE,
        )
        assert reactivated.status == RecordStatus.ACTIVE

        fresh = _reload_dataset_fresh(deps, tmp_sqlite_url)
        try:
            loaded = fresh.repository.load_dataset().negative_formats
            match = next(item for item in loaded if item.id == created.id)
            assert match.name == "5x7 Placa Especial"
            assert match.code_prefix == "5X7B"
            assert match.status == RecordStatus.ACTIVE
        finally:
            fresh.repository.close()
    finally:
        deps.repository.close()


def test_simple_catalogs_crud_duplicates_and_status(tmp_sqlite_url: str) -> None:
    """Cubre creación, edición, duplicados y archivo/reactivación en catálogos simples."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        cases: list[tuple[CatalogKind, str]] = [
            ("lens_mounts", "Montura Test Z"),
            ("accessory_types", "Filtro Test IR"),
            ("film_manufacturers", "Fabricante Test Labs"),
            ("dev_processes", "Proceso Test C-41B"),
        ]

        created_ids: dict[CatalogKind, str] = {}
        for kind, name in cases:
            rec: CatalogRecord
            upd: CatalogRecord
            if kind == "lens_mounts":
                rec = save_lens_mount(
                    deps,
                    SimpleCatalogInput(name=name, notes_or_description="n1"),
                )
                with pytest.raises(DuplicateNameError):
                    save_lens_mount(
                        deps,
                        SimpleCatalogInput(name=name.upper(), notes_or_description="dup"),
                    )
                upd = save_lens_mount(
                    deps,
                    SimpleCatalogInput(name=f"{name} Edit", notes_or_description="n2"),
                    record_id=rec.id,
                )
            elif kind == "accessory_types":
                rec = save_accessory_type(
                    deps,
                    SimpleCatalogInput(name=name, notes_or_description="n1"),
                )
                with pytest.raises(DuplicateNameError):
                    save_accessory_type(
                        deps,
                        SimpleCatalogInput(name=name.lower(), notes_or_description="dup"),
                    )
                upd = save_accessory_type(
                    deps,
                    SimpleCatalogInput(name=f"{name} Edit", notes_or_description="n2"),
                    record_id=rec.id,
                )
            elif kind == "film_manufacturers":
                rec = save_film_manufacturer(
                    deps,
                    SimpleCatalogInput(name=name, notes_or_description="n1"),
                )
                with pytest.raises(DuplicateNameError):
                    save_film_manufacturer(
                        deps,
                        SimpleCatalogInput(name=name.upper(), notes_or_description="dup"),
                    )
                upd = save_film_manufacturer(
                    deps,
                    SimpleCatalogInput(name=f"{name} Edit", notes_or_description="n2"),
                    record_id=rec.id,
                )
            else:
                rec = save_dev_process(
                    deps,
                    SimpleCatalogInput(name=name, notes_or_description="n1"),
                )
                with pytest.raises(DuplicateNameError):
                    save_dev_process(
                        deps,
                        SimpleCatalogInput(name=name.lower(), notes_or_description="dup"),
                    )
                upd = save_dev_process(
                    deps,
                    SimpleCatalogInput(name=f"{name} Edit", notes_or_description="n2"),
                    record_id=rec.id,
                )

            assert upd.name == f"{name} Edit"
            created_ids[kind] = rec.id
            archived = set_catalog_record_status(deps, kind, rec.id, RecordStatus.ARCHIVED)
            assert archived.status == RecordStatus.ARCHIVED
            reactivated = set_catalog_record_status(deps, kind, rec.id, RecordStatus.ACTIVE)
            assert reactivated.status == RecordStatus.ACTIVE

        fresh = _reload_dataset_fresh(deps, tmp_sqlite_url)
        try:
            ds = fresh.repository.load_dataset()
            assert any(
                item.id == created_ids["lens_mounts"] and item.status == RecordStatus.ACTIVE
                for item in ds.lens_mounts
            )
            assert any(
                item.id == created_ids["accessory_types"] and item.status == RecordStatus.ACTIVE
                for item in ds.accessory_types
            )
            assert any(
                item.id == created_ids["film_manufacturers"] and item.status == RecordStatus.ACTIVE
                for item in ds.film_manufacturers
            )
            assert any(
                item.id == created_ids["dev_processes"] and item.status == RecordStatus.ACTIVE
                for item in ds.dev_processes
            )
        finally:
            fresh.repository.close()
    finally:
        deps.repository.close()


def test_film_stock_crud_validation_and_persistence(tmp_sqlite_url: str) -> None:
    """Valida creación, edición, referencias inexistentes, ISO inválido y estado."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        mfg = save_film_manufacturer(
            deps,
            SimpleCatalogInput(name="Ilford Test", notes_or_description="UK"),
        )
        proc = save_dev_process(
            deps,
            SimpleCatalogInput(name="B&N Test", notes_or_description="Blanco y negro"),
        )

        with pytest.raises(EntityNotFoundError):
            save_film_stock(
                deps,
                FilmStockInput(
                    name="Film Fantasma",
                    manufacturer_id="missing-mfg",
                    nominal_iso=400,
                    recommended_process_id=proc.id,
                    available_categories=(AnalogFormatCategory.MM35,),
                    notes="",
                ),
            )

        with pytest.raises(EntityNotFoundError):
            save_film_stock(
                deps,
                FilmStockInput(
                    name="Film Sin Proceso",
                    manufacturer_id=mfg.id,
                    nominal_iso=400,
                    recommended_process_id="missing-proc",
                    available_categories=(AnalogFormatCategory.MM35,),
                    notes="",
                ),
            )

        with pytest.raises(ValidationError):
            save_film_stock(
                deps,
                FilmStockInput(
                    name="Film ISO Cero",
                    manufacturer_id=mfg.id,
                    nominal_iso=0,
                    recommended_process_id=proc.id,
                    available_categories=(AnalogFormatCategory.MM35,),
                    notes="",
                ),
            )

        created = save_film_stock(
            deps,
            FilmStockInput(
                name="HP5 Plus Test",
                manufacturer_id=mfg.id,
                nominal_iso=400,
                recommended_process_id=proc.id,
                available_categories=(AnalogFormatCategory.MM35, AnalogFormatCategory.MEDIUM_120),
                notes="Versátil",
            ),
        )
        assert created.nominal_iso == 400
        assert created.status == RecordStatus.ACTIVE

        with pytest.raises(DuplicateNameError):
            save_film_stock(
                deps,
                FilmStockInput(
                    name="hp5 plus test",
                    manufacturer_id=mfg.id,
                    nominal_iso=400,
                    recommended_process_id=proc.id,
                    available_categories=(AnalogFormatCategory.MM35,),
                    notes="",
                ),
            )

        updated = save_film_stock(
            deps,
            FilmStockInput(
                name="HP5 Plus Test v2",
                manufacturer_id=mfg.id,
                nominal_iso=800,
                recommended_process_id=proc.id,
                available_categories=(AnalogFormatCategory.MM35,),
                notes="Empuje base",
            ),
            record_id=created.id,
        )
        assert updated.name == "HP5 Plus Test v2"
        assert updated.nominal_iso == 800

        archived = set_catalog_record_status(deps, "film_stocks", created.id, RecordStatus.ARCHIVED)
        assert archived.status == RecordStatus.ARCHIVED
        reactivated = set_catalog_record_status(
            deps,
            "film_stocks",
            created.id,
            RecordStatus.ACTIVE,
        )
        assert reactivated.status == RecordStatus.ACTIVE

        fresh = _reload_dataset_fresh(deps, tmp_sqlite_url)
        try:
            loaded = fresh.repository.load_dataset().film_stocks
            match = next(item for item in loaded if item.id == created.id)
            assert match.name == "HP5 Plus Test v2"
            assert match.nominal_iso == 800
            assert match.status == RecordStatus.ACTIVE
        finally:
            fresh.repository.close()
    finally:
        deps.repository.close()


def test_dev_formula_crud_step_id_generation_and_persistence(tmp_sqlite_url: str) -> None:
    """Valida generación de step_ids, preservación en edición, duplicados y referencias."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        proc = save_dev_process(
            deps,
            SimpleCatalogInput(name="B&N Formula Test", notes_or_description=""),
        )

        with pytest.raises(EntityNotFoundError):
            save_dev_formula(
                deps,
                DevFormulaInput(
                    name="Fórmula Inválida",
                    process_id="missing-process",
                    preparation_notes="",
                    base_dilution="1+1",
                    target_temp_c=20.0,
                    steps=(
                        FormulaStepInput(
                            name="Revelado",
                            duration_seconds=300,
                            agitation_notes="",
                            agitation_config=None,
                        ),
                    ),
                ),
            )

        created = save_dev_formula(
            deps,
            DevFormulaInput(
                name="ID-11 Test",
                process_id=proc.id,
                preparation_notes="Filtrar antes de usar",
                base_dilution="1+1",
                target_temp_c=20.0,
                steps=(
                    FormulaStepInput(
                        name="Revelado",
                        duration_seconds=660,
                        agitation_notes="4 inversiones por minuto",
                        agitation_config=AgitationConfig(
                            initial_seconds=30,
                            interval_seconds=60,
                            duration_seconds=10,
                        ),
                    ),
                    FormulaStepInput(
                        name="Fijado",
                        duration_seconds=300,
                        agitation_notes="Continua 30s",
                        agitation_config=None,
                    ),
                ),
            ),
        )
        assert len(created.steps) == 2
        assert created.steps[0].id
        assert created.steps[1].id
        assert created.steps[0].id != created.steps[1].id

        with pytest.raises(DuplicateNameError):
            save_dev_formula(
                deps,
                DevFormulaInput(
                    name="id-11 test",
                    process_id=proc.id,
                    preparation_notes="",
                    base_dilution="1+1",
                    target_temp_c=20.0,
                    steps=(
                        FormulaStepInput(
                            name="Revelado",
                            duration_seconds=300,
                            agitation_notes="",
                            agitation_config=None,
                        ),
                    ),
                ),
            )

        updated = save_dev_formula(
            deps,
            DevFormulaInput(
                name="ID-11 Test Editada",
                process_id=proc.id,
                preparation_notes="Notas actualizadas",
                base_dilution="1+3",
                target_temp_c=20.0,
                steps=(
                    FormulaStepInput(
                        id=created.steps[0].id,
                        name="Revelado",
                        duration_seconds=720,
                        agitation_notes="4 inversiones por minuto",
                        agitation_config=None,
                    ),
                    FormulaStepInput(
                        name="Paro",
                        duration_seconds=60,
                        agitation_notes="Suave",
                        agitation_config=None,
                    ),
                ),
            ),
            record_id=created.id,
        )
        assert updated.steps[0].id == created.steps[0].id
        assert updated.steps[1].id
        assert updated.steps[1].id != created.steps[0].id
        assert updated.steps[1].id != created.steps[1].id

        archived = set_catalog_record_status(
            deps,
            "dev_formulas",
            created.id,
            RecordStatus.ARCHIVED,
        )
        assert archived.status == RecordStatus.ARCHIVED
        reactivated = set_catalog_record_status(
            deps,
            "dev_formulas",
            created.id,
            RecordStatus.ACTIVE,
        )
        assert reactivated.status == RecordStatus.ACTIVE

        fresh = _reload_dataset_fresh(deps, tmp_sqlite_url)
        try:
            loaded = fresh.repository.load_dataset().dev_formulas
            match = next(item for item in loaded if item.id == created.id)
            assert match.name == "ID-11 Test Editada"
            assert match.base_dilution == "1+3"
            assert len(match.steps) == 2
            assert match.steps[0].id == created.steps[0].id
            assert match.status == RecordStatus.ACTIVE
        finally:
            fresh.repository.close()
    finally:
        deps.repository.close()


def test_missing_record_id_raises_not_found(tmp_sqlite_url: str) -> None:
    """Editar o cambiar estado sobre un ID inexistente lanza EntityNotFoundError."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        catalogs: tuple[CatalogKind, ...] = (
            "negative_formats",
            "lens_mounts",
            "accessory_types",
            "film_manufacturers",
            "film_stocks",
            "dev_processes",
            "dev_formulas",
        )
        for kind in catalogs:
            with pytest.raises(EntityNotFoundError):
                set_catalog_record_status(deps, kind, "non-existent-id", RecordStatus.ARCHIVED)

        with pytest.raises(EntityNotFoundError):
            save_negative_format(
                deps,
                NegativeFormatInput(
                    name="No Existe",
                    category=FormatCategory.DIGITAL,
                    code_prefix=None,
                    dimensions="Full Frame",
                    standard_capacity=None,
                ),
                record_id="non-existent-id",
            )
    finally:
        deps.repository.close()
