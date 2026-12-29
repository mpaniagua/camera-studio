"""Pruebas unitarias para las reglas de catálogos maestros (TASK-09).

Cubre los criterios de aceptación AC-002.1..AC-007.1, validaciones de
AgitationConfig, duplicados entre archivados y reactivación.

See: REQ-002 (AC-002.1, AC-002.2), REQ-003 (AC-003.1), REQ-004 (AC-004.1,
    AC-004.2), REQ-005 (AC-005.1, AC-005.2), REQ-006 (AC-006.1, AC-006.2),
    REQ-007 (AC-007.1), INV-07
"""

from __future__ import annotations

import pytest

from camera_studio.domain.catalog_rules import (
    DevFormulaInput,
    FilmStockInput,
    FormulaStepInput,
    NegativeFormatInput,
    SimpleCatalogInput,
    create_accessory_type,
    create_dev_formula,
    create_dev_process,
    create_film_manufacturer,
    create_film_stock,
    create_lens_mount,
    create_negative_format,
    forbid_physical_delete,
    set_master_record_status,
    update_accessory_type,
    update_dev_formula,
    update_dev_process,
    update_film_manufacturer,
    update_film_stock,
    update_lens_mount,
    update_negative_format,
)
from camera_studio.domain.errors import (
    DuplicateNameError,
    EntityNotFoundError,
    PhysicalDeleteForbiddenError,
    ValidationError,
)
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    DevProcess,
    FilmManufacturer,
    FormatCategory,
    RecordStatus,
)

NOW_1 = "2026-12-29T10:00:00.000Z"
NOW_2 = "2026-12-29T11:00:00.000Z"


def _make_manufacturer(
    m_id: str = "mfg-1",
    name: str = "Ilford",
    status: RecordStatus = RecordStatus.ACTIVE,
) -> FilmManufacturer:
    return FilmManufacturer(
        id=m_id,
        name=name,
        country_or_notes="Reino Unido",
        status=status,
        created_at=NOW_1,
        updated_at=NOW_1,
    )


def _make_process(
    p_id: str = "proc-1",
    name: str = "B&N",
    status: RecordStatus = RecordStatus.ACTIVE,
) -> DevProcess:
    return DevProcess(
        id=p_id,
        name=name,
        description="Blanco y Negro",
        status=status,
        created_at=NOW_1,
        updated_at=NOW_1,
    )


# ============================================================================
# Formatos de Negativo / Sensor (AC-002.1, AC-002.2)
# ============================================================================


def test_create_negative_format_medium_120_happy_path() -> None:
    """AC-002.1: crear formato 6x12 Panorámico en Formato Medio 120."""
    fmt = create_negative_format(
        id="fmt-1",
        data=NegativeFormatInput(
            name="  6×12 Panorámico  ",
            category=FormatCategory.MEDIUM_120,
            code_prefix=" 120 ",
            dimensions=" 56×112 mm ",
            standard_capacity=6,
        ),
        existing=(),
        now_iso=NOW_1,
    )
    assert fmt.id == "fmt-1"
    assert fmt.name == "6×12 Panorámico"
    assert fmt.category == FormatCategory.MEDIUM_120
    assert fmt.code_prefix == "120"
    assert fmt.dimensions == "56×112 mm"
    assert fmt.standard_capacity == 6
    assert fmt.status == RecordStatus.ACTIVE
    assert fmt.created_at == NOW_1
    assert fmt.updated_at == NOW_1


def test_update_negative_format_changes_prefix_without_mutating_previous() -> None:
    """AC-002.2: editar prefijo de 4x5 a 45 produce nueva instancia."""
    original = create_negative_format(
        id="fmt-4x5",
        data=NegativeFormatInput(
            name='Gran Formato 4×5"',
            category=FormatCategory.LARGE_FORMAT,
            code_prefix="4x5",
            dimensions='4×5"',
            standard_capacity=1,
        ),
        existing=(),
        now_iso=NOW_1,
    )
    updated = update_negative_format(
        current=original,
        data=NegativeFormatInput(
            name='Gran Formato 4×5"',
            category=FormatCategory.LARGE_FORMAT,
            code_prefix="45",
            dimensions='4×5"',
            standard_capacity=1,
        ),
        existing=(original,),
        now_iso=NOW_2,
    )
    assert original.code_prefix == "4X5"
    assert updated.code_prefix == "45"
    assert updated.id == original.id
    assert updated.created_at == NOW_1
    assert updated.updated_at == NOW_2


def test_create_negative_format_large_format_requires_capacity_one() -> None:
    """Gran Formato exige standard_capacity == 1."""
    for bad_capacity in (None, 0, 2, 10):
        with pytest.raises(ValidationError):
            create_negative_format(
                id="fmt-lf",
                data=NegativeFormatInput(
                    name='8×10"',
                    category=FormatCategory.LARGE_FORMAT,
                    code_prefix="8X10",
                    dimensions='8×10"',
                    standard_capacity=bad_capacity,
                ),
                existing=(),
                now_iso=NOW_1,
            )


def test_create_negative_format_roll_capacity_optional_or_positive() -> None:
    """35mm y 120 permiten capacity None o entero > 0."""
    fmt = create_negative_format(
        id="fmt-35",
        data=NegativeFormatInput(
            name="35mm Bulk",
            category=FormatCategory.MM35,
            code_prefix="35",
            dimensions="24×36 mm",
            standard_capacity=None,
        ),
        existing=(),
        now_iso=NOW_1,
    )
    assert fmt.standard_capacity is None

    with pytest.raises(ValidationError):
        create_negative_format(
            id="fmt-35-bad",
            data=NegativeFormatInput(
                name="35mm Malo",
                category=FormatCategory.MM35,
                code_prefix="35",
                dimensions="24×36 mm",
                standard_capacity=0,
            ),
            existing=(),
            now_iso=NOW_1,
        )


def test_create_negative_format_analog_requires_prefix() -> None:
    """Categorías analógicas exigen prefijo no vacío y alfanumérico."""
    with pytest.raises(ValidationError):
        create_negative_format(
            id="fmt-no-prefix",
            data=NegativeFormatInput(
                name="35mm Sin Prefijo",
                category=FormatCategory.MM35,
                code_prefix=None,
                dimensions="24×36 mm",
                standard_capacity=36,
            ),
            existing=(),
            now_iso=NOW_1,
        )


def test_create_negative_format_digital_rules() -> None:
    """Digital normaliza prefijo vacío a None y rechaza prefijo/capacidad."""
    fmt = create_negative_format(
        id="fmt-dig",
        data=NegativeFormatInput(
            name="Digital APS-C",
            category=FormatCategory.DIGITAL,
            code_prefix="   ",
            dimensions="23.5×15.6 mm",
            standard_capacity=None,
        ),
        existing=(),
        now_iso=NOW_1,
    )
    assert fmt.code_prefix is None
    assert fmt.standard_capacity is None

    with pytest.raises(ValidationError):
        create_negative_format(
            id="fmt-dig-prefix",
            data=NegativeFormatInput(
                name="Digital con prefijo",
                category=FormatCategory.DIGITAL,
                code_prefix="DIG",
                dimensions="23.5×15.6 mm",
                standard_capacity=None,
            ),
            existing=(),
            now_iso=NOW_1,
        )

    with pytest.raises(ValidationError):
        create_negative_format(
            id="fmt-dig-cap",
            data=NegativeFormatInput(
                name="Digital con capacidad",
                category=FormatCategory.DIGITAL,
                code_prefix=None,
                dimensions="23.5×15.6 mm",
                standard_capacity=36,
            ),
            existing=(),
            now_iso=NOW_1,
        )


def test_negative_format_duplicate_name_case_insensitive_only_among_active() -> None:
    """Unicidad entre activos; duplicado permitido si el existente está archivado."""
    existing = create_negative_format(
        id="fmt-1",
        data=NegativeFormatInput(
            name="35mm Full Frame",
            category=FormatCategory.MM35,
            code_prefix="35",
            dimensions="24×36 mm",
            standard_capacity=36,
        ),
        existing=(),
        now_iso=NOW_1,
    )
    with pytest.raises(DuplicateNameError):
        create_negative_format(
            id="fmt-2",
            data=NegativeFormatInput(
                name="35mm full frame",
                category=FormatCategory.MM35,
                code_prefix="35",
                dimensions="24×36 mm",
                standard_capacity=36,
            ),
            existing=(existing,),
            now_iso=NOW_1,
        )

    archived = set_master_record_status(existing, RecordStatus.ARCHIVED, NOW_2)
    recreated = create_negative_format(
        id="fmt-3",
        data=NegativeFormatInput(
            name="35mm full frame",
            category=FormatCategory.MM35,
            code_prefix="35",
            dimensions="24×36 mm",
            standard_capacity=36,
        ),
        existing=(archived,),
        now_iso=NOW_2,
    )
    assert recreated.status == RecordStatus.ACTIVE


# ============================================================================
# Catálogos simples (AC-003.1)
# ============================================================================


def test_lens_mount_duplicate_name_case_insensitive() -> None:
    """AC-003.1: rechazar 'nikon f' cuando 'Nikon F' está activo."""
    nikon_f = create_lens_mount(
        id="mnt-1",
        data=SimpleCatalogInput(name="Nikon F", notes_or_description="SLR"),
        existing=(),
        now_iso=NOW_1,
    )
    with pytest.raises(DuplicateNameError):
        create_lens_mount(
            id="mnt-2",
            data=SimpleCatalogInput(name="nikon f", notes_or_description="dup"),
            existing=(nikon_f,),
            now_iso=NOW_1,
        )

    # Editar el mismo registro manteniendo su nombre debe permitirse.
    updated = update_lens_mount(
        current=nikon_f,
        data=SimpleCatalogInput(name="nikon f", notes_or_description="Actualizado"),
        existing=(nikon_f,),
        now_iso=NOW_2,
    )
    assert updated.name == "nikon f"
    assert updated.notes == "Actualizado"


def test_simple_catalogs_create_update_and_archived_name_reuse() -> None:
    """Cubre monturas, tipos de accesorio, fabricantes y procesos."""
    acc = create_accessory_type(
        "acc-1",
        SimpleCatalogInput("Flash", "Zapata"),
        (),
        NOW_1,
    )
    acc_upd = update_accessory_type(
        acc,
        SimpleCatalogInput("Flash TTL", "Zapata caliente"),
        (acc,),
        NOW_2,
    )
    assert acc_upd.description == "Zapata caliente"

    mfg = create_film_manufacturer(
        "mfg-1",
        SimpleCatalogInput("Kodak", "EE.UU."),
        (),
        NOW_1,
    )
    mfg_arch = set_master_record_status(mfg, RecordStatus.ARCHIVED, NOW_2)
    mfg_new = create_film_manufacturer(
        "mfg-2",
        SimpleCatalogInput("kodak", "Nueva entrada"),
        (mfg_arch,),
        NOW_2,
    )
    assert mfg_new.country_or_notes == "Nueva entrada"
    mfg_upd = update_film_manufacturer(
        mfg_new,
        SimpleCatalogInput("Kodak Alaris", "EE.UU."),
        (mfg_arch, mfg_new),
        NOW_2,
    )
    assert mfg_upd.name == "Kodak Alaris"

    proc = create_dev_process("proc-1", SimpleCatalogInput("E-6", "Diapositiva"), (), NOW_1)
    proc_upd = update_dev_process(
        proc,
        SimpleCatalogInput("E-6", "Inversión color"),
        (proc,),
        NOW_2,
    )
    assert proc_upd.description == "Inversión color"

    with pytest.raises(ValidationError):
        create_accessory_type("acc-bad", SimpleCatalogInput("   ", ""), (), NOW_1)


# ============================================================================
# Tipos de Película (AC-004.1, AC-004.2)
# ============================================================================


def test_create_film_stock_happy_path_and_deduplication() -> None:
    """AC-004.1: Ilford Delta 3200 con ISO 3200, B&N, 35mm y 120."""
    mfg = _make_manufacturer()
    proc = _make_process()
    stock = create_film_stock(
        id="stk-1",
        data=FilmStockInput(
            name="Ilford Delta 3200",
            manufacturer_id=mfg.id,
            nominal_iso=3200,
            recommended_process_id=proc.id,
            available_categories=(
                AnalogFormatCategory.MM35,
                AnalogFormatCategory.MEDIUM_120,
                AnalogFormatCategory.MM35,
            ),
            notes="  Grano T  ",
        ),
        existing_stocks=(),
        manufacturers=(mfg,),
        processes=(proc,),
        now_iso=NOW_1,
    )
    assert stock.nominal_iso == 3200
    assert stock.available_categories == (
        AnalogFormatCategory.MM35,
        AnalogFormatCategory.MEDIUM_120,
    )
    assert stock.notes == "Grano T"
    assert stock.status == RecordStatus.ACTIVE


def test_create_film_stock_rejects_invalid_iso_or_digital_or_missing_refs() -> None:
    """AC-004.2: ISO <= 0, categoría Digital o referencias inexistentes/archivadas."""
    mfg = _make_manufacturer()
    proc = _make_process()

    with pytest.raises(ValidationError):
        create_film_stock(
            id="stk-iso",
            data=FilmStockInput(
                name="Película ISO 0",
                manufacturer_id=mfg.id,
                nominal_iso=0,
                recommended_process_id=proc.id,
                available_categories=(AnalogFormatCategory.MM35,),
                notes="",
            ),
            existing_stocks=(),
            manufacturers=(mfg,),
            processes=(proc,),
            now_iso=NOW_1,
        )

    with pytest.raises(ValidationError):
        create_film_stock(
            id="stk-dig",
            data=FilmStockInput(
                name="Película Digital",
                manufacturer_id=mfg.id,
                nominal_iso=400,
                recommended_process_id=proc.id,
                available_categories=(FormatCategory.DIGITAL,),  # type: ignore[arg-type]
                notes="",
            ),
            existing_stocks=(),
            manufacturers=(mfg,),
            processes=(proc,),
            now_iso=NOW_1,
        )

    with pytest.raises(ValidationError):
        create_film_stock(
            id="stk-empty-cats",
            data=FilmStockInput(
                name="Sin categorías",
                manufacturer_id=mfg.id,
                nominal_iso=400,
                recommended_process_id=proc.id,
                available_categories=(),
                notes="",
            ),
            existing_stocks=(),
            manufacturers=(mfg,),
            processes=(proc,),
            now_iso=NOW_1,
        )

    with pytest.raises(EntityNotFoundError):
        create_film_stock(
            id="stk-no-mfg",
            data=FilmStockInput(
                name="Sin fabricante",
                manufacturer_id="missing",
                nominal_iso=400,
                recommended_process_id=proc.id,
                available_categories=(AnalogFormatCategory.MM35,),
                notes="",
            ),
            existing_stocks=(),
            manufacturers=(mfg,),
            processes=(proc,),
            now_iso=NOW_1,
        )

    with pytest.raises(EntityNotFoundError):
        create_film_stock(
            id="stk-no-proc",
            data=FilmStockInput(
                name="Sin proceso",
                manufacturer_id=mfg.id,
                nominal_iso=400,
                recommended_process_id="missing",
                available_categories=(AnalogFormatCategory.MM35,),
                notes="",
            ),
            existing_stocks=(),
            manufacturers=(mfg,),
            processes=(proc,),
            now_iso=NOW_1,
        )


def test_update_film_stock_allows_keeping_archived_ref_but_blocks_switching_to_archived() -> None:
    """Al editar se permite conservar una referencia archivada, no cambiar a otra."""
    mfg_active = _make_manufacturer("mfg-1", "Ilford", RecordStatus.ACTIVE)
    mfg_archived = _make_manufacturer("mfg-2", "Viejo", RecordStatus.ARCHIVED)
    proc_active = _make_process("proc-1", "B&N", RecordStatus.ACTIVE)
    proc_archived = _make_process("proc-2", "Viejo", RecordStatus.ARCHIVED)

    stock = create_film_stock(
        id="stk-1",
        data=FilmStockInput(
            name="Delta 100",
            manufacturer_id=mfg_active.id,
            nominal_iso=100,
            recommended_process_id=proc_active.id,
            available_categories=(AnalogFormatCategory.MM35,),
            notes="",
        ),
        existing_stocks=(),
        manufacturers=(mfg_active,),
        processes=(proc_active,),
        now_iso=NOW_1,
    )

    # Cambiar a fabricante archivado debe fallar.
    with pytest.raises(ValidationError):
        update_film_stock(
            current=stock,
            data=FilmStockInput(
                name="Delta 100",
                manufacturer_id=mfg_archived.id,
                nominal_iso=100,
                recommended_process_id=proc_active.id,
                available_categories=(AnalogFormatCategory.MM35,),
                notes="",
            ),
            existing_stocks=(stock,),
            manufacturers=(mfg_active, mfg_archived),
            processes=(proc_active, proc_archived),
            now_iso=NOW_2,
        )

    # Conservar el mismo fabricante ahora archivado debe funcionar.
    mfg_now_archived = set_master_record_status(mfg_active, RecordStatus.ARCHIVED, NOW_2)
    proc_now_archived = set_master_record_status(proc_active, RecordStatus.ARCHIVED, NOW_2)
    updated = update_film_stock(
        current=stock,
        data=FilmStockInput(
            name="Delta 100 Pro",
            manufacturer_id=mfg_now_archived.id,
            nominal_iso=100,
            recommended_process_id=proc_now_archived.id,
            available_categories=(AnalogFormatCategory.MM35,),
            notes="Editada",
        ),
        existing_stocks=(stock,),
        manufacturers=(mfg_now_archived,),
        processes=(proc_now_archived,),
        now_iso=NOW_2,
    )
    assert updated.name == "Delta 100 Pro"
    assert updated.updated_at == NOW_2


# ============================================================================
# Fórmulas de Revelado (AC-005.1, AC-005.2) y AgitationConfig
# ============================================================================


def test_create_dev_formula_happy_path_caffenol() -> None:
    """AC-005.1: Caffenol-C-M con 4 pasos y agitación estructurada."""
    proc = _make_process()
    formula = create_dev_formula(
        id="form-1",
        data=DevFormulaInput(
            name="Caffenol-C-M",
            process_id=proc.id,
            preparation_notes="Café soluble, carbonato, vitamina C",
            base_dilution="1+0",
            target_temp_c=20.0,
            steps=(
                FormulaStepInput(
                    name="Revelado",
                    duration_seconds=900,
                    agitation_notes="Inicial 30s, luego 10s cada 60s",
                    agitation_config=AgitationConfig(
                        initial_seconds=30,
                        interval_seconds=60,
                        duration_seconds=10,
                    ),
                ),
                FormulaStepInput(
                    name="Paro",
                    duration_seconds=60,
                    agitation_notes="Continua",
                    agitation_config=AgitationConfig(
                        initial_seconds=60,
                        interval_seconds=0,
                        duration_seconds=0,
                    ),
                ),
                FormulaStepInput(
                    name="Fijado",
                    duration_seconds=300,
                    agitation_notes="10s cada 60s",
                    agitation_config=None,
                ),
                FormulaStepInput(
                    name="Lavado",
                    duration_seconds=600,
                    agitation_notes="Flujo continuo",
                    agitation_config=None,
                ),
            ),
        ),
        step_ids=("s1", "s2", "s3", "s4"),
        existing_formulas=(),
        processes=(proc,),
        now_iso=NOW_1,
    )
    assert formula.name == "Caffenol-C-M"
    assert [s.id for s in formula.steps] == ["s1", "s2", "s3", "s4"]
    assert [s.order for s in formula.steps] == [1, 2, 3, 4]
    assert formula.steps[0].agitation_config == AgitationConfig(30, 60, 10)


def test_create_dev_formula_rejects_empty_steps_or_zero_duration() -> None:
    """AC-005.2: sin pasos o con duración 0 segundos."""
    proc = _make_process()
    with pytest.raises(ValidationError):
        create_dev_formula(
            id="form-empty",
            data=DevFormulaInput(
                name="Sin pasos",
                process_id=proc.id,
                preparation_notes="",
                base_dilution="1+1",
                target_temp_c=20.0,
                steps=(),
            ),
            step_ids=(),
            existing_formulas=(),
            processes=(proc,),
            now_iso=NOW_1,
        )

    with pytest.raises(ValidationError):
        create_dev_formula(
            id="form-zero",
            data=DevFormulaInput(
                name="Paso cero",
                process_id=proc.id,
                preparation_notes="",
                base_dilution="1+1",
                target_temp_c=20.0,
                steps=(
                    FormulaStepInput(
                        name="Revelado",
                        duration_seconds=0,
                        agitation_notes="",
                        agitation_config=None,
                    ),
                ),
            ),
            step_ids=("s1",),
            existing_formulas=(),
            processes=(proc,),
            now_iso=NOW_1,
        )


def test_dev_formula_agitation_config_validation() -> None:
    """Valida reglas de AgitationConfig: negativos, interval=0 y duration>interval."""
    proc = _make_process()
    invalid_configs = (
        AgitationConfig(initial_seconds=-1, interval_seconds=0, duration_seconds=0),
        AgitationConfig(initial_seconds=0, interval_seconds=-10, duration_seconds=0),
        AgitationConfig(initial_seconds=0, interval_seconds=60, duration_seconds=-5),
        AgitationConfig(initial_seconds=0, interval_seconds=0, duration_seconds=10),
        AgitationConfig(initial_seconds=0, interval_seconds=30, duration_seconds=31),
    )
    for bad_config in invalid_configs:
        with pytest.raises(ValidationError):
            create_dev_formula(
                id="form-bad-ag",
                data=DevFormulaInput(
                    name="Agitación mala",
                    process_id=proc.id,
                    preparation_notes="",
                    base_dilution="1+1",
                    target_temp_c=20.0,
                    steps=(
                        FormulaStepInput(
                            name="Revelado",
                            duration_seconds=300,
                            agitation_notes="",
                            agitation_config=bad_config,
                        ),
                    ),
                ),
                step_ids=("s1",),
                existing_formulas=(),
                processes=(proc,),
                now_iso=NOW_1,
            )


def test_update_dev_formula_preserves_existing_step_ids_and_allocates_new() -> None:
    """Al editar, conserva step.id existentes y usa step_ids solo para los nuevos."""
    proc = _make_process()
    original = create_dev_formula(
        id="form-1",
        data=DevFormulaInput(
            name="D-76",
            process_id=proc.id,
            preparation_notes="",
            base_dilution="1+1",
            target_temp_c=20.0,
            steps=(
                FormulaStepInput("Revelado", 585, "", None),
            ),
        ),
        step_ids=("s-existing",),
        existing_formulas=(),
        processes=(proc,),
        now_iso=NOW_1,
    )
    updated = update_dev_formula(
        current=original,
        data=DevFormulaInput(
            name="D-76 Editada",
            process_id=proc.id,
            preparation_notes="Con paro",
            base_dilution="1+1",
            target_temp_c=20.0,
            steps=(
                FormulaStepInput("Revelado", 600, "", None, id="s-existing"),
                FormulaStepInput("Paro", 60, "", None),
            ),
        ),
        step_ids=("s-new",),
        existing_formulas=(original,),
        processes=(proc,),
        now_iso=NOW_2,
    )
    assert [s.id for s in updated.steps] == ["s-existing", "s-new"]
    assert [s.order for s in updated.steps] == [1, 2]

    # Faltan step_ids para pasos sin id -> ValidationError.
    with pytest.raises(ValidationError):
        update_dev_formula(
            current=updated,
            data=DevFormulaInput(
                name="D-76 Editada",
                process_id=proc.id,
                preparation_notes="",
                base_dilution="1+1",
                target_temp_c=20.0,
                steps=(
                    FormulaStepInput("Revelado", 600, "", None),
                    FormulaStepInput("Paro", 60, "", None),
                ),
            ),
            step_ids=("only-one",),
            existing_formulas=(updated,),
            processes=(proc,),
            now_iso=NOW_2,
        )


# ============================================================================
# Archivo / Reactivación y Prohibición de Borrado Físico (AC-006.1..AC-007.1)
# ============================================================================


def test_archive_and_reactivate_master_record_is_immutable() -> None:
    """AC-006.1 / AC-006.2: archivar y reactivar sin mutar el registro original."""
    m42 = create_lens_mount(
        id="mnt-m42",
        data=SimpleCatalogInput(name="M42", notes_or_description="Rosca"),
        existing=(),
        now_iso=NOW_1,
    )
    archived = set_master_record_status(m42, RecordStatus.ARCHIVED, NOW_2)
    assert m42.status == RecordStatus.ACTIVE
    assert m42.updated_at == NOW_1
    assert archived.status == RecordStatus.ARCHIVED
    assert archived.updated_at == NOW_2

    reactivated = set_master_record_status(archived, RecordStatus.ACTIVE, NOW_2)
    assert reactivated.status == RecordStatus.ACTIVE
    assert reactivated.id == m42.id


def test_forbid_physical_delete_always_raises() -> None:
    """AC-007.1: borrado físico siempre lanza PhysicalDeleteForbiddenError."""
    with pytest.raises(PhysicalDeleteForbiddenError) as exc_info:
        forbid_physical_delete("Montura de Lente")
    assert "Montura de Lente" in exc_info.value.message
