"""Contratos inmutables y enumeraciones oficiales del dominio Camera Studio.

Contiene exclusivamente tipos puros de la biblioteca estándar de Python sin
dependencias de infraestructura, frameworks ni reloj/IDs implícitos.

See: REQ-001, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007,
    REQ-008, REQ-009, REQ-010, REQ-011, REQ-012, REQ-013, REQ-014,
    REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020, REQ-021,
    REQ-022, REQ-023, REQ-024, REQ-025, REQ-026, REQ-027, REQ-028,
    REQ-029, REQ-030, REQ-031, REQ-032, REQ-033, REQ-034, REQ-035,
    REQ-036, REQ-037, REQ-038, REQ-039, REQ-040, REQ-041, REQ-042,
    REQ-043, REQ-044, NFR-009
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Final, Literal

EntityId = str
"""Identificador único opaco (UUID v4 o prefijo 'seed-*' en semillas)."""

IsoTimestamp = str
"""Timestamp ISO 8601 UTC con sufijo 'Z' (ej. '2026-12-28T20:10:22.000Z').

See: NFR-009
"""

BACKUP_SCHEMA_VERSION: Final[int] = 1
BACKUP_APP_NAME: Final[Literal["Camera Studio"]] = "Camera Studio"

# ============================================================================
# Enumeraciones Oficiales de Dominio (specs/02-requirements.md §1.4)
# ============================================================================


class RecordStatus(StrEnum):
    """Estado de ciclo de vida para catálogos, equipo y kits.

    See: REQ-008, INV-07
    """

    ACTIVE = "Activo"
    ARCHIVED = "Archivado"


class AnalogFormatCategory(StrEnum):
    """Categorías de formato admitidas exclusivamente para película analógica.

    See: REQ-002, REQ-005, REQ-020
    """

    MM35 = "35mm"
    MEDIUM_120 = "Formato Medio 120"
    LARGE_FORMAT = "Gran Formato"


class FormatCategory(StrEnum):
    """Categorías generales de negativo o sensor digital.

    See: REQ-002
    """

    MM35 = "35mm"
    MEDIUM_120 = "Formato Medio 120"
    LARGE_FORMAT = "Gran Formato"
    DIGITAL = "Digital"


class BodyTechnology(StrEnum):
    """Tecnología operativa del cuerpo de cámara y tipo de sesión derivada.

    See: REQ-009, REQ-025, INV-06
    """

    ANALOG = "Analógica"
    DIGITAL = "Digital"


class CameraType(StrEnum):
    """Tipología física del cuerpo o cámara.

    See: REQ-009
    """

    SLR = "SLR"
    TLR = "TLR"
    RANGEFINDER = "Rangefinder"
    POINT_AND_SHOOT = "Point & Shoot"
    DSLR = "DSLR"
    MIRRORLESS = "Mirrorless"
    LARGE_FORMAT = "Gran Formato"
    OTHER = "Otra"


class FocusType(StrEnum):
    """Sistema de enfoque de un lente.

    See: REQ-010
    """

    MF = "MF"
    AF = "AF"


class FilmModality(StrEnum):
    """Modalidad física del material fotosensible.

    See: REQ-020, INV-03
    """

    ROLL = "Rollo"
    SHEET_HOLDER = "Placa/Chasis"


class FilmRollStatus(StrEnum):
    """Estados del grafo acíclico de ciclo de vida de rollo o placa/chasis.

    See: REQ-021, REQ-022, REQ-023, INV-02
    """

    IN_STOCK = "En Stock"
    LOADED = "Cargado"
    EXPOSED = "Expuesto (Por revelar)"
    DEVELOPED = "Revelado"
    ARCHIVED = "Archivado"


class SessionStatus(StrEnum):
    """Estados operativos de una sesión fotográfica.

    See: REQ-025, REQ-031, REQ-032, INV-02
    """

    IN_PROGRESS = "En curso"
    FINISHED = "Finalizada"
    ARCHIVED = "Archivada"


class ExposureStatus(StrEnum):
    """Estado de un fotograma registrado sin renumeración.

    See: REQ-028, REQ-030, INV-07
    """

    ACTIVE = "Activa"
    ANNULLED = "Anulada"


class DevSessionStatus(StrEnum):
    """Estados de una sesión de revelado casero.

    See: REQ-036, REQ-037, REQ-039, REQ-041
    """

    IN_PROGRESS = "En curso"
    PAUSED = "Pausada"
    COMPLETED = "Completada"


class DevStepStatus(StrEnum):
    """Estado individual de un paso dentro de una sesión de revelado.

    See: REQ-037, REQ-040
    """

    PENDING = "Pendiente"
    IN_PROGRESS = "En curso"
    COMPLETED = "Completado"
    SKIPPED = "Saltado"


class DevRecordMode(StrEnum):
    """Modalidad de registro de una sesión de revelado casero.

    See: REQ-037, REQ-040
    """

    TIMER = "Temporizador"
    MANUAL = "Manual"


class AgitationPhase(StrEnum):
    """Fase actual calculada para la pauta de agitación estructurada.

    See: REQ-038, INV-08
    """

    INITIAL = "initial"
    RECURRING = "recurring"
    REST = "rest"
    NONE = "none"


DatasetEntityKey = Literal[
    "negative_formats",
    "lens_mounts",
    "accessory_types",
    "film_manufacturers",
    "film_stocks",
    "dev_processes",
    "dev_formulas",
    "camera_bodies",
    "lenses",
    "accessories",
    "kits",
    "code_sequences",
    "film_rolls",
    "photo_sessions",
    "exposures",
    "dev_sessions",
]

# ============================================================================
# Módulo 1: Catálogos Maestros
# ============================================================================


@dataclass(frozen=True, slots=True)
class NegativeFormat:
    """Formato de negativo o sensor digital en el catálogo maestro.

    See: REQ-001, REQ-002, REQ-008, INV-01
    """

    id: EntityId
    name: str
    category: FormatCategory
    code_prefix: str | None  # Obligatorio en categorías analógicas; None en Digital
    dimensions: str
    standard_capacity: int | None  # 1 en Gran Formato; > 0 o None en 35mm/120; None en Digital
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class LensMount:
    """Montura óptica de cámara o lente en el catálogo maestro.

    See: REQ-001, REQ-003, REQ-008
    """

    id: EntityId
    name: str
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AccessoryType:
    """Tipo de accesorio fotográfico en el catálogo maestro.

    See: REQ-001, REQ-003, REQ-008
    """

    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class FilmManufacturer:
    """Fabricante de película analógica en el catálogo maestro.

    See: REQ-001, REQ-004, REQ-008
    """

    id: EntityId
    name: str
    country_or_notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class FilmStock:
    """Tipo de película analógica con ISO nominal y proceso recomendado.

    See: REQ-001, REQ-005, REQ-008
    """

    id: EntityId
    name: str
    manufacturer_id: EntityId
    nominal_iso: int  # Entero positivo > 0
    recommended_process_id: EntityId
    available_categories: tuple[AnalogFormatCategory, ...]  # No vacía, sin duplicados
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class DevProcess:
    """Proceso químico de revelado en el catálogo maestro.

    See: REQ-001, REQ-006, REQ-008
    """

    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AgitationConfig:
    """Configuración estructurada de agitación periódica para un paso químico.

    See: REQ-007, REQ-038, INV-08
    """

    initial_seconds: int  # >= 0
    interval_seconds: int  # 0 si no hay agitación periódica
    duration_seconds: int  # 0 si interval_seconds == 0; <= interval_seconds


@dataclass(frozen=True, slots=True)
class FormulaStep:
    """Paso sugerido perteneciente a una fórmula de revelado.

    See: REQ-007, REQ-037
    """

    id: EntityId
    order: int  # 1-based estrictamente creciente
    name: str
    duration_seconds: int  # Entero positivo > 0
    agitation_notes: str
    agitation_config: AgitationConfig | None


@dataclass(frozen=True, slots=True)
class DevFormula:
    """Fórmula de revelado asociada a un proceso químico con sus pasos base.

    See: REQ-001, REQ-007, REQ-008
    """

    id: EntityId
    name: str
    process_id: EntityId
    preparation_notes: str
    base_dilution: str
    target_temp_c: float
    steps: tuple[FormulaStep, ...]  # Al menos 1 paso obligatorio
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 2: Inventario de Equipo Propio
# ============================================================================


@dataclass(frozen=True, slots=True)
class FixedLensSpec:
    """Especificación óptica del lente integrado en cuerpos de lente fijo.

    See: REQ-009, INV-04
    """

    focal_length_mm: float
    max_aperture: float


@dataclass(frozen=True, slots=True)
class CameraBody:
    """Cuerpo de cámara analógica o digital del inventario propio.

    See: REQ-009, REQ-012, REQ-013, INV-04
    """

    id: EntityId
    brand: str
    model: str
    nickname: str
    serial_number: str
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: tuple[EntityId, ...]  # >= 1 formato coherente con technology
    interchangeable_lens: bool
    mount_id: EntityId | None  # Obligatoria si interchangeable_lens; None si False
    fixed_lens: FixedLensSpec | None  # Obligatorio si not interchangeable_lens; None si True
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Lens:
    """Lente intercambiable del inventario propio.

    See: REQ-010, REQ-012, REQ-013, INV-04
    """

    id: EntityId
    brand: str
    model: str
    focal_length_min_mm: float
    focal_length_max_mm: float
    max_aperture: float
    min_aperture: float | None
    mount_id: EntityId
    focus_type: FocusType
    filter_diameter_mm: float | None
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Accessory:
    """Accesorio fotográfico con compatibilidad explícita M:N hacia cuerpos.

    See: REQ-011, REQ-012, REQ-013, INV-04
    """

    id: EntityId
    name: str
    accessory_type_id: EntityId
    compatible_body_ids: tuple[EntityId, ...]  # Relación M:N explícita; vacía = sin compatibilidad
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 3: Kits
# ============================================================================


@dataclass(frozen=True, slots=True)
class Kit:
    """Combinación reutilizable y validada de cuerpo, lentes y accesorios.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, INV-04
    """

    id: EntityId
    name: str
    body_id: EntityId
    default_lens_id: EntityId | None  # Obligatorio si cuerpo intercambiable; None si lente fijo
    additional_lens_ids: tuple[EntityId, ...]  # Vacío si lente fijo; sin duplicados ni default
    accessory_ids: tuple[EntityId, ...]  # Todos deben listar body_id en compatible_body_ids
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 4: Rollos / Placas y Secuencias de Código (INV-01, INV-02, INV-03)
# ============================================================================


@dataclass(frozen=True, slots=True)
class CodeSequence:
    """Contador monótono por par (prefijo, año) para emisión de códigos.

    See: REQ-020, INV-01
    """

    key: str  # "{prefix}:{year}" (ej. "35:2026", "4X5:2026")
    prefix: str
    year: int
    last_number: int


@dataclass(frozen=True, slots=True)
class FilmRoll:
    """Unidad individual de película analógica (rollo o placa/chasis).

    See: REQ-020, REQ-021, REQ-022, REQ-023, REQ-024, INV-01, INV-02, INV-03
    """

    id: EntityId
    code: str  # Inmutable "{PREFIJO}-{AÑO}-{NNN}"
    film_stock_id: EntityId
    format_id: EntityId
    format_category: AnalogFormatCategory
    modality: FilmModality
    expected_exposures: int  # Estrictamente 1 si Placa/Chasis; positivo si Rollo
    planned_effective_iso: int
    holder_label: str
    status: FilmRollStatus
    session_id: EntityId | None  # 1:1 con PhotoSession analógica
    dev_session_id: EntityId | None  # Vínculo a DevSession activa o completada
    archive_reason: str
    notes: str
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 5: Sesiones Fotográficas y Exposiciones
# ============================================================================


@dataclass(frozen=True, slots=True)
class PhotoSession:
    """Sesión fotográfica analógica o digital (entidad operativa central).

    See: REQ-025, REQ-026, REQ-027, REQ-031, REQ-032, REQ-033, INV-02, INV-06
    """

    id: EntityId
    title: str
    type: BodyTechnology
    kit_id: EntityId
    body_id: EntityId
    film_roll_id: EntityId | None  # Obligatorio 1:1 en Analógica; None en Digital (INV-06)
    frame_format_id: EntityId | None  # Obligatorio en Analógica; opcional en Digital
    location: str
    notes: str
    status: SessionStatus
    started_at: IsoTimestamp
    finished_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Exposure:
    """Exposición o fotograma individual registrado dentro de una sesión.

    See: REQ-028, REQ-029, REQ-030, INV-03, INV-05, INV-07
    """

    id: EntityId
    session_id: EntityId
    frame_number: int  # 1-based estrictamente creciente; jamás se renumera
    taken_at: IsoTimestamp
    lens_id: EntityId | None  # Lente del Kit si intercambiable; None si lente fijo
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str
    status: ExposureStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 6: Revelado Casero y Temporizador Determinista (INV-08)
# ============================================================================


@dataclass(frozen=True, slots=True)
class DevSessionStep:
    """Paso efectivo instanciado dentro de una sesión de revelado casero.

    See: REQ-036, REQ-037, REQ-040
    """

    id: EntityId
    order: int
    name: str
    planned_duration_seconds: int
    actual_duration_ms: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    status: DevStepStatus


@dataclass(frozen=True, slots=True)
class DevTimerState:
    """Estado persistido del temporizador determinista basado en timestamps.

    See: REQ-037, REQ-039, INV-08, NFR-003
    """

    active_step_index: int
    segment_started_at_ms: int | None  # Epoch ms donde inició el segmento; None si pausado
    accumulated_before_segment_ms: int
    last_updated_at_ms: int


@dataclass(frozen=True, slots=True)
class DevSession:
    """Sesión de revelado casero para uno o varios rollos/placas expuestos.

    See: REQ-034, REQ-035, REQ-036, REQ-037, REQ-039, REQ-040, REQ-041, INV-02
    """

    id: EntityId
    mode: DevRecordMode
    status: DevSessionStatus
    film_roll_ids: tuple[EntityId, ...]  # >= 1 rollos/placas en la tanda
    process_id: EntityId
    formula_id: EntityId
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    chemistry_prep_notes: str
    cross_process_confirmed: bool
    steps: tuple[DevSessionStep, ...]
    timer_state: DevTimerState | None  # No nulo mientras Temporizador y != Completada
    result_notes: str
    started_at: IsoTimestamp
    completed_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AgitationStatus:
    """Resultado instantáneo del cálculo de fase de agitación.

    See: REQ-038, INV-08
    """

    is_agitating: bool
    phase: AgitationPhase
    seconds_until_next_transition: int | None


@dataclass(frozen=True, slots=True)
class TimerSnapshot:
    """Fotografía instantánea calculada del temporizador de revelado.

    See: REQ-037, REQ-038, REQ-039, INV-08, NFR-003
    """

    active_step_index: int
    step_name: str
    planned_duration_ms: int
    elapsed_ms: int
    remaining_ms: int
    is_step_overtime: bool
    is_running: bool
    agitation: AgitationStatus


# ============================================================================
# Módulo 7: Dataset Completo y Respaldo JSON (INV-09)
# ============================================================================


@dataclass(frozen=True, slots=True)
class CameraStudioDataset:
    """Instantánea completa e inmutable de las 16 colecciones del sistema.

    See: REQ-042, REQ-043, REQ-044, INV-09, NFR-009
    """

    negative_formats: tuple[NegativeFormat, ...]
    lens_mounts: tuple[LensMount, ...]
    accessory_types: tuple[AccessoryType, ...]
    film_manufacturers: tuple[FilmManufacturer, ...]
    film_stocks: tuple[FilmStock, ...]
    dev_processes: tuple[DevProcess, ...]
    dev_formulas: tuple[DevFormula, ...]
    camera_bodies: tuple[CameraBody, ...]
    lenses: tuple[Lens, ...]
    accessories: tuple[Accessory, ...]
    kits: tuple[Kit, ...]
    code_sequences: tuple[CodeSequence, ...]
    film_rolls: tuple[FilmRoll, ...]
    photo_sessions: tuple[PhotoSession, ...]
    exposures: tuple[Exposure, ...]
    dev_sessions: tuple[DevSession, ...]


@dataclass(frozen=True, slots=True)
class BackupFile:
    """Estructura raíz portable de exportación/importación JSON.

    See: REQ-042, REQ-043, REQ-044, INV-09, NFR-009
    """

    schema_version: int
    app_name: Literal["Camera Studio"]
    exported_at: IsoTimestamp
    data: CameraStudioDataset


@dataclass(frozen=True, slots=True)
class BackupValidationSummary:
    """Resumen cuantitativo mostrado antes de confirmar una restauración JSON.

    See: REQ-043, INV-09
    """

    schema_version: int
    exported_at: IsoTimestamp
    counts: dict[DatasetEntityKey, int]
    total_records: int


@dataclass(frozen=True, slots=True)
class BackupValidationResult:
    """Resultado de la validación previa a la importación de un respaldo JSON.

    See: REQ-043, REQ-044, INV-09
    """

    valid: bool
    errors: tuple[str, ...]
    summary: BackupValidationSummary | None
    backup: BackupFile | None
