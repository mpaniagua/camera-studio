"""Schemas Pydantic v2 congelados para entrada y salida de la API REST (/api/v1/*).

Mapean 1:1 los dataclasses inmutables definidos en ``camera_studio.domain.types``
con prohibición estricta de campos adicionales (``extra="forbid"``).

See: REQ-001, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007,
    REQ-008, REQ-009, REQ-010, REQ-011, REQ-012, REQ-013, REQ-014,
    REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020, REQ-021,
    REQ-022, REQ-023, REQ-024, REQ-025, REQ-026, REQ-027, REQ-028,
    REQ-029, REQ-030, REQ-031, REQ-032, REQ-033, REQ-034, REQ-035,
    REQ-036, REQ-037, REQ-038, REQ-039, REQ-040, REQ-041, REQ-042,
    REQ-043, REQ-044, NFR-009
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from camera_studio.domain.types import (
    AgitationPhase,
    AnalogFormatCategory,
    BodyTechnology,
    CameraType,
    DatasetEntityKey,
    DevRecordMode,
    DevSessionStatus,
    DevStepStatus,
    EntityId,
    ExposureStatus,
    FilmModality,
    FilmRollStatus,
    FocusType,
    FormatCategory,
    IsoTimestamp,
    RecordStatus,
    SessionStatus,
)

# ============================================================================
# Bases y Esquemas Transversales
# ============================================================================


class ApiRequestModel(BaseModel):
    """Base congelada para cuerpos de petición HTTP entrantes.

    See: REQ-001, NFR-009
    """

    model_config = ConfigDict(extra="forbid")


class ApiResponseModel(BaseModel):
    """Base congelada para respuestas HTTP mapeadas desde dataclasses de dominio.

    See: REQ-001, NFR-009
    """

    model_config = ConfigDict(extra="forbid", from_attributes=True)


class ErrorResponse(ApiResponseModel):
    """Respuesta uniforme para errores de dominio traducidos a HTTP.

    See: REQ-007, REQ-036, REQ-044, NFR-008
    """

    code: str
    message: str
    details: dict[str, object]


class HealthResponse(ApiResponseModel):
    """Respuesta de estado del servidor local-first.

    See: NFR-001
    """

    status: Literal["ok"]
    version: str


class RecordStatusPatchRequest(ApiRequestModel):
    """Petición para archivar o reactivar una entidad maestra o equipo.

    See: REQ-008, REQ-013, REQ-018, INV-07
    """

    status: RecordStatus


# ============================================================================
# Módulo 1: Catálogos Maestros
# ============================================================================


class NegativeFormatRequest(ApiRequestModel):
    """Petición de creación o edición de formato de negativo o sensor.

    See: REQ-001, REQ-002, INV-01
    """

    name: str
    category: FormatCategory
    code_prefix: str | None = None
    dimensions: str = ""
    standard_capacity: int | None = None


class NegativeFormatResponse(ApiResponseModel):
    """Respuesta HTTP para un formato de negativo o sensor digital.

    See: REQ-001, REQ-002, REQ-008, INV-01
    """

    id: EntityId
    name: str
    category: FormatCategory
    code_prefix: str | None
    dimensions: str
    standard_capacity: int | None
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class SimpleCatalogRequest(ApiRequestModel):
    """Petición compartida para monturas, tipos de accesorios, fabricantes y procesos.

    See: REQ-003, REQ-004, REQ-006
    """

    name: str
    notes_or_description: str = ""


class LensMountResponse(ApiResponseModel):
    """Respuesta HTTP para una montura óptica del catálogo maestro.

    See: REQ-001, REQ-003, REQ-008
    """

    id: EntityId
    name: str
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class AccessoryTypeResponse(ApiResponseModel):
    """Respuesta HTTP para un tipo de accesorio del catálogo maestro.

    See: REQ-001, REQ-003, REQ-008
    """

    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class FilmManufacturerResponse(ApiResponseModel):
    """Respuesta HTTP para un fabricante de película analógica.

    See: REQ-001, REQ-004, REQ-008
    """

    id: EntityId
    name: str
    country_or_notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class DevProcessResponse(ApiResponseModel):
    """Respuesta HTTP para un proceso químico de revelado.

    See: REQ-001, REQ-006, REQ-008
    """

    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class FilmStockRequest(ApiRequestModel):
    """Petición de creación o edición de un tipo de película analógica.

    See: REQ-001, REQ-005
    """

    name: str
    manufacturer_id: EntityId
    nominal_iso: int
    recommended_process_id: EntityId
    available_categories: list[AnalogFormatCategory]
    notes: str = ""


class FilmStockResponse(ApiResponseModel):
    """Respuesta HTTP para un tipo de película analógica.

    See: REQ-001, REQ-005, REQ-008
    """

    id: EntityId
    name: str
    manufacturer_id: EntityId
    nominal_iso: int
    recommended_process_id: EntityId
    available_categories: list[AnalogFormatCategory]
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class AgitationConfigSchema(BaseModel):
    """Configuración estructurada de agitación periódica para entrada y salida.

    See: REQ-007, REQ-038, INV-08
    """

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    initial_seconds: int
    interval_seconds: int
    duration_seconds: int


class FormulaStepRequest(ApiRequestModel):
    """Paso sugerido enviado al crear o editar una fórmula de revelado.

    See: REQ-007, REQ-037
    """

    name: str
    duration_seconds: int
    agitation_notes: str = ""
    agitation_config: AgitationConfigSchema | None = None
    id: EntityId | None = None


class FormulaStepResponse(ApiResponseModel):
    """Respuesta HTTP para un paso sugerido de fórmula de revelado.

    See: REQ-007, REQ-037
    """

    id: EntityId
    order: int
    name: str
    duration_seconds: int
    agitation_notes: str
    agitation_config: AgitationConfigSchema | None


class DevFormulaRequest(ApiRequestModel):
    """Petición de creación o edición de una fórmula de revelado.

    See: REQ-001, REQ-007
    """

    name: str
    process_id: EntityId
    preparation_notes: str = ""
    base_dilution: str = ""
    target_temp_c: float
    steps: list[FormulaStepRequest]


class DevFormulaResponse(ApiResponseModel):
    """Respuesta HTTP para una fórmula de revelado con sus pasos sugeridos.

    See: REQ-001, REQ-007, REQ-008
    """

    id: EntityId
    name: str
    process_id: EntityId
    preparation_notes: str
    base_dilution: str
    target_temp_c: float
    steps: list[FormulaStepResponse]
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 2: Inventario de Equipo Propio
# ============================================================================


class FixedLensSpecSchema(BaseModel):
    """Especificación óptica del lente integrado para cuerpos de lente fijo.

    See: REQ-009, INV-04
    """

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    focal_length_mm: float
    max_aperture: float


class CameraBodyRequest(ApiRequestModel):
    """Petición de creación o edición de un cuerpo de cámara.

    See: REQ-009, REQ-012, REQ-013, INV-04
    """

    brand: str
    model: str
    nickname: str = ""
    serial_number: str = ""
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: list[EntityId]
    interchangeable_lens: bool
    mount_id: EntityId | None = None
    fixed_lens: FixedLensSpecSchema | None = None
    notes: str = ""


class CameraBodyResponse(ApiResponseModel):
    """Respuesta HTTP para un cuerpo de cámara del inventario propio.

    See: REQ-009, REQ-012, REQ-013, INV-04
    """

    id: EntityId
    brand: str
    model: str
    nickname: str
    serial_number: str
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: list[EntityId]
    interchangeable_lens: bool
    mount_id: EntityId | None
    fixed_lens: FixedLensSpecSchema | None
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class LensRequest(ApiRequestModel):
    """Petición de creación o edición de un lente intercambiable.

    See: REQ-010, REQ-012, REQ-013, INV-04
    """

    brand: str
    model: str
    focal_length_min_mm: float
    focal_length_max_mm: float
    max_aperture: float
    min_aperture: float | None = None
    mount_id: EntityId
    focus_type: FocusType
    filter_diameter_mm: float | None = None
    notes: str = ""


class LensResponse(ApiResponseModel):
    """Respuesta HTTP para un lente intercambiable del inventario propio.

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


class AccessoryRequest(ApiRequestModel):
    """Petición de creación o edición de un accesorio con compatibilidad M:N.

    See: REQ-011, REQ-012, REQ-013, INV-04
    """

    name: str
    accessory_type_id: EntityId
    compatible_body_ids: list[EntityId] = Field(default_factory=list)
    notes: str = ""


class AccessoryResponse(ApiResponseModel):
    """Respuesta HTTP para un accesorio fotográfico.

    See: REQ-011, REQ-012, REQ-013, INV-04
    """

    id: EntityId
    name: str
    accessory_type_id: EntityId
    compatible_body_ids: list[EntityId]
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 3: Kits
# ============================================================================


class KitRequest(ApiRequestModel):
    """Petición de creación o edición de un Kit validado.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
    """

    name: str
    body_id: EntityId
    default_lens_id: EntityId | None = None
    additional_lens_ids: list[EntityId] = Field(default_factory=list)
    accessory_ids: list[EntityId] = Field(default_factory=list)
    notes: str = ""


class KitResponse(ApiResponseModel):
    """Respuesta HTTP para un Kit reutilizable.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, INV-04
    """

    id: EntityId
    name: str
    body_id: EntityId
    default_lens_id: EntityId | None
    additional_lens_ids: list[EntityId]
    accessory_ids: list[EntityId]
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 4: Rollos / Placas y Secuencias de Código
# ============================================================================


class CodeSequenceResponse(ApiResponseModel):
    """Respuesta HTTP para un contador monótono por prefijo y año.

    See: REQ-020, INV-01
    """

    key: str
    prefix: str
    year: int
    last_number: int


class FilmRollCreateRequest(ApiRequestModel):
    """Petición para dar de alta un nuevo rollo o placa/chasis.

    See: REQ-020, REQ-021, INV-01, INV-03
    """

    film_stock_id: EntityId
    format_id: EntityId
    expected_exposures: int
    planned_effective_iso: int
    holder_label: str = ""
    notes: str = ""


class FilmRollArchiveRequest(ApiRequestModel):
    """Petición para archivar irreversiblemente un rollo o placa.

    See: REQ-023, INV-02, INV-07
    """

    reason: str = ""


class FilmRollResponse(ApiResponseModel):
    """Respuesta HTTP para un rollo o placa/chasis de película analógica.

    See: REQ-020, REQ-021, REQ-022, REQ-023, REQ-024, INV-01, INV-02, INV-03
    """

    id: EntityId
    code: str
    film_stock_id: EntityId
    format_id: EntityId
    format_category: AnalogFormatCategory
    modality: FilmModality
    expected_exposures: int
    planned_effective_iso: int
    holder_label: str
    status: FilmRollStatus
    session_id: EntityId | None
    dev_session_id: EntityId | None
    archive_reason: str
    notes: str
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 5: Sesiones Fotográficas y Exposiciones
# ============================================================================


class PhotoSessionStartRequest(ApiRequestModel):
    """Petición para iniciar una nueva sesión fotográfica analógica o digital.

    See: REQ-025, REQ-026, REQ-027, INV-02, INV-06
    """

    title: str
    kit_id: EntityId
    film_roll_id: EntityId | None = None
    frame_format_id: EntityId | None = None
    location: str = ""
    notes: str = ""
    override_expected_exposures: int | None = None


class PhotoSessionArchivePatchRequest(ApiRequestModel):
    """Petición para archivar o desarchivar una sesión fotográfica.

    See: REQ-032, INV-07
    """

    archived: bool


class PhotoSessionResponse(ApiResponseModel):
    """Respuesta HTTP para una sesión fotográfica.

    See: REQ-025, REQ-026, REQ-027, REQ-031, REQ-032, REQ-033, INV-02, INV-06
    """

    id: EntityId
    title: str
    type: BodyTechnology
    kit_id: EntityId
    body_id: EntityId
    film_roll_id: EntityId | None
    frame_format_id: EntityId | None
    location: str
    notes: str
    status: SessionStatus
    started_at: IsoTimestamp
    finished_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class ExposureCreateRequest(ApiRequestModel):
    """Petición para registrar una nueva exposición dentro de una sesión.

    See: REQ-028, REQ-029, INV-03, INV-05
    """

    lens_id: EntityId | None = None
    effective_iso: int
    shutter_speed: str = ""
    aperture: str = ""
    exposure_compensation: str = ""
    filter: str = ""
    notes: str = ""
    taken_at: IsoTimestamp | None = None


class ExposureUpdateRequest(ApiRequestModel):
    """Petición para editar una exposición existente.

    See: REQ-029, INV-05
    """

    lens_id: EntityId | None = None
    effective_iso: int
    shutter_speed: str = ""
    aperture: str = ""
    exposure_compensation: str = ""
    filter: str = ""
    notes: str = ""


class ExposureResponse(ApiResponseModel):
    """Respuesta HTTP para una exposición o fotograma individual.

    See: REQ-028, REQ-029, REQ-030, INV-03, INV-05, INV-07
    """

    id: EntityId
    session_id: EntityId
    frame_number: int
    taken_at: IsoTimestamp
    lens_id: EntityId | None
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str
    status: ExposureStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class ExposureCreateResponse(ApiResponseModel):
    """Respuesta al registrar una exposición con indicador de exceso en rollo.

    See: REQ-028, INV-03
    """

    exposure: ExposureResponse
    exceeded_expected_warning: bool


class PhotoSessionDetailResponse(ApiResponseModel):
    """Detalle completo de una sesión con sus exposiciones y conteos.

    See: REQ-031, REQ-033
    """

    session: PhotoSessionResponse
    exposures: list[ExposureResponse]
    active_exposure_count: int
    annulled_exposure_count: int


# ============================================================================
# Módulo 6: Revelado Casero y Temporizador Determinista
# ============================================================================


class DevSessionStepInputSchema(ApiRequestModel):
    """Paso configurado al iniciar o registrar una sesión de revelado.

    See: REQ-036, REQ-037, REQ-040
    """

    name: str
    planned_duration_seconds: int
    agitation_notes: str = ""
    agitation_config: AgitationConfigSchema | None = None
    actual_duration_seconds: int | None = None
    id: EntityId | None = None


class DevSessionStepResponse(ApiResponseModel):
    """Respuesta HTTP para un paso instanciado dentro de una sesión de revelado.

    See: REQ-036, REQ-037, REQ-040
    """

    id: EntityId
    order: int
    name: str
    planned_duration_seconds: int
    actual_duration_ms: int
    agitation_notes: str
    agitation_config: AgitationConfigSchema | None
    status: DevStepStatus


class DevTimerStateResponse(ApiResponseModel):
    """Estado persistido del temporizador determinista de revelado.

    See: REQ-037, REQ-039, INV-08, NFR-003
    """

    active_step_index: int
    segment_started_at_ms: int | None
    accumulated_before_segment_ms: int
    last_updated_at_ms: int


class AgitationStatusResponse(ApiResponseModel):
    """Estado calculado de la fase de agitación estructurada.

    See: REQ-038, INV-08
    """

    is_agitating: bool
    phase: AgitationPhase
    seconds_until_next_transition: int | None


class TimerSnapshotResponse(ApiResponseModel):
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
    agitation: AgitationStatusResponse


class DevSessionCreateRequest(ApiRequestModel):
    """Petición para crear una sesión de revelado casero (temporizador o manual).

    See: REQ-034, REQ-035, REQ-036, REQ-037, REQ-040
    """

    mode: DevRecordMode
    film_roll_ids: list[EntityId]
    process_id: EntityId
    formula_id: EntityId
    dilution: str = ""
    actual_temp_c: float
    push_pull_stops: float = 0.0
    chemistry_prep_notes: str = ""
    cross_process_confirmed: bool = False
    steps: list[DevSessionStepInputSchema]
    result_notes: str = ""


class DevSessionCompleteRequest(ApiRequestModel):
    """Petición para completar una sesión de revelado con notas opcionales.

    See: REQ-041, INV-02
    """

    result_notes: str = ""


class DevSessionResponse(ApiResponseModel):
    """Respuesta HTTP para una sesión de revelado casero.

    See: REQ-034, REQ-035, REQ-036, REQ-037, REQ-039, REQ-040, REQ-041, INV-02
    """

    id: EntityId
    mode: DevRecordMode
    status: DevSessionStatus
    film_roll_ids: list[EntityId]
    process_id: EntityId
    formula_id: EntityId
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    chemistry_prep_notes: str
    cross_process_confirmed: bool
    steps: list[DevSessionStepResponse]
    timer_state: DevTimerStateResponse | None
    result_notes: str
    started_at: IsoTimestamp
    completed_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


class DevSessionDetailResponse(ApiResponseModel):
    """Detalle de una sesión de revelado junto con la instantánea del temporizador.

    See: REQ-037, REQ-038, REQ-039, INV-08
    """

    session: DevSessionResponse
    timer_snapshot: TimerSnapshotResponse | None


# ============================================================================
# Módulo 7: Respaldo y Restauración JSON
# ============================================================================


class BackupValidationSummaryResponse(ApiResponseModel):
    """Resumen cuantitativo de un respaldo JSON validado.

    See: REQ-043, INV-09
    """

    schema_version: int
    exported_at: IsoTimestamp
    counts: dict[DatasetEntityKey, int]
    total_records: int


class BackupValidateRequest(ApiRequestModel):
    """Petición para validar un respaldo JSON sin alterar la base local.

    See: REQ-043, REQ-044, INV-09
    """

    raw_json: str


class BackupValidateResponse(ApiResponseModel):
    """Resultado de la validación previa de un respaldo JSON.

    See: REQ-043, REQ-044, INV-09
    """

    valid: bool
    errors: list[str]
    summary: BackupValidationSummaryResponse | None


class BackupRestoreRequest(ApiRequestModel):
    """Petición para restaurar un respaldo JSON previa confirmación explícita.

    See: REQ-043, REQ-044, INV-09
    """

    raw_json: str
    confirm: bool


class BackupRestoreResponse(ApiResponseModel):
    """Respuesta tras completar la restauración atómica de un respaldo JSON.

    See: REQ-043, INV-09
    """

    restored: bool
    summary: BackupValidationSummaryResponse
