"""Reglas puras de dominio para los 7 catálogos maestros de Camera Studio.

Módulo 100 % biblioteca estándar de Python sin acceso a reloj, IDs implícitos
ni capas de infraestructura.

See: REQ-002 (AC-002.1, AC-002.2), REQ-003 (AC-003.1), REQ-004 (AC-004.1,
    AC-004.2), REQ-005 (AC-005.1, AC-005.2), REQ-006 (AC-006.1, AC-006.2),
    REQ-007 (AC-007.1), INV-01, INV-07
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import NoReturn

from camera_studio.domain.errors import (
    DuplicateNameError,
    EntityNotFoundError,
    PhysicalDeleteForbiddenError,
    ValidationError,
)
from camera_studio.domain.roll_code import normalize_code_prefix
from camera_studio.domain.types import (
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    DevFormula,
    DevProcess,
    EntityId,
    FilmManufacturer,
    FilmStock,
    FormatCategory,
    FormulaStep,
    IsoTimestamp,
    LensMount,
    NegativeFormat,
    RecordStatus,
)

MasterRecord = (
    NegativeFormat
    | LensMount
    | AccessoryType
    | FilmManufacturer
    | FilmStock
    | DevProcess
    | DevFormula
)
"""Unión de todos los registros de catálogos maestros administrados.

See: REQ-006 (AC-006.1, AC-006.2), INV-07
"""

_ANALOG_CATEGORIES: frozenset[AnalogFormatCategory] = frozenset(AnalogFormatCategory)


@dataclass(frozen=True, slots=True)
class NegativeFormatInput:
    """Datos de entrada para crear o editar un formato de negativo o sensor.

    See: REQ-002 (AC-002.1, AC-002.2)
    """

    name: str
    category: FormatCategory
    code_prefix: str | None
    dimensions: str
    standard_capacity: int | None


@dataclass(frozen=True, slots=True)
class SimpleCatalogInput:
    """Datos de entrada para catálogos simples (montura, tipo accesorio, etc.).

    See: REQ-003 (AC-003.1)
    """

    name: str
    notes_or_description: str


@dataclass(frozen=True, slots=True)
class FilmStockInput:
    """Datos de entrada para crear o editar un tipo de película analógica.

    See: REQ-004 (AC-004.1, AC-004.2), REQ-007
    """

    name: str
    manufacturer_id: EntityId
    nominal_iso: int
    recommended_process_id: EntityId
    available_categories: tuple[AnalogFormatCategory, ...]
    notes: str


@dataclass(frozen=True, slots=True)
class FormulaStepInput:
    """Datos de entrada para un paso sugerido dentro de una fórmula de revelado.

    See: REQ-005 (AC-005.1, AC-005.2)
    """

    name: str
    duration_seconds: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    id: EntityId | None = None


@dataclass(frozen=True, slots=True)
class DevFormulaInput:
    """Datos de entrada para crear o editar una fórmula de revelado.

    See: REQ-005 (AC-005.1, AC-005.2)
    """

    name: str
    process_id: EntityId
    preparation_notes: str
    base_dilution: str
    target_temp_c: float
    steps: tuple[FormulaStepInput, ...]


# ============================================================================
# Validadores internos puros
# ============================================================================


def _require_non_empty(value: str, field_label: str) -> str:
    """Recorta espacios y exige que una cadena de texto no sea vacía."""
    cleaned = value.strip()
    if not cleaned:
        raise ValidationError(f"{field_label} es obligatorio y no puede estar vacío.")
    return cleaned


def _require_int(value: int, field_label: str) -> int:
    """Garantiza que el valor sea un entero real (rechaza ``bool``)."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValidationError(f"{field_label} debe ser un número entero válido.")
    return value


def _ensure_unique_active_name(
    catalog_name: str,
    name: str,
    existing: Sequence[MasterRecord],
    exclude_id: EntityId | None = None,
) -> None:
    """Exige unicidad insensible a mayúsculas entre registros activos."""
    target = name.casefold()
    for record in existing:
        if record.status != RecordStatus.ACTIVE:
            continue
        if exclude_id is not None and record.id == exclude_id:
            continue
        if record.name.strip().casefold() == target:
            raise DuplicateNameError(catalog_name, name)


def _validate_negative_format_fields(
    data: NegativeFormatInput,
    existing: Sequence[NegativeFormat],
    exclude_id: EntityId | None = None,
) -> tuple[str, str | None, str, int | None]:
    """Valida nombre, unicidad, prefijo de código y capacidad estándar."""
    name = _require_non_empty(data.name, "El nombre del formato")
    _ensure_unique_active_name("Formatos de Negativo / Sensor", name, existing, exclude_id)
    dimensions = data.dimensions.strip()

    if data.category == FormatCategory.DIGITAL:
        if data.code_prefix is not None and data.code_prefix.strip() != "":
            raise ValidationError(
                "Los formatos digitales no deben tener prefijo de código.",
                {"category": data.category.value, "code_prefix": data.code_prefix},
            )
        if data.standard_capacity is not None:
            raise ValidationError(
                "Los formatos digitales no deben definir capacidad estándar de exposiciones.",
                {"category": data.category.value, "standard_capacity": data.standard_capacity},
            )
        return name, None, dimensions, None

    if data.code_prefix is None:
        raise ValidationError(
            "El prefijo de código es obligatorio para los formatos analógicos.",
            {"category": data.category.value},
        )
    normalized_prefix = normalize_code_prefix(data.code_prefix)

    capacity = data.standard_capacity
    if data.category == FormatCategory.LARGE_FORMAT:
        if capacity is None or isinstance(capacity, bool) or capacity != 1:
            raise ValidationError(
                "La capacidad estándar para Gran Formato debe ser estrictamente 1.",
                {"category": data.category.value, "standard_capacity": capacity},
            )
        return name, normalized_prefix, dimensions, 1

    if capacity is not None:
        validated_capacity = _require_int(
            capacity, "La capacidad estándar de exposiciones"
        )
        if validated_capacity <= 0:
            raise ValidationError(
                "La capacidad estándar de exposiciones debe ser un entero positivo.",
                {"category": data.category.value, "standard_capacity": capacity},
            )
        return name, normalized_prefix, dimensions, validated_capacity

    return name, normalized_prefix, dimensions, None


def _validate_agitation_config(config: AgitationConfig, step_order: int) -> AgitationConfig:
    """Valida invariantes temporales de la configuración estructurada de agitación."""
    initial = _require_int(
        config.initial_seconds,
        f"La agitación inicial del paso {step_order}",
    )
    interval = _require_int(
        config.interval_seconds,
        f"El intervalo de agitación del paso {step_order}",
    )
    duration = _require_int(
        config.duration_seconds,
        f"La duración de agitación del paso {step_order}",
    )

    if initial < 0 or interval < 0 or duration < 0:
        raise ValidationError(
            f"Los tiempos de agitación del paso {step_order} no pueden ser negativos.",
            {
                "step_order": step_order,
                "initial_seconds": initial,
                "interval_seconds": interval,
                "duration_seconds": duration,
            },
        )
    if interval == 0 and duration != 0:
        raise ValidationError(
            f"En el paso {step_order}, si el intervalo de agitación es 0, "
            "la duración de agitación también debe ser 0.",
            {
                "step_order": step_order,
                "interval_seconds": interval,
                "duration_seconds": duration,
            },
        )
    if interval > 0 and duration > interval:
        raise ValidationError(
            f"En el paso {step_order}, la duración de agitación no puede superar "
            "al intervalo de agitación.",
            {
                "step_order": step_order,
                "interval_seconds": interval,
                "duration_seconds": duration,
            },
        )
    return AgitationConfig(
        initial_seconds=initial,
        interval_seconds=interval,
        duration_seconds=duration,
    )


def _find_manufacturer(
    manufacturers: Sequence[FilmManufacturer],
    manufacturer_id: EntityId,
) -> FilmManufacturer:
    """Busca un fabricante por ID o lanza ``EntityNotFoundError``."""
    for item in manufacturers:
        if item.id == manufacturer_id:
            return item
    raise EntityNotFoundError("el fabricante de película", manufacturer_id)


def _find_process(
    processes: Sequence[DevProcess],
    process_id: EntityId,
) -> DevProcess:
    """Busca un proceso de revelado por ID o lanza ``EntityNotFoundError``."""
    for item in processes:
        if item.id == process_id:
            return item
    raise EntityNotFoundError("el proceso de revelado", process_id)


def _validate_available_categories(
    categories: Sequence[AnalogFormatCategory],
) -> tuple[AnalogFormatCategory, ...]:
    """Exige al menos una categoría analógica válida y deduplica preservando orden."""
    if not categories:
        raise ValidationError(
            "El tipo de película debe incluir al menos una categoría de formato analógico."
        )
    deduplicated: list[AnalogFormatCategory] = []
    seen: set[AnalogFormatCategory] = set()
    for category in categories:
        if not isinstance(category, AnalogFormatCategory) or category not in _ANALOG_CATEGORIES:
            raise ValidationError(
                "Los tipos de película solo admiten formatos analógicos "
                "(35mm, Formato Medio 120 o Gran Formato).",
                {"invalid_category": str(category)},
            )
        if category not in seen:
            seen.add(category)
            deduplicated.append(category)
    return tuple(deduplicated)


def _build_formula_steps(
    step_inputs: Sequence[FormulaStepInput],
    step_ids: Sequence[EntityId],
) -> tuple[FormulaStep, ...]:
    """Construye la secuencia validada de pasos de una fórmula de revelado."""
    if not step_inputs:
        raise ValidationError(
            "La fórmula de revelado debe incluir al menos un paso sugerido."
        )

    built_steps: list[FormulaStep] = []
    next_id_index = 0
    for index, step in enumerate(step_inputs, start=1):
        step_name = _require_non_empty(step.name, f"El nombre del paso {index}")
        duration = _require_int(
            step.duration_seconds,
            f"La duración del paso {index}",
        )
        if duration <= 0:
            raise ValidationError(
                f"La duración del paso {index} debe ser mayor a 0 segundos.",
                {"step_order": index, "duration_seconds": duration},
            )
        agitation = (
            _validate_agitation_config(step.agitation_config, index)
            if step.agitation_config is not None
            else None
        )
        if step.id is not None and step.id.strip() != "":
            step_id = step.id.strip()
        else:
            if next_id_index >= len(step_ids):
                raise ValidationError(
                    "No se proporcionaron suficientes identificadores para los "
                    "pasos de la fórmula.",
                    {"required_index": next_id_index, "provided_count": len(step_ids)},
                )
            step_id = step_ids[next_id_index]
            next_id_index += 1

        built_steps.append(
            FormulaStep(
                id=step_id,
                order=index,
                name=step_name,
                duration_seconds=duration,
                agitation_notes=step.agitation_notes.strip(),
                agitation_config=agitation,
            )
        )
    return tuple(built_steps)


# ============================================================================
# Formatos de Negativo / Sensor (REQ-002)
# ============================================================================


def create_negative_format(
    id: EntityId,
    data: NegativeFormatInput,
    existing: Sequence[NegativeFormat],
    now_iso: IsoTimestamp,
) -> NegativeFormat:
    """Crea un nuevo formato de negativo o sensor en estado ``Activo``.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    name, code_prefix, dimensions, capacity = _validate_negative_format_fields(data, existing)
    return NegativeFormat(
        id=id,
        name=name,
        category=data.category,
        code_prefix=code_prefix,
        dimensions=dimensions,
        standard_capacity=capacity,
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_negative_format(
    current: NegativeFormat,
    data: NegativeFormatInput,
    existing: Sequence[NegativeFormat],
    now_iso: IsoTimestamp,
) -> NegativeFormat:
    """Actualiza un formato de negativo o sensor preservando su ID y estado.

    Cambiar ``code_prefix`` solo afecta a nuevos rollos/placas; los códigos ya
    emitidos permanecen inmutables fuera de este registro.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    name, code_prefix, dimensions, capacity = _validate_negative_format_fields(
        data,
        existing,
        exclude_id=current.id,
    )
    return NegativeFormat(
        id=current.id,
        name=name,
        category=data.category,
        code_prefix=code_prefix,
        dimensions=dimensions,
        standard_capacity=capacity,
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


# ============================================================================
# Catálogos simples: Monturas, Tipos de Accesorio, Fabricantes y Procesos
# (REQ-003, REQ-005)
# ============================================================================


def create_lens_mount(
    id: EntityId,
    data: SimpleCatalogInput,
    existing: Sequence[LensMount],
    now_iso: IsoTimestamp,
) -> LensMount:
    """Crea una nueva montura de lente en estado ``Activo``.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre de la montura")
    _ensure_unique_active_name("Monturas de Lente", name, existing)
    return LensMount(
        id=id,
        name=name,
        notes=data.notes_or_description.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_lens_mount(
    current: LensMount,
    data: SimpleCatalogInput,
    existing: Sequence[LensMount],
    now_iso: IsoTimestamp,
) -> LensMount:
    """Actualiza una montura de lente preservando su ID, estado y alta.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre de la montura")
    _ensure_unique_active_name("Monturas de Lente", name, existing, exclude_id=current.id)
    return LensMount(
        id=current.id,
        name=name,
        notes=data.notes_or_description.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


def create_accessory_type(
    id: EntityId,
    data: SimpleCatalogInput,
    existing: Sequence[AccessoryType],
    now_iso: IsoTimestamp,
) -> AccessoryType:
    """Crea un nuevo tipo de accesorio en estado ``Activo``.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre del tipo de accesorio")
    _ensure_unique_active_name("Tipos de Accesorios", name, existing)
    return AccessoryType(
        id=id,
        name=name,
        description=data.notes_or_description.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_accessory_type(
    current: AccessoryType,
    data: SimpleCatalogInput,
    existing: Sequence[AccessoryType],
    now_iso: IsoTimestamp,
) -> AccessoryType:
    """Actualiza un tipo de accesorio preservando su ID, estado y alta.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre del tipo de accesorio")
    _ensure_unique_active_name("Tipos de Accesorios", name, existing, exclude_id=current.id)
    return AccessoryType(
        id=current.id,
        name=name,
        description=data.notes_or_description.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


def create_film_manufacturer(
    id: EntityId,
    data: SimpleCatalogInput,
    existing: Sequence[FilmManufacturer],
    now_iso: IsoTimestamp,
) -> FilmManufacturer:
    """Crea un nuevo fabricante de película en estado ``Activo``.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre del fabricante")
    _ensure_unique_active_name("Fabricantes de Película", name, existing)
    return FilmManufacturer(
        id=id,
        name=name,
        country_or_notes=data.notes_or_description.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_film_manufacturer(
    current: FilmManufacturer,
    data: SimpleCatalogInput,
    existing: Sequence[FilmManufacturer],
    now_iso: IsoTimestamp,
) -> FilmManufacturer:
    """Actualiza un fabricante de película preservando su ID, estado y alta.

    See: REQ-003 (AC-003.1)
    """
    name = _require_non_empty(data.name, "El nombre del fabricante")
    _ensure_unique_active_name("Fabricantes de Película", name, existing, exclude_id=current.id)
    return FilmManufacturer(
        id=current.id,
        name=name,
        country_or_notes=data.notes_or_description.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


def create_dev_process(
    id: EntityId,
    data: SimpleCatalogInput,
    existing: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevProcess:
    """Crea un nuevo proceso de revelado en estado ``Activo``.

    See: REQ-003 (AC-003.1), REQ-005
    """
    name = _require_non_empty(data.name, "El nombre del proceso")
    _ensure_unique_active_name("Procesos de Revelado", name, existing)
    return DevProcess(
        id=id,
        name=name,
        description=data.notes_or_description.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_dev_process(
    current: DevProcess,
    data: SimpleCatalogInput,
    existing: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevProcess:
    """Actualiza un proceso de revelado preservando su ID, estado y alta.

    See: REQ-003 (AC-003.1), REQ-005
    """
    name = _require_non_empty(data.name, "El nombre del proceso")
    _ensure_unique_active_name("Procesos de Revelado", name, existing, exclude_id=current.id)
    return DevProcess(
        id=current.id,
        name=name,
        description=data.notes_or_description.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


# ============================================================================
# Tipos de Película (REQ-004, REQ-007)
# ============================================================================


def create_film_stock(
    id: EntityId,
    data: FilmStockInput,
    existing_stocks: Sequence[FilmStock],
    manufacturers: Sequence[FilmManufacturer],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> FilmStock:
    """Crea un nuevo tipo de película analógica en estado ``Activo``.

    See: REQ-004 (AC-004.1, AC-004.2), REQ-007
    """
    name = _require_non_empty(data.name, "El nombre del tipo de película")
    _ensure_unique_active_name("Tipos de Película", name, existing_stocks)

    manufacturer = _find_manufacturer(manufacturers, data.manufacturer_id)
    if manufacturer.status != RecordStatus.ACTIVE:
        raise ValidationError(
            "El fabricante seleccionado está archivado y no puede asignarse a un "
            "nuevo tipo de película.",
            {"manufacturer_id": data.manufacturer_id},
        )

    process = _find_process(processes, data.recommended_process_id)
    if process.status != RecordStatus.ACTIVE:
        raise ValidationError(
            "El proceso recomendado seleccionado está archivado y no puede asignarse "
            "a un nuevo tipo de película.",
            {"recommended_process_id": data.recommended_process_id},
        )

    nominal_iso = _require_int(data.nominal_iso, "El ISO nominal")
    if nominal_iso <= 0:
        raise ValidationError(
            "El ISO nominal debe ser un entero positivo mayor a 0.",
            {"nominal_iso": nominal_iso},
        )

    categories = _validate_available_categories(data.available_categories)

    return FilmStock(
        id=id,
        name=name,
        manufacturer_id=data.manufacturer_id,
        nominal_iso=nominal_iso,
        recommended_process_id=data.recommended_process_id,
        available_categories=categories,
        notes=data.notes.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_film_stock(
    current: FilmStock,
    data: FilmStockInput,
    existing_stocks: Sequence[FilmStock],
    manufacturers: Sequence[FilmManufacturer],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> FilmStock:
    """Actualiza un tipo de película preservando su ID, estado y referencias históricas.

    Permite conservar un fabricante o proceso ya archivado si no se modifica,
    pero exige registros activos cuando la referencia cambia.

    See: REQ-004 (AC-004.1, AC-004.2), REQ-007
    """
    name = _require_non_empty(data.name, "El nombre del tipo de película")
    _ensure_unique_active_name(
        "Tipos de Película",
        name,
        existing_stocks,
        exclude_id=current.id,
    )

    manufacturer = _find_manufacturer(manufacturers, data.manufacturer_id)
    if (
        data.manufacturer_id != current.manufacturer_id
        and manufacturer.status != RecordStatus.ACTIVE
    ):
        raise ValidationError(
            "El nuevo fabricante seleccionado está archivado y no puede asignarse.",
            {"manufacturer_id": data.manufacturer_id},
        )

    process = _find_process(processes, data.recommended_process_id)
    if (
        data.recommended_process_id != current.recommended_process_id
        and process.status != RecordStatus.ACTIVE
    ):
        raise ValidationError(
            "El nuevo proceso recomendado está archivado y no puede asignarse.",
            {"recommended_process_id": data.recommended_process_id},
        )

    nominal_iso = _require_int(data.nominal_iso, "El ISO nominal")
    if nominal_iso <= 0:
        raise ValidationError(
            "El ISO nominal debe ser un entero positivo mayor a 0.",
            {"nominal_iso": nominal_iso},
        )

    categories = _validate_available_categories(data.available_categories)

    return FilmStock(
        id=current.id,
        name=name,
        manufacturer_id=data.manufacturer_id,
        nominal_iso=nominal_iso,
        recommended_process_id=data.recommended_process_id,
        available_categories=categories,
        notes=data.notes.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


# ============================================================================
# Fórmulas de Revelado (REQ-005)
# ============================================================================


def create_dev_formula(
    id: EntityId,
    data: DevFormulaInput,
    step_ids: Sequence[EntityId],
    existing_formulas: Sequence[DevFormula],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevFormula:
    """Crea una nueva fórmula de revelado en estado ``Activo``.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    name = _require_non_empty(data.name, "El nombre de la fórmula")
    _ensure_unique_active_name("Fórmulas de Revelado", name, existing_formulas)

    process = _find_process(processes, data.process_id)
    if process.status != RecordStatus.ACTIVE:
        raise ValidationError(
            "El proceso seleccionado está archivado y no puede asignarse a una nueva fórmula.",
            {"process_id": data.process_id},
        )

    if isinstance(data.target_temp_c, bool) or not math.isfinite(data.target_temp_c):
        raise ValidationError(
            "La temperatura objetivo debe ser un número finito válido.",
            {"target_temp_c": data.target_temp_c},
        )

    steps = _build_formula_steps(data.steps, step_ids)

    return DevFormula(
        id=id,
        name=name,
        process_id=data.process_id,
        preparation_notes=data.preparation_notes.strip(),
        base_dilution=data.base_dilution.strip(),
        target_temp_c=float(data.target_temp_c),
        steps=steps,
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_dev_formula(
    current: DevFormula,
    data: DevFormulaInput,
    step_ids: Sequence[EntityId],
    existing_formulas: Sequence[DevFormula],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevFormula:
    """Actualiza una fórmula de revelado preservando su ID, estado y alta.

    Permite conservar un proceso ya archivado si no se modifica, pero exige un
    proceso activo si se cambia.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    name = _require_non_empty(data.name, "El nombre de la fórmula")
    _ensure_unique_active_name(
        "Fórmulas de Revelado",
        name,
        existing_formulas,
        exclude_id=current.id,
    )

    process = _find_process(processes, data.process_id)
    if data.process_id != current.process_id and process.status != RecordStatus.ACTIVE:
        raise ValidationError(
            "El nuevo proceso seleccionado está archivado y no puede asignarse.",
            {"process_id": data.process_id},
        )

    if isinstance(data.target_temp_c, bool) or not math.isfinite(data.target_temp_c):
        raise ValidationError(
            "La temperatura objetivo debe ser un número finito válido.",
            {"target_temp_c": data.target_temp_c},
        )

    steps = _build_formula_steps(data.steps, step_ids)

    return DevFormula(
        id=current.id,
        name=name,
        process_id=data.process_id,
        preparation_notes=data.preparation_notes.strip(),
        base_dilution=data.base_dilution.strip(),
        target_temp_c=float(data.target_temp_c),
        steps=steps,
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


# ============================================================================
# Archivo / Reactivación y Prohibición de Borrado Físico (REQ-006, REQ-007)
# ============================================================================


def set_master_record_status[
    T: (
        NegativeFormat,
        LensMount,
        AccessoryType,
        FilmManufacturer,
        FilmStock,
        DevProcess,
        DevFormula,
    )
](
    record: T,
    status: RecordStatus,
    now_iso: IsoTimestamp,
) -> T:
    """Archiva o reactiva un registro maestro sin mutar la instancia original.

    See: REQ-006 (AC-006.1, AC-006.2), INV-07
    """
    return replace(record, status=status, updated_at=now_iso)


def forbid_physical_delete(entity_name: str) -> NoReturn:
    """Rechaza de forma absoluta cualquier intento de borrado físico.

    See: REQ-007 (AC-007.1), INV-07
    """
    raise PhysicalDeleteForbiddenError(entity_name)
