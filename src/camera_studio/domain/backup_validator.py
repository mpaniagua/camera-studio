"""Serialización y validación integral de respaldos JSON canónicos (INV-09).

Implementa la exportación e importación en el formato JSON v1 ``camelCase``
de Camera Studio utilizando exclusivamente la biblioteca estándar de Python.
Jamás invoca relojes o generadores de IDs implícitos y jamás lanza excepciones
no controladas al validar un respaldo externo.

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-044.1), INV-09, NFR-007, NFR-009
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable
from datetime import datetime
from enum import StrEnum
from typing import Any, Final

from camera_studio.domain.errors import DomainError
from camera_studio.domain.kit_rules import (
    KitInput,
    get_kit_lens_ids,
    validate_kit_composition,
)
from camera_studio.domain.types import (
    BACKUP_APP_NAME,
    BACKUP_SCHEMA_VERSION,
    Accessory,
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    BackupFile,
    BackupValidationResult,
    BackupValidationSummary,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
    DatasetEntityKey,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
    Exposure,
    ExposureStatus,
    FilmManufacturer,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    FormulaStep,
    IsoTimestamp,
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

_ROLL_CODE_PATTERN: Final[re.Pattern[str]] = re.compile(r"\A([A-Z0-9]+)-(\d{4})-(\d{3,})\Z")

_COLLECTION_KEY_MAP: Final[tuple[tuple[str, DatasetEntityKey], ...]] = (
    ("negativeFormats", "negative_formats"),
    ("lensMounts", "lens_mounts"),
    ("accessoryTypes", "accessory_types"),
    ("filmManufacturers", "film_manufacturers"),
    ("filmStocks", "film_stocks"),
    ("devProcesses", "dev_processes"),
    ("devFormulas", "dev_formulas"),
    ("cameraBodies", "camera_bodies"),
    ("lenses", "lenses"),
    ("accessories", "accessories"),
    ("kits", "kits"),
    ("codeSequences", "code_sequences"),
    ("filmRolls", "film_rolls"),
    ("photoSessions", "photo_sessions"),
    ("exposures", "exposures"),
    ("devSessions", "dev_sessions"),
)


# ============================================================================
# API Pública de Exportación (REQ-042, INV-09, NFR-009)
# ============================================================================


def create_backup_file(
    dataset: CameraStudioDataset,
    exported_at: IsoTimestamp,
) -> BackupFile:
    """Construye la estructura raíz de respaldo JSON v1 para un dataset completo.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-044.1), INV-09, NFR-007, NFR-009
    """
    return BackupFile(
        schema_version=BACKUP_SCHEMA_VERSION,
        app_name=BACKUP_APP_NAME,
        exported_at=exported_at,
        data=dataset,
    )


def serialize_backup_file(backup: BackupFile) -> str:
    """Serializa un ``BackupFile`` al formato JSON v1 canónico en ``camelCase``.

    Preserva todos los registros (incluyendo archivados y anulados), secuencias
    de código, especificaciones de lente fijo, configuración de agitación y
    estado del temporizador en UTF-8 legible (``ensure_ascii=False``).

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-044.1), INV-09, NFR-007, NFR-009
    """
    data = backup.data
    payload: dict[str, Any] = {
        "schemaVersion": backup.schema_version,
        "appName": backup.app_name,
        "exportedAt": backup.exported_at,
        "data": {
            "negativeFormats": [_serialize_negative_format(item) for item in data.negative_formats],
            "lensMounts": [_serialize_lens_mount(item) for item in data.lens_mounts],
            "accessoryTypes": [_serialize_accessory_type(item) for item in data.accessory_types],
            "filmManufacturers": [
                _serialize_film_manufacturer(item) for item in data.film_manufacturers
            ],
            "filmStocks": [_serialize_film_stock(item) for item in data.film_stocks],
            "devProcesses": [_serialize_dev_process(item) for item in data.dev_processes],
            "devFormulas": [_serialize_dev_formula(item) for item in data.dev_formulas],
            "cameraBodies": [_serialize_camera_body(item) for item in data.camera_bodies],
            "lenses": [_serialize_lens(item) for item in data.lenses],
            "accessories": [_serialize_accessory(item) for item in data.accessories],
            "kits": [_serialize_kit(item) for item in data.kits],
            "codeSequences": [_serialize_code_sequence(item) for item in data.code_sequences],
            "filmRolls": [_serialize_film_roll(item) for item in data.film_rolls],
            "photoSessions": [_serialize_photo_session(item) for item in data.photo_sessions],
            "exposures": [_serialize_exposure(item) for item in data.exposures],
            "devSessions": [_serialize_dev_session(item) for item in data.dev_sessions],
        },
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


# ============================================================================
# Serializadores Internos camelCase
# ============================================================================


def _serialize_agitation_config(config: AgitationConfig | None) -> dict[str, Any] | None:
    if config is None:
        return None
    return {
        "initialSeconds": config.initial_seconds,
        "intervalSeconds": config.interval_seconds,
        "durationSeconds": config.duration_seconds,
    }


def _serialize_negative_format(item: NegativeFormat) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "category": item.category.value,
        "codePrefix": item.code_prefix,
        "dimensions": item.dimensions,
        "standardCapacity": item.standard_capacity,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_lens_mount(item: LensMount) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_accessory_type(item: AccessoryType) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "description": item.description,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_film_manufacturer(item: FilmManufacturer) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "countryOrNotes": item.country_or_notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_film_stock(item: FilmStock) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "manufacturerId": item.manufacturer_id,
        "nominalIso": item.nominal_iso,
        "recommendedProcessId": item.recommended_process_id,
        "availableCategories": [cat.value for cat in item.available_categories],
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_dev_process(item: DevProcess) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "description": item.description,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_formula_step(item: FormulaStep) -> dict[str, Any]:
    return {
        "id": item.id,
        "order": item.order,
        "name": item.name,
        "durationSeconds": item.duration_seconds,
        "agitationNotes": item.agitation_notes,
        "agitationConfig": _serialize_agitation_config(item.agitation_config),
    }


def _serialize_dev_formula(item: DevFormula) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "processId": item.process_id,
        "preparationNotes": item.preparation_notes,
        "baseDilution": item.base_dilution,
        "targetTempC": item.target_temp_c,
        "steps": [_serialize_formula_step(step) for step in item.steps],
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_fixed_lens(spec: FixedLensSpec | None) -> dict[str, Any] | None:
    if spec is None:
        return None
    return {
        "focalLengthMm": spec.focal_length_mm,
        "maxAperture": spec.max_aperture,
    }


def _serialize_camera_body(item: CameraBody) -> dict[str, Any]:
    return {
        "id": item.id,
        "brand": item.brand,
        "model": item.model,
        "nickname": item.nickname,
        "serialNumber": item.serial_number,
        "cameraType": item.camera_type.value,
        "technology": item.technology.value,
        "compatibleFormatIds": list(item.compatible_format_ids),
        "interchangeableLens": item.interchangeable_lens,
        "mountId": item.mount_id,
        "fixedLens": _serialize_fixed_lens(item.fixed_lens),
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_lens(item: Lens) -> dict[str, Any]:
    return {
        "id": item.id,
        "brand": item.brand,
        "model": item.model,
        "focalLengthMinMm": item.focal_length_min_mm,
        "focalLengthMaxMm": item.focal_length_max_mm,
        "maxAperture": item.max_aperture,
        "minAperture": item.min_aperture,
        "mountId": item.mount_id,
        "focusType": item.focus_type.value,
        "filterDiameterMm": item.filter_diameter_mm,
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_accessory(item: Accessory) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "accessoryTypeId": item.accessory_type_id,
        "compatibleBodyIds": list(item.compatible_body_ids),
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_kit(item: Kit) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "bodyId": item.body_id,
        "defaultLensId": item.default_lens_id,
        "additionalLensIds": list(item.additional_lens_ids),
        "accessoryIds": list(item.accessory_ids),
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_code_sequence(item: CodeSequence) -> dict[str, Any]:
    return {
        "key": item.key,
        "prefix": item.prefix,
        "year": item.year,
        "lastNumber": item.last_number,
    }


def _serialize_film_roll(item: FilmRoll) -> dict[str, Any]:
    return {
        "id": item.id,
        "code": item.code,
        "filmStockId": item.film_stock_id,
        "formatId": item.format_id,
        "formatCategory": item.format_category.value,
        "modality": item.modality.value,
        "expectedExposures": item.expected_exposures,
        "plannedEffectiveIso": item.planned_effective_iso,
        "holderLabel": item.holder_label,
        "status": item.status.value,
        "sessionId": item.session_id,
        "devSessionId": item.dev_session_id,
        "archiveReason": item.archive_reason,
        "notes": item.notes,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_photo_session(item: PhotoSession) -> dict[str, Any]:
    return {
        "id": item.id,
        "title": item.title,
        "type": item.type.value,
        "kitId": item.kit_id,
        "bodyId": item.body_id,
        "filmRollId": item.film_roll_id,
        "frameFormatId": item.frame_format_id,
        "location": item.location,
        "notes": item.notes,
        "status": item.status.value,
        "startedAt": item.started_at,
        "finishedAt": item.finished_at,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_exposure(item: Exposure) -> dict[str, Any]:
    return {
        "id": item.id,
        "sessionId": item.session_id,
        "frameNumber": item.frame_number,
        "takenAt": item.taken_at,
        "lensId": item.lens_id,
        "effectiveIso": item.effective_iso,
        "shutterSpeed": item.shutter_speed,
        "aperture": item.aperture,
        "exposureCompensation": item.exposure_compensation,
        "filter": item.filter,
        "notes": item.notes,
        "status": item.status.value,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


def _serialize_dev_session_step(item: DevSessionStep) -> dict[str, Any]:
    return {
        "id": item.id,
        "order": item.order,
        "name": item.name,
        "plannedDurationSeconds": item.planned_duration_seconds,
        "actualDurationMs": item.actual_duration_ms,
        "agitationNotes": item.agitation_notes,
        "agitationConfig": _serialize_agitation_config(item.agitation_config),
        "status": item.status.value,
    }


def _serialize_timer_state(state: DevTimerState | None) -> dict[str, Any] | None:
    if state is None:
        return None
    return {
        "activeStepIndex": state.active_step_index,
        "segmentStartedAtMs": state.segment_started_at_ms,
        "accumulatedBeforeSegmentMs": state.accumulated_before_segment_ms,
        "lastUpdatedAtMs": state.last_updated_at_ms,
    }


def _serialize_dev_session(item: DevSession) -> dict[str, Any]:
    return {
        "id": item.id,
        "mode": item.mode.value,
        "status": item.status.value,
        "filmRollIds": list(item.film_roll_ids),
        "processId": item.process_id,
        "formulaId": item.formula_id,
        "dilution": item.dilution,
        "actualTempC": item.actual_temp_c,
        "pushPullStops": item.push_pull_stops,
        "chemistryPrepNotes": item.chemistry_prep_notes,
        "crossProcessConfirmed": item.cross_process_confirmed,
        "steps": [_serialize_dev_session_step(step) for step in item.steps],
        "timerState": _serialize_timer_state(item.timer_state),
        "resultNotes": item.result_notes,
        "startedAt": item.started_at,
        "completedAt": item.completed_at,
        "createdAt": item.created_at,
        "updatedAt": item.updated_at,
    }


# ============================================================================
# API Pública de Validación e Importación (REQ-043, REQ-044, INV-09)
# ============================================================================


def parse_and_validate_backup_json(raw_json: str) -> BackupValidationResult:
    """Parsea y valida integralmente un respaldo JSON v1 sin lanzar excepciones.

    Verifica sintaxis JSON, metadatos raíz, tipos y enumeraciones estrictas,
    unicidad de identificadores y códigos, integridad referencial completa en
    todas las claves foráneas y los invariantes críticos ``INV-01``..``INV-06``.

    See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-044.1), INV-09, NFR-007, NFR-009
    """
    try:
        root = json.loads(raw_json)
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        return _invalid((f"El archivo no contiene JSON válido: {exc}",))

    if not isinstance(root, dict):
        return _invalid(("La raíz del archivo JSON debe ser un objeto.",))

    errors: list[str] = []

    app_name = root.get("appName")
    if app_name != BACKUP_APP_NAME:
        errors.append(
            f"El campo 'appName' debe ser '{BACKUP_APP_NAME}' (recibido: {app_name!r})."
        )

    schema_version = root.get("schemaVersion")
    if isinstance(schema_version, bool) or schema_version != BACKUP_SCHEMA_VERSION:
        errors.append(
            f"La versión de esquema '{schema_version!r}' no es compatible. "
            f"Solo se admite schemaVersion == {BACKUP_SCHEMA_VERSION}."
        )

    exported_at_raw = root.get("exportedAt")
    exported_at = _parse_iso_timestamp(exported_at_raw, "exportedAt", errors)

    data_obj = root.get("data")
    if not isinstance(data_obj, dict):
        errors.append("El campo 'data' debe existir y ser un objeto con las 16 colecciones.")
        return _invalid(tuple(errors))

    for camel_key, _snake_key in _COLLECTION_KEY_MAP:
        if camel_key not in data_obj:
            errors.append(f"Falta la colección obligatoria 'data.{camel_key}'.")
        elif not isinstance(data_obj[camel_key], list):
            errors.append(f"La colección 'data.{camel_key}' debe ser una lista.")

    if errors:
        return _invalid(tuple(errors))

    # 2. Deserialización estricta de las 16 colecciones
    negative_formats = _parse_collection(
        data_obj["negativeFormats"], "negativeFormats", _parse_negative_format, errors
    )
    lens_mounts = _parse_collection(
        data_obj["lensMounts"], "lensMounts", _parse_lens_mount, errors
    )
    accessory_types = _parse_collection(
        data_obj["accessoryTypes"], "accessoryTypes", _parse_accessory_type, errors
    )
    film_manufacturers = _parse_collection(
        data_obj["filmManufacturers"], "filmManufacturers", _parse_film_manufacturer, errors
    )
    film_stocks = _parse_collection(
        data_obj["filmStocks"], "filmStocks", _parse_film_stock, errors
    )
    dev_processes = _parse_collection(
        data_obj["devProcesses"], "devProcesses", _parse_dev_process, errors
    )
    dev_formulas = _parse_collection(
        data_obj["devFormulas"], "devFormulas", _parse_dev_formula, errors
    )
    camera_bodies = _parse_collection(
        data_obj["cameraBodies"], "cameraBodies", _parse_camera_body, errors
    )
    lenses = _parse_collection(data_obj["lenses"], "lenses", _parse_lens, errors)
    accessories = _parse_collection(
        data_obj["accessories"], "accessories", _parse_accessory, errors
    )
    kits = _parse_collection(data_obj["kits"], "kits", _parse_kit, errors)
    code_sequences = _parse_collection(
        data_obj["codeSequences"], "codeSequences", _parse_code_sequence, errors
    )
    film_rolls = _parse_collection(data_obj["filmRolls"], "filmRolls", _parse_film_roll, errors)
    photo_sessions = _parse_collection(
        data_obj["photoSessions"], "photoSessions", _parse_photo_session, errors
    )
    exposures = _parse_collection(data_obj["exposures"], "exposures", _parse_exposure, errors)
    dev_sessions = _parse_collection(
        data_obj["devSessions"], "devSessions", _parse_dev_session, errors
    )

    if errors or exported_at is None:
        return _invalid(tuple(errors))

    dataset = CameraStudioDataset(
        negative_formats=tuple(negative_formats),
        lens_mounts=tuple(lens_mounts),
        accessory_types=tuple(accessory_types),
        film_manufacturers=tuple(film_manufacturers),
        film_stocks=tuple(film_stocks),
        dev_processes=tuple(dev_processes),
        dev_formulas=tuple(dev_formulas),
        camera_bodies=tuple(camera_bodies),
        lenses=tuple(lenses),
        accessories=tuple(accessories),
        kits=tuple(kits),
        code_sequences=tuple(code_sequences),
        film_rolls=tuple(film_rolls),
        photo_sessions=tuple(photo_sessions),
        exposures=tuple(exposures),
        dev_sessions=tuple(dev_sessions),
    )

    # 3. Unicidad de IDs, códigos, secuencias y (sessionId, frameNumber)
    _validate_uniqueness(dataset, errors)

    # 4. Integridad referencial completa
    _validate_referential_integrity(dataset, errors)

    # 5. Invariantes críticos INV-01..INV-06
    if not errors:
        _validate_critical_invariants(dataset, errors)

    if errors:
        return _invalid(tuple(errors))

    counts: dict[DatasetEntityKey, int] = {
        "negative_formats": len(dataset.negative_formats),
        "lens_mounts": len(dataset.lens_mounts),
        "accessory_types": len(dataset.accessory_types),
        "film_manufacturers": len(dataset.film_manufacturers),
        "film_stocks": len(dataset.film_stocks),
        "dev_processes": len(dataset.dev_processes),
        "dev_formulas": len(dataset.dev_formulas),
        "camera_bodies": len(dataset.camera_bodies),
        "lenses": len(dataset.lenses),
        "accessories": len(dataset.accessories),
        "kits": len(dataset.kits),
        "code_sequences": len(dataset.code_sequences),
        "film_rolls": len(dataset.film_rolls),
        "photo_sessions": len(dataset.photo_sessions),
        "exposures": len(dataset.exposures),
        "dev_sessions": len(dataset.dev_sessions),
    }
    summary = BackupValidationSummary(
        schema_version=BACKUP_SCHEMA_VERSION,
        exported_at=exported_at,
        counts=counts,
        total_records=sum(counts.values()),
    )
    backup = BackupFile(
        schema_version=BACKUP_SCHEMA_VERSION,
        app_name=BACKUP_APP_NAME,
        exported_at=exported_at,
        data=dataset,
    )
    return BackupValidationResult(valid=True, errors=(), summary=summary, backup=backup)


def _invalid(errors: tuple[str, ...]) -> BackupValidationResult:
    return BackupValidationResult(valid=False, errors=errors, summary=None, backup=None)


# ============================================================================
# Helpers de Deserialización Estricta
# ============================================================================


def _parse_collection[ItemT](
    raw_list: list[Any],
    collection_name: str,
    parser: Callable[[dict[str, Any], str, list[str]], ItemT | None],
    errors: list[str],
) -> list[ItemT]:
    parsed: list[ItemT] = []
    for index, raw_item in enumerate(raw_list):
        ctx = f"{collection_name}[{index}]"
        if not isinstance(raw_item, dict):
            errors.append(f"{ctx}: cada elemento debe ser un objeto JSON.")
            continue
        item = parser(raw_item, ctx, errors)
        if item is not None:
            parsed.append(item)
    return parsed


def _require_str(obj: dict[str, Any], key: str, ctx: str, errors: list[str]) -> str | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    val = obj[key]
    if not isinstance(val, str):
        errors.append(f"{ctx}.{key}: debe ser una cadena de texto.")
        return None
    return val


def _require_non_empty_str(
    obj: dict[str, Any], key: str, ctx: str, errors: list[str]
) -> str | None:
    val = _require_str(obj, key, ctx, errors)
    if val is not None and not val.strip():
        errors.append(f"{ctx}.{key}: no puede estar vacío.")
        return None
    return val


def _require_optional_str(
    obj: dict[str, Any], key: str, ctx: str, errors: list[str]
) -> str | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente (use null si no aplica).")
        return None
    val = obj[key]
    if val is None:
        return None
    if not isinstance(val, str):
        errors.append(f"{ctx}.{key}: debe ser una cadena de texto o null.")
        return None
    return val


def _require_bool(obj: dict[str, Any], key: str, ctx: str, errors: list[str]) -> bool | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    val = obj[key]
    if not isinstance(val, bool):
        errors.append(f"{ctx}.{key}: debe ser un booleano (true/false).")
        return None
    return val


def _require_int(
    obj: dict[str, Any],
    key: str,
    ctx: str,
    errors: list[str],
    *,
    min_value: int | None = None,
) -> int | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    val = obj[key]
    if isinstance(val, bool) or not isinstance(val, int):
        errors.append(f"{ctx}.{key}: debe ser un número entero.")
        return None
    if min_value is not None and val < min_value:
        errors.append(f"{ctx}.{key}: debe ser >= {min_value} (recibido: {val}).")
        return None
    return val


def _require_optional_int(
    obj: dict[str, Any],
    key: str,
    ctx: str,
    errors: list[str],
    *,
    min_value: int | None = None,
) -> int | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente (use null si no aplica).")
        return None
    val = obj[key]
    if val is None:
        return None
    if isinstance(val, bool) or not isinstance(val, int):
        errors.append(f"{ctx}.{key}: debe ser un número entero o null.")
        return None
    if min_value is not None and val < min_value:
        errors.append(f"{ctx}.{key}: debe ser >= {min_value} (recibido: {val}).")
        return None
    return val


def _require_finite_float(
    obj: dict[str, Any],
    key: str,
    ctx: str,
    errors: list[str],
    *,
    min_value: float | None = None,
    strictly_positive: bool = False,
) -> float | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    val = obj[key]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        errors.append(f"{ctx}.{key}: debe ser un número finito.")
        return None
    num = float(val)
    if not math.isfinite(num):
        errors.append(f"{ctx}.{key}: no puede ser NaN ni infinito.")
        return None
    if strictly_positive and num <= 0:
        errors.append(f"{ctx}.{key}: debe ser mayor que cero (recibido: {num}).")
        return None
    if min_value is not None and num < min_value:
        errors.append(f"{ctx}.{key}: debe ser >= {min_value} (recibido: {num}).")
        return None
    return num


def _require_optional_finite_float(
    obj: dict[str, Any],
    key: str,
    ctx: str,
    errors: list[str],
    *,
    strictly_positive: bool = False,
) -> float | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente (use null si no aplica).")
        return None
    val = obj[key]
    if val is None:
        return None
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        errors.append(f"{ctx}.{key}: debe ser un número finito o null.")
        return None
    num = float(val)
    if not math.isfinite(num):
        errors.append(f"{ctx}.{key}: no puede ser NaN ni infinito.")
        return None
    if strictly_positive and num <= 0:
        errors.append(f"{ctx}.{key}: debe ser mayor que cero (recibido: {num}).")
        return None
    return num


def _require_enum[EnumT: StrEnum](
    obj: dict[str, Any],
    key: str,
    enum_cls: type[EnumT],
    ctx: str,
    errors: list[str],
) -> EnumT | None:
    val = _require_str(obj, key, ctx, errors)
    if val is None:
        return None
    try:
        return enum_cls(val)
    except ValueError:
        allowed = ", ".join(member.value for member in enum_cls)
        errors.append(f"{ctx}.{key}: valor '{val}' inválido. Valores permitidos: [{allowed}].")
        return None


def _require_str_tuple(
    obj: dict[str, Any], key: str, ctx: str, errors: list[str]
) -> tuple[str, ...] | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    val = obj[key]
    if not isinstance(val, list):
        errors.append(f"{ctx}.{key}: debe ser una lista de cadenas.")
        return None
    out: list[str] = []
    for idx, entry in enumerate(val):
        if not isinstance(entry, str) or not entry.strip():
            errors.append(f"{ctx}.{key}[{idx}]: debe ser una cadena no vacía.")
            return None
        out.append(entry)
    return tuple(out)


def _parse_iso_timestamp(val: Any, ctx: str, errors: list[str]) -> IsoTimestamp | None:
    if not isinstance(val, str) or not val.strip():
        errors.append(f"{ctx}: debe ser un timestamp ISO 8601 válido con zona horaria.")
        return None
    normalized = f"{val[:-1]}+00:00" if val.endswith("Z") else val
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        errors.append(f"{ctx}: formato ISO 8601 inválido ('{val}').")
        return None
    if parsed.tzinfo is None:
        errors.append(f"{ctx}: el timestamp ISO 8601 debe incluir zona horaria o 'Z' ('{val}').")
        return None
    return val


def _require_iso_timestamp(
    obj: dict[str, Any], key: str, ctx: str, errors: list[str]
) -> IsoTimestamp | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente.")
        return None
    return _parse_iso_timestamp(obj[key], f"{ctx}.{key}", errors)


def _require_optional_iso_timestamp(
    obj: dict[str, Any], key: str, ctx: str, errors: list[str]
) -> IsoTimestamp | None:
    if key not in obj:
        errors.append(f"{ctx}.{key}: campo obligatorio ausente (use null si no aplica).")
        return None
    val = obj[key]
    if val is None:
        return None
    return _parse_iso_timestamp(val, f"{ctx}.{key}", errors)


# ============================================================================
# Parsers por Entidad
# ============================================================================


def _parse_agitation_config(
    raw: Any, ctx: str, errors: list[str]
) -> AgitationConfig | None:
    if raw is None:
        return None
    if not isinstance(raw, dict):
        errors.append(f"{ctx}: debe ser un objeto o null.")
        return None
    before = len(errors)
    initial = _require_int(raw, "initialSeconds", ctx, errors, min_value=0)
    interval = _require_int(raw, "intervalSeconds", ctx, errors, min_value=0)
    duration = _require_int(raw, "durationSeconds", ctx, errors, min_value=0)
    if len(errors) > before or initial is None or interval is None or duration is None:
        return None
    if interval == 0 and duration != 0:
        errors.append(f"{ctx}: durationSeconds debe ser 0 cuando intervalSeconds es 0.")
        return None
    if interval > 0 and duration > interval:
        errors.append(
            f"{ctx}: durationSeconds ({duration}) no puede superar intervalSeconds ({interval})."
        )
        return None
    return AgitationConfig(
        initial_seconds=initial,
        interval_seconds=interval,
        duration_seconds=duration,
    )


def _parse_negative_format(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> NegativeFormat | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    category = _require_enum(raw, "category", FormatCategory, ctx, errors)
    code_prefix = _require_optional_str(raw, "codePrefix", ctx, errors)
    dimensions = _require_str(raw, "dimensions", ctx, errors)
    standard_capacity = _require_optional_int(raw, "standardCapacity", ctx, errors, min_value=1)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or category is None
        or dimensions is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return NegativeFormat(
        id=entity_id,
        name=name,
        category=category,
        code_prefix=code_prefix,
        dimensions=dimensions,
        standard_capacity=standard_capacity,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_lens_mount(raw: dict[str, Any], ctx: str, errors: list[str]) -> LensMount | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return LensMount(
        id=entity_id,
        name=name,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_accessory_type(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> AccessoryType | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    description = _require_str(raw, "description", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or description is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return AccessoryType(
        id=entity_id,
        name=name,
        description=description,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_film_manufacturer(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> FilmManufacturer | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    country_or_notes = _require_str(raw, "countryOrNotes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or country_or_notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return FilmManufacturer(
        id=entity_id,
        name=name,
        country_or_notes=country_or_notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_film_stock(raw: dict[str, Any], ctx: str, errors: list[str]) -> FilmStock | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    manufacturer_id = _require_non_empty_str(raw, "manufacturerId", ctx, errors)
    nominal_iso = _require_int(raw, "nominalIso", ctx, errors, min_value=1)
    recommended_process_id = _require_non_empty_str(raw, "recommendedProcessId", ctx, errors)
    raw_cats = raw.get("availableCategories")
    parsed_cats: list[AnalogFormatCategory] = []
    if not isinstance(raw_cats, list) or len(raw_cats) == 0:
        errors.append(f"{ctx}.availableCategories: debe ser una lista no vacía de categorías.")
    else:
        seen_cats: set[AnalogFormatCategory] = set()
        for idx, cat_val in enumerate(raw_cats):
            if not isinstance(cat_val, str):
                errors.append(f"{ctx}.availableCategories[{idx}]: debe ser una cadena.")
                continue
            try:
                cat = AnalogFormatCategory(cat_val)
            except ValueError:
                errors.append(
                    f"{ctx}.availableCategories[{idx}]: categoría analógica inválida '{cat_val}'."
                )
                continue
            if cat in seen_cats:
                errors.append(
                    f"{ctx}.availableCategories[{idx}]: categoría duplicada '{cat.value}'."
                )
                continue
            seen_cats.add(cat)
            parsed_cats.append(cat)

    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or manufacturer_id is None
        or nominal_iso is None
        or recommended_process_id is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return FilmStock(
        id=entity_id,
        name=name,
        manufacturer_id=manufacturer_id,
        nominal_iso=nominal_iso,
        recommended_process_id=recommended_process_id,
        available_categories=tuple(parsed_cats),
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_dev_process(raw: dict[str, Any], ctx: str, errors: list[str]) -> DevProcess | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    description = _require_str(raw, "description", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or description is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return DevProcess(
        id=entity_id,
        name=name,
        description=description,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_formula_step(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> FormulaStep | None:
    before = len(errors)
    step_id = _require_non_empty_str(raw, "id", ctx, errors)
    order = _require_int(raw, "order", ctx, errors, min_value=1)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    duration_seconds = _require_int(raw, "durationSeconds", ctx, errors, min_value=1)
    agitation_notes = _require_str(raw, "agitationNotes", ctx, errors)
    if "agitationConfig" not in raw:
        errors.append(f"{ctx}.agitationConfig: campo obligatorio ausente (use null si no aplica).")
        agitation_config = None
    else:
        agitation_config = _parse_agitation_config(
            raw["agitationConfig"], f"{ctx}.agitationConfig", errors
        )
    if (
        len(errors) > before
        or step_id is None
        or order is None
        or name is None
        or duration_seconds is None
        or agitation_notes is None
    ):
        return None
    return FormulaStep(
        id=step_id,
        order=order,
        name=name,
        duration_seconds=duration_seconds,
        agitation_notes=agitation_notes,
        agitation_config=agitation_config,
    )


def _parse_dev_formula(raw: dict[str, Any], ctx: str, errors: list[str]) -> DevFormula | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    process_id = _require_non_empty_str(raw, "processId", ctx, errors)
    preparation_notes = _require_str(raw, "preparationNotes", ctx, errors)
    base_dilution = _require_str(raw, "baseDilution", ctx, errors)
    target_temp_c = _require_finite_float(raw, "targetTempC", ctx, errors, strictly_positive=True)
    raw_steps = raw.get("steps")
    steps: list[FormulaStep] = []
    if not isinstance(raw_steps, list) or len(raw_steps) == 0:
        errors.append(f"{ctx}.steps: debe ser una lista con al menos 1 paso.")
    else:
        for idx, raw_step in enumerate(raw_steps):
            step_ctx = f"{ctx}.steps[{idx}]"
            if not isinstance(raw_step, dict):
                errors.append(f"{step_ctx}: debe ser un objeto JSON.")
                continue
            step = _parse_formula_step(raw_step, step_ctx, errors)
            if step is not None:
                steps.append(step)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or process_id is None
        or preparation_notes is None
        or base_dilution is None
        or target_temp_c is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return DevFormula(
        id=entity_id,
        name=name,
        process_id=process_id,
        preparation_notes=preparation_notes,
        base_dilution=base_dilution,
        target_temp_c=target_temp_c,
        steps=tuple(steps),
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_fixed_lens(raw: Any, ctx: str, errors: list[str]) -> FixedLensSpec | None:
    if raw is None:
        return None
    if not isinstance(raw, dict):
        errors.append(f"{ctx}: debe ser un objeto o null.")
        return None
    before = len(errors)
    focal = _require_finite_float(raw, "focalLengthMm", ctx, errors, strictly_positive=True)
    aperture = _require_finite_float(raw, "maxAperture", ctx, errors, strictly_positive=True)
    if len(errors) > before or focal is None or aperture is None:
        return None
    return FixedLensSpec(focal_length_mm=focal, max_aperture=aperture)


def _parse_camera_body(raw: dict[str, Any], ctx: str, errors: list[str]) -> CameraBody | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    brand = _require_non_empty_str(raw, "brand", ctx, errors)
    model = _require_non_empty_str(raw, "model", ctx, errors)
    nickname = _require_str(raw, "nickname", ctx, errors)
    serial_number = _require_str(raw, "serialNumber", ctx, errors)
    camera_type = _require_enum(raw, "cameraType", CameraType, ctx, errors)
    technology = _require_enum(raw, "technology", BodyTechnology, ctx, errors)
    compatible_format_ids = _require_str_tuple(raw, "compatibleFormatIds", ctx, errors)
    interchangeable_lens = _require_bool(raw, "interchangeableLens", ctx, errors)
    mount_id = _require_optional_str(raw, "mountId", ctx, errors)
    if "fixedLens" not in raw:
        errors.append(f"{ctx}.fixedLens: campo obligatorio ausente (use null si no aplica).")
        fixed_lens = None
    else:
        fixed_lens = _parse_fixed_lens(raw["fixedLens"], f"{ctx}.fixedLens", errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or brand is None
        or model is None
        or nickname is None
        or serial_number is None
        or camera_type is None
        or technology is None
        or compatible_format_ids is None
        or interchangeable_lens is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    if len(compatible_format_ids) == 0:
        errors.append(f"{ctx}.compatibleFormatIds: debe listar al menos un formato compatible.")
        return None
    if interchangeable_lens:
        if mount_id is None or not mount_id.strip():
            errors.append(f"{ctx}.mountId: es obligatorio para cuerpos de lentes intercambiables.")
            return None
        if fixed_lens is not None:
            errors.append(f"{ctx}.fixedLens: debe ser null para cuerpos de lentes intercambiables.")
            return None
    else:
        if mount_id is not None:
            errors.append(f"{ctx}.mountId: debe ser null para cuerpos de lente fijo.")
            return None
        if fixed_lens is None:
            errors.append(f"{ctx}.fixedLens: es obligatorio para cuerpos de lente fijo.")
            return None
    return CameraBody(
        id=entity_id,
        brand=brand,
        model=model,
        nickname=nickname,
        serial_number=serial_number,
        camera_type=camera_type,
        technology=technology,
        compatible_format_ids=compatible_format_ids,
        interchangeable_lens=interchangeable_lens,
        mount_id=mount_id,
        fixed_lens=fixed_lens,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_lens(raw: dict[str, Any], ctx: str, errors: list[str]) -> Lens | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    brand = _require_non_empty_str(raw, "brand", ctx, errors)
    model = _require_non_empty_str(raw, "model", ctx, errors)
    focal_min = _require_finite_float(raw, "focalLengthMinMm", ctx, errors, strictly_positive=True)
    focal_max = _require_finite_float(raw, "focalLengthMaxMm", ctx, errors, strictly_positive=True)
    max_aperture = _require_finite_float(raw, "maxAperture", ctx, errors, strictly_positive=True)
    min_aperture = _require_optional_finite_float(
        raw, "minAperture", ctx, errors, strictly_positive=True
    )
    mount_id = _require_non_empty_str(raw, "mountId", ctx, errors)
    focus_type = _require_enum(raw, "focusType", FocusType, ctx, errors)
    filter_diameter_mm = _require_optional_finite_float(
        raw, "filterDiameterMm", ctx, errors, strictly_positive=True
    )
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or brand is None
        or model is None
        or focal_min is None
        or focal_max is None
        or max_aperture is None
        or mount_id is None
        or focus_type is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    if focal_min > focal_max:
        errors.append(
            f"{ctx}: focalLengthMinMm ({focal_min}) no puede ser mayor que "
            f"focalLengthMaxMm ({focal_max})."
        )
        return None
    return Lens(
        id=entity_id,
        brand=brand,
        model=model,
        focal_length_min_mm=focal_min,
        focal_length_max_mm=focal_max,
        max_aperture=max_aperture,
        min_aperture=min_aperture,
        mount_id=mount_id,
        focus_type=focus_type,
        filter_diameter_mm=filter_diameter_mm,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_accessory(raw: dict[str, Any], ctx: str, errors: list[str]) -> Accessory | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    accessory_type_id = _require_non_empty_str(raw, "accessoryTypeId", ctx, errors)
    compatible_body_ids = _require_str_tuple(raw, "compatibleBodyIds", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or accessory_type_id is None
        or compatible_body_ids is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return Accessory(
        id=entity_id,
        name=name,
        accessory_type_id=accessory_type_id,
        compatible_body_ids=compatible_body_ids,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_kit(raw: dict[str, Any], ctx: str, errors: list[str]) -> Kit | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    body_id = _require_non_empty_str(raw, "bodyId", ctx, errors)
    default_lens_id = _require_optional_str(raw, "defaultLensId", ctx, errors)
    additional_lens_ids = _require_str_tuple(raw, "additionalLensIds", ctx, errors)
    accessory_ids = _require_str_tuple(raw, "accessoryIds", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", RecordStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or name is None
        or body_id is None
        or additional_lens_ids is None
        or accessory_ids is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return Kit(
        id=entity_id,
        name=name,
        body_id=body_id,
        default_lens_id=default_lens_id,
        additional_lens_ids=additional_lens_ids,
        accessory_ids=accessory_ids,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_code_sequence(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> CodeSequence | None:
    before = len(errors)
    key = _require_non_empty_str(raw, "key", ctx, errors)
    prefix = _require_non_empty_str(raw, "prefix", ctx, errors)
    year = _require_int(raw, "year", ctx, errors, min_value=1000)
    last_number = _require_int(raw, "lastNumber", ctx, errors, min_value=0)
    if (
        len(errors) > before
        or key is None
        or prefix is None
        or year is None
        or last_number is None
    ):
        return None
    if year > 9999:
        errors.append(f"{ctx}.year: debe ser un año de 4 dígitos (1000..9999).")
        return None
    return CodeSequence(key=key, prefix=prefix, year=year, last_number=last_number)


def _parse_film_roll(raw: dict[str, Any], ctx: str, errors: list[str]) -> FilmRoll | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    code = _require_non_empty_str(raw, "code", ctx, errors)
    film_stock_id = _require_non_empty_str(raw, "filmStockId", ctx, errors)
    format_id = _require_non_empty_str(raw, "formatId", ctx, errors)
    format_category = _require_enum(raw, "formatCategory", AnalogFormatCategory, ctx, errors)
    modality = _require_enum(raw, "modality", FilmModality, ctx, errors)
    expected_exposures = _require_int(raw, "expectedExposures", ctx, errors, min_value=1)
    planned_effective_iso = _require_int(raw, "plannedEffectiveIso", ctx, errors, min_value=1)
    holder_label = _require_str(raw, "holderLabel", ctx, errors)
    status = _require_enum(raw, "status", FilmRollStatus, ctx, errors)
    session_id = _require_optional_str(raw, "sessionId", ctx, errors)
    dev_session_id = _require_optional_str(raw, "devSessionId", ctx, errors)
    archive_reason = _require_str(raw, "archiveReason", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or code is None
        or film_stock_id is None
        or format_id is None
        or format_category is None
        or modality is None
        or expected_exposures is None
        or planned_effective_iso is None
        or holder_label is None
        or status is None
        or archive_reason is None
        or notes is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return FilmRoll(
        id=entity_id,
        code=code,
        film_stock_id=film_stock_id,
        format_id=format_id,
        format_category=format_category,
        modality=modality,
        expected_exposures=expected_exposures,
        planned_effective_iso=planned_effective_iso,
        holder_label=holder_label,
        status=status,
        session_id=session_id,
        dev_session_id=dev_session_id,
        archive_reason=archive_reason,
        notes=notes,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_photo_session(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> PhotoSession | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    title = _require_non_empty_str(raw, "title", ctx, errors)
    session_type = _require_enum(raw, "type", BodyTechnology, ctx, errors)
    kit_id = _require_non_empty_str(raw, "kitId", ctx, errors)
    body_id = _require_non_empty_str(raw, "bodyId", ctx, errors)
    film_roll_id = _require_optional_str(raw, "filmRollId", ctx, errors)
    frame_format_id = _require_optional_str(raw, "frameFormatId", ctx, errors)
    location = _require_str(raw, "location", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", SessionStatus, ctx, errors)
    started_at = _require_iso_timestamp(raw, "startedAt", ctx, errors)
    finished_at = _require_optional_iso_timestamp(raw, "finishedAt", ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or title is None
        or session_type is None
        or kit_id is None
        or body_id is None
        or location is None
        or notes is None
        or status is None
        or started_at is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return PhotoSession(
        id=entity_id,
        title=title,
        type=session_type,
        kit_id=kit_id,
        body_id=body_id,
        film_roll_id=film_roll_id,
        frame_format_id=frame_format_id,
        location=location,
        notes=notes,
        status=status,
        started_at=started_at,
        finished_at=finished_at,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_exposure(raw: dict[str, Any], ctx: str, errors: list[str]) -> Exposure | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    session_id = _require_non_empty_str(raw, "sessionId", ctx, errors)
    frame_number = _require_int(raw, "frameNumber", ctx, errors, min_value=1)
    taken_at = _require_iso_timestamp(raw, "takenAt", ctx, errors)
    lens_id = _require_optional_str(raw, "lensId", ctx, errors)
    effective_iso = _require_int(raw, "effectiveIso", ctx, errors, min_value=1)
    shutter_speed = _require_str(raw, "shutterSpeed", ctx, errors)
    aperture = _require_str(raw, "aperture", ctx, errors)
    exposure_compensation = _require_str(raw, "exposureCompensation", ctx, errors)
    filter_name = _require_str(raw, "filter", ctx, errors)
    notes = _require_str(raw, "notes", ctx, errors)
    status = _require_enum(raw, "status", ExposureStatus, ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or session_id is None
        or frame_number is None
        or taken_at is None
        or effective_iso is None
        or shutter_speed is None
        or aperture is None
        or exposure_compensation is None
        or filter_name is None
        or notes is None
        or status is None
        or created_at is None
        or updated_at is None
    ):
        return None
    return Exposure(
        id=entity_id,
        session_id=session_id,
        frame_number=frame_number,
        taken_at=taken_at,
        lens_id=lens_id,
        effective_iso=effective_iso,
        shutter_speed=shutter_speed,
        aperture=aperture,
        exposure_compensation=exposure_compensation,
        filter=filter_name,
        notes=notes,
        status=status,
        created_at=created_at,
        updated_at=updated_at,
    )


def _parse_dev_session_step(
    raw: dict[str, Any], ctx: str, errors: list[str]
) -> DevSessionStep | None:
    before = len(errors)
    step_id = _require_non_empty_str(raw, "id", ctx, errors)
    order = _require_int(raw, "order", ctx, errors, min_value=1)
    name = _require_non_empty_str(raw, "name", ctx, errors)
    planned_duration_seconds = _require_int(
        raw, "plannedDurationSeconds", ctx, errors, min_value=1
    )
    actual_duration_ms = _require_int(raw, "actualDurationMs", ctx, errors, min_value=0)
    agitation_notes = _require_str(raw, "agitationNotes", ctx, errors)
    if "agitationConfig" not in raw:
        errors.append(f"{ctx}.agitationConfig: campo obligatorio ausente (use null si no aplica).")
        agitation_config = None
    else:
        agitation_config = _parse_agitation_config(
            raw["agitationConfig"], f"{ctx}.agitationConfig", errors
        )
    status = _require_enum(raw, "status", DevStepStatus, ctx, errors)
    if (
        len(errors) > before
        or step_id is None
        or order is None
        or name is None
        or planned_duration_seconds is None
        or actual_duration_ms is None
        or agitation_notes is None
        or status is None
    ):
        return None
    return DevSessionStep(
        id=step_id,
        order=order,
        name=name,
        planned_duration_seconds=planned_duration_seconds,
        actual_duration_ms=actual_duration_ms,
        agitation_notes=agitation_notes,
        agitation_config=agitation_config,
        status=status,
    )


def _parse_timer_state(raw: Any, ctx: str, errors: list[str]) -> DevTimerState | None:
    if raw is None:
        return None
    if not isinstance(raw, dict):
        errors.append(f"{ctx}: debe ser un objeto o null.")
        return None
    before = len(errors)
    active_step_index = _require_int(raw, "activeStepIndex", ctx, errors, min_value=0)
    segment_started_at_ms = _require_optional_int(
        raw, "segmentStartedAtMs", ctx, errors, min_value=0
    )
    accumulated = _require_int(raw, "accumulatedBeforeSegmentMs", ctx, errors, min_value=0)
    last_updated = _require_int(raw, "lastUpdatedAtMs", ctx, errors, min_value=0)
    if (
        len(errors) > before
        or active_step_index is None
        or accumulated is None
        or last_updated is None
    ):
        return None
    return DevTimerState(
        active_step_index=active_step_index,
        segment_started_at_ms=segment_started_at_ms,
        accumulated_before_segment_ms=accumulated,
        last_updated_at_ms=last_updated,
    )


def _parse_dev_session(raw: dict[str, Any], ctx: str, errors: list[str]) -> DevSession | None:
    before = len(errors)
    entity_id = _require_non_empty_str(raw, "id", ctx, errors)
    mode = _require_enum(raw, "mode", DevRecordMode, ctx, errors)
    status = _require_enum(raw, "status", DevSessionStatus, ctx, errors)
    film_roll_ids = _require_str_tuple(raw, "filmRollIds", ctx, errors)
    process_id = _require_non_empty_str(raw, "processId", ctx, errors)
    formula_id = _require_non_empty_str(raw, "formulaId", ctx, errors)
    dilution = _require_str(raw, "dilution", ctx, errors)
    actual_temp_c = _require_finite_float(raw, "actualTempC", ctx, errors, strictly_positive=True)
    push_pull_stops = _require_finite_float(raw, "pushPullStops", ctx, errors)
    chemistry_prep_notes = _require_str(raw, "chemistryPrepNotes", ctx, errors)
    cross_process_confirmed = _require_bool(raw, "crossProcessConfirmed", ctx, errors)
    raw_steps = raw.get("steps")
    steps: list[DevSessionStep] = []
    if not isinstance(raw_steps, list) or len(raw_steps) == 0:
        errors.append(f"{ctx}.steps: debe ser una lista con al menos 1 paso.")
    else:
        for idx, raw_step in enumerate(raw_steps):
            step_ctx = f"{ctx}.steps[{idx}]"
            if not isinstance(raw_step, dict):
                errors.append(f"{step_ctx}: debe ser un objeto JSON.")
                continue
            step = _parse_dev_session_step(raw_step, step_ctx, errors)
            if step is not None:
                steps.append(step)
    if "timerState" not in raw:
        errors.append(f"{ctx}.timerState: campo obligatorio ausente (use null si no aplica).")
        timer_state = None
    else:
        timer_state = _parse_timer_state(raw["timerState"], f"{ctx}.timerState", errors)
    result_notes = _require_str(raw, "resultNotes", ctx, errors)
    started_at = _require_iso_timestamp(raw, "startedAt", ctx, errors)
    completed_at = _require_optional_iso_timestamp(raw, "completedAt", ctx, errors)
    created_at = _require_iso_timestamp(raw, "createdAt", ctx, errors)
    updated_at = _require_iso_timestamp(raw, "updatedAt", ctx, errors)
    if (
        len(errors) > before
        or entity_id is None
        or mode is None
        or status is None
        or film_roll_ids is None
        or process_id is None
        or formula_id is None
        or dilution is None
        or actual_temp_c is None
        or push_pull_stops is None
        or chemistry_prep_notes is None
        or cross_process_confirmed is None
        or result_notes is None
        or started_at is None
        or created_at is None
        or updated_at is None
    ):
        return None
    if len(film_roll_ids) == 0:
        errors.append(f"{ctx}.filmRollIds: debe incluir al menos un rollo o placa.")
        return None
    return DevSession(
        id=entity_id,
        mode=mode,
        status=status,
        film_roll_ids=film_roll_ids,
        process_id=process_id,
        formula_id=formula_id,
        dilution=dilution,
        actual_temp_c=actual_temp_c,
        push_pull_stops=push_pull_stops,
        chemistry_prep_notes=chemistry_prep_notes,
        cross_process_confirmed=cross_process_confirmed,
        steps=tuple(steps),
        timer_state=timer_state,
        result_notes=result_notes,
        started_at=started_at,
        completed_at=completed_at,
        created_at=created_at,
        updated_at=updated_at,
    )


# ============================================================================
# Validaciones de Unicidad, Integridad Referencial e Invariantes
# ============================================================================


def _check_unique_ids(items: tuple[Any, ...], collection_name: str, errors: list[str]) -> None:
    seen: set[str] = set()
    for item in items:
        if item.id in seen:
            errors.append(f"{collection_name}: identificador duplicado '{item.id}'.")
        else:
            seen.add(item.id)


def _validate_uniqueness(dataset: CameraStudioDataset, errors: list[str]) -> None:
    _check_unique_ids(dataset.negative_formats, "negativeFormats", errors)
    _check_unique_ids(dataset.lens_mounts, "lensMounts", errors)
    _check_unique_ids(dataset.accessory_types, "accessoryTypes", errors)
    _check_unique_ids(dataset.film_manufacturers, "filmManufacturers", errors)
    _check_unique_ids(dataset.film_stocks, "filmStocks", errors)
    _check_unique_ids(dataset.dev_processes, "devProcesses", errors)
    _check_unique_ids(dataset.dev_formulas, "devFormulas", errors)
    _check_unique_ids(dataset.camera_bodies, "cameraBodies", errors)
    _check_unique_ids(dataset.lenses, "lenses", errors)
    _check_unique_ids(dataset.accessories, "accessories", errors)
    _check_unique_ids(dataset.kits, "kits", errors)
    _check_unique_ids(dataset.film_rolls, "filmRolls", errors)
    _check_unique_ids(dataset.photo_sessions, "photoSessions", errors)
    _check_unique_ids(dataset.exposures, "exposures", errors)
    _check_unique_ids(dataset.dev_sessions, "devSessions", errors)

    seen_codes: set[str] = set()
    for roll in dataset.film_rolls:
        if roll.code in seen_codes:
            errors.append(f"filmRolls: código de rollo/placa duplicado '{roll.code}'.")
        else:
            seen_codes.add(roll.code)

    seen_seq_keys: set[str] = set()
    seen_seq_pairs: set[tuple[str, int]] = set()
    for seq in dataset.code_sequences:
        if seq.key in seen_seq_keys:
            errors.append(f"codeSequences: clave duplicada '{seq.key}'.")
        else:
            seen_seq_keys.add(seq.key)
        pair = (seq.prefix, seq.year)
        if pair in seen_seq_pairs:
            errors.append(
                f"codeSequences: par (prefix, year) duplicado ('{seq.prefix}', {seq.year})."
            )
        else:
            seen_seq_pairs.add(pair)

    seen_frames: set[tuple[str, int]] = set()
    for exp in dataset.exposures:
        frame_key = (exp.session_id, exp.frame_number)
        if frame_key in seen_frames:
            errors.append(
                f"exposures: número de fotograma {exp.frame_number} duplicado "
                f"en la sesión '{exp.session_id}'."
            )
        else:
            seen_frames.add(frame_key)


def _validate_referential_integrity(dataset: CameraStudioDataset, errors: list[str]) -> None:
    format_ids = {item.id for item in dataset.negative_formats}
    mount_ids = {item.id for item in dataset.lens_mounts}
    accessory_type_ids = {item.id for item in dataset.accessory_types}
    manufacturer_ids = {item.id for item in dataset.film_manufacturers}
    film_stock_ids = {item.id for item in dataset.film_stocks}
    process_ids = {item.id for item in dataset.dev_processes}
    formula_ids = {item.id for item in dataset.dev_formulas}
    body_ids = {item.id for item in dataset.camera_bodies}
    lens_ids = {item.id for item in dataset.lenses}
    accessory_ids = {item.id for item in dataset.accessories}
    kit_ids = {item.id for item in dataset.kits}
    roll_ids = {item.id for item in dataset.film_rolls}
    session_ids = {item.id for item in dataset.photo_sessions}
    dev_session_ids = {item.id for item in dataset.dev_sessions}

    for stock in dataset.film_stocks:
        if stock.manufacturer_id not in manufacturer_ids:
            errors.append(
                f"filmStocks['{stock.id}'].manufacturerId '{stock.manufacturer_id}' no existe."
            )
        if stock.recommended_process_id not in process_ids:
            errors.append(
                f"filmStocks['{stock.id}'].recommendedProcessId "
                f"'{stock.recommended_process_id}' no existe."
            )

    for formula in dataset.dev_formulas:
        if formula.process_id not in process_ids:
            errors.append(
                f"devFormulas['{formula.id}'].processId '{formula.process_id}' no existe."
            )

    for body in dataset.camera_bodies:
        for fmt_id in body.compatible_format_ids:
            if fmt_id not in format_ids:
                errors.append(
                    f"cameraBodies['{body.id}'].compatibleFormatIds referencia '{fmt_id}' "
                    "inexistente."
                )
        if body.mount_id is not None and body.mount_id not in mount_ids:
            errors.append(
                f"cameraBodies['{body.id}'].mountId '{body.mount_id}' no existe."
            )

    for lens in dataset.lenses:
        if lens.mount_id not in mount_ids:
            errors.append(f"lenses['{lens.id}'].mountId '{lens.mount_id}' no existe.")

    for acc in dataset.accessories:
        if acc.accessory_type_id not in accessory_type_ids:
            errors.append(
                f"accessories['{acc.id}'].accessoryTypeId '{acc.accessory_type_id}' no existe."
            )
        for body_id in acc.compatible_body_ids:
            if body_id not in body_ids:
                errors.append(
                    f"accessories['{acc.id}'].compatibleBodyIds referencia '{body_id}' "
                    "inexistente."
                )

    for kit in dataset.kits:
        if kit.body_id not in body_ids:
            errors.append(f"kits['{kit.id}'].bodyId '{kit.body_id}' no existe.")
        if kit.default_lens_id is not None and kit.default_lens_id not in lens_ids:
            errors.append(f"kits['{kit.id}'].defaultLensId '{kit.default_lens_id}' no existe.")
        for lens_id in kit.additional_lens_ids:
            if lens_id not in lens_ids:
                errors.append(
                    f"kits['{kit.id}'].additionalLensIds referencia '{lens_id}' inexistente."
                )
        for acc_id in kit.accessory_ids:
            if acc_id not in accessory_ids:
                errors.append(
                    f"kits['{kit.id}'].accessoryIds referencia '{acc_id}' inexistente."
                )

    for roll in dataset.film_rolls:
        if roll.film_stock_id not in film_stock_ids:
            errors.append(
                f"filmRolls['{roll.id}'].filmStockId '{roll.film_stock_id}' no existe."
            )
        if roll.format_id not in format_ids:
            errors.append(f"filmRolls['{roll.id}'].formatId '{roll.format_id}' no existe.")
        if roll.session_id is not None and roll.session_id not in session_ids:
            errors.append(f"filmRolls['{roll.id}'].sessionId '{roll.session_id}' no existe.")
        if roll.dev_session_id is not None and roll.dev_session_id not in dev_session_ids:
            errors.append(
                f"filmRolls['{roll.id}'].devSessionId '{roll.dev_session_id}' no existe."
            )

    for session in dataset.photo_sessions:
        if session.kit_id not in kit_ids:
            errors.append(f"photoSessions['{session.id}'].kitId '{session.kit_id}' no existe.")
        if session.body_id not in body_ids:
            errors.append(f"photoSessions['{session.id}'].bodyId '{session.body_id}' no existe.")
        if session.film_roll_id is not None and session.film_roll_id not in roll_ids:
            errors.append(
                f"photoSessions['{session.id}'].filmRollId '{session.film_roll_id}' no existe."
            )
        if session.frame_format_id is not None and session.frame_format_id not in format_ids:
            errors.append(
                f"photoSessions['{session.id}'].frameFormatId "
                f"'{session.frame_format_id}' no existe."
            )

    for exposure in dataset.exposures:
        if exposure.session_id not in session_ids:
            errors.append(
                f"exposures['{exposure.id}'].sessionId '{exposure.session_id}' no existe."
            )
        if exposure.lens_id is not None and exposure.lens_id not in lens_ids:
            errors.append(f"exposures['{exposure.id}'].lensId '{exposure.lens_id}' no existe.")

    for dev_session in dataset.dev_sessions:
        for roll_id in dev_session.film_roll_ids:
            if roll_id not in roll_ids:
                errors.append(
                    f"devSessions['{dev_session.id}'].filmRollIds referencia "
                    f"'{roll_id}' inexistente."
                )
        if dev_session.process_id not in process_ids:
            errors.append(
                f"devSessions['{dev_session.id}'].processId '{dev_session.process_id}' no existe."
            )
        if dev_session.formula_id not in formula_ids:
            errors.append(
                f"devSessions['{dev_session.id}'].formulaId '{dev_session.formula_id}' no existe."
            )


def _validate_critical_invariants(dataset: CameraStudioDataset, errors: list[str]) -> None:
    body_map = {item.id: item for item in dataset.camera_bodies}
    kit_map = {item.id: item for item in dataset.kits}
    roll_map = {item.id: item for item in dataset.film_rolls}
    session_map = {item.id: item for item in dataset.photo_sessions}
    dev_session_map = {item.id: item for item in dataset.dev_sessions}
    seq_by_pair = {(seq.prefix, seq.year): seq for seq in dataset.code_sequences}

    # INV-01: Formato de código y secuencias >= máximo emitido
    max_by_pair: dict[tuple[str, int], int] = {}
    for roll in dataset.film_rolls:
        match = _ROLL_CODE_PATTERN.fullmatch(roll.code)
        if match is None:
            errors.append(
                f"INV-01: el código '{roll.code}' de filmRolls['{roll.id}'] "
                "no cumple el formato '{PREFIJO}-{AÑO}-{NNN}'."
            )
            continue
        prefix = match.group(1)
        year = int(match.group(2))
        number = int(match.group(3))
        if number <= 0:
            errors.append(
                f"INV-01: el consecutivo en '{roll.code}' debe ser >= 1."
            )
            continue
        pair = (prefix, year)
        if number > max_by_pair.get(pair, 0):
            max_by_pair[pair] = number

    for (prefix, year), max_emitted in max_by_pair.items():
        seq = seq_by_pair.get((prefix, year))
        if seq is None:
            errors.append(
                f"INV-01: falta la secuencia en codeSequences para ('{prefix}', {year}) "
                f"con códigos emitidos hasta {max_emitted}."
            )
        elif seq.last_number < max_emitted:
            errors.append(
                f"INV-01: codeSequences['{seq.key}'].lastNumber ({seq.last_number}) "
                f"es menor que el máximo código emitido ({max_emitted})."
            )

    # INV-02: Coherencia 1:1 rollo <-> sesión y coherencia de estados
    assigned_roll_to_sessions: dict[str, list[str]] = {}
    for session in dataset.photo_sessions:
        body = body_map[session.body_id]
        if session.type != body.technology:
            errors.append(
                f"INV-06: photoSessions['{session.id}'].type ('{session.type.value}') "
                f"no coincide con la tecnología del cuerpo ('{body.technology.value}')."
            )

        # INV-06: Sesiones digitales sin filmRollId
        if session.type is BodyTechnology.DIGITAL:
            if session.film_roll_id is not None:
                errors.append(
                    f"INV-06: la sesión digital '{session.id}' no puede tener filmRollId."
                )
        else:
            if session.film_roll_id is None:
                errors.append(
                    f"INV-02: la sesión analógica '{session.id}' debe tener un filmRollId."
                )
            else:
                assigned_roll_to_sessions.setdefault(session.film_roll_id, []).append(session.id)
                linked_roll = roll_map[session.film_roll_id]
                if linked_roll.session_id != session.id:
                    errors.append(
                        f"INV-02: incoherencia 1:1 entre sesión '{session.id}' "
                        f"y filmRoll '{linked_roll.id}' (sessionId={linked_roll.session_id!r})."
                    )

    for roll_id, sids in assigned_roll_to_sessions.items():
        if len(sids) > 1:
            errors.append(
                f"INV-02: el rollo/placa '{roll_id}' está asignado a múltiples sesiones: {sids}."
            )

    for roll in dataset.film_rolls:
        if roll.status is FilmRollStatus.IN_STOCK:
            if roll.session_id is not None:
                errors.append(
                    f"INV-02: el rollo '{roll.code}' en estado 'En Stock' no puede tener sessionId."
                )
            if roll.dev_session_id is not None:
                errors.append(
                    f"INV-02: el rollo '{roll.code}' en estado 'En Stock' "
                    "no puede tener devSessionId."
                )
        elif roll.status is FilmRollStatus.LOADED:
            if roll.session_id is None:
                errors.append(
                    f"INV-02: el rollo '{roll.code}' en estado 'Cargado' exige sessionId."
                )
            else:
                session = session_map[roll.session_id]
                if session.film_roll_id != roll.id:
                    errors.append(
                        f"INV-02: filmRoll '{roll.code}' apunta a sesión '{session.id}' "
                        f"cuyo filmRollId es {session.film_roll_id!r}."
                    )
                if session.status is not SessionStatus.IN_PROGRESS:
                    errors.append(
                        f"INV-02: el rollo '{roll.code}' está 'Cargado' pero la sesión "
                        f"'{session.id}' tiene estado '{session.status.value}'."
                    )
        elif roll.status in (FilmRollStatus.EXPOSED, FilmRollStatus.DEVELOPED):
            if roll.session_id is None:
                errors.append(
                    f"INV-02: el rollo '{roll.code}' en estado '{roll.status.value}' "
                    "exige sessionId."
                )
            else:
                session = session_map[roll.session_id]
                if session.film_roll_id != roll.id:
                    errors.append(
                        f"INV-02: filmRoll '{roll.code}' apunta a sesión '{session.id}' "
                        f"cuyo filmRollId es {session.film_roll_id!r}."
                    )
                if session.status not in (SessionStatus.FINISHED, SessionStatus.ARCHIVED):
                    errors.append(
                        f"INV-02: el rollo '{roll.code}' está '{roll.status.value}' pero la sesión "
                        f"'{session.id}' tiene estado '{session.status.value}'."
                    )
        elif roll.status is FilmRollStatus.ARCHIVED and roll.session_id is not None:
            session = session_map[roll.session_id]
            if session.film_roll_id != roll.id:
                errors.append(
                    f"INV-02: filmRoll archivado '{roll.code}' apunta a sesión '{session.id}' "
                    f"cuyo filmRollId es {session.film_roll_id!r}."
                )

        if roll.dev_session_id is not None:
            dev_session = dev_session_map[roll.dev_session_id]
            if roll.id not in dev_session.film_roll_ids:
                errors.append(
                    f"INV-02: filmRoll '{roll.code}' referencia devSession '{dev_session.id}' "
                    "que no lo incluye en filmRollIds."
                )

    # INV-06: Ningún rollo perteneciente a sesión digital en devSessions
    for dev_session in dataset.dev_sessions:
        for roll_id in dev_session.film_roll_ids:
            roll = roll_map[roll_id]
            if roll.session_id is not None:
                session = session_map[roll.session_id]
                if session.type is BodyTechnology.DIGITAL:
                    errors.append(
                        f"INV-06: devSessions['{dev_session.id}'] incluye el rollo '{roll.code}' "
                        f"vinculado a una sesión digital ('{session.id}')."
                    )

    # INV-03: Placa/Chasis con expectedExposures == 1 y <= 1 exposición Activa
    active_exposures_by_session: dict[str, int] = {}
    for exposure in dataset.exposures:
        if exposure.status is ExposureStatus.ACTIVE:
            active_exposures_by_session[exposure.session_id] = (
                active_exposures_by_session.get(exposure.session_id, 0) + 1
            )

    for roll in dataset.film_rolls:
        if roll.modality is FilmModality.SHEET_HOLDER:
            if roll.expected_exposures != 1:
                errors.append(
                    f"INV-03: la placa/chasis '{roll.code}' debe tener expectedExposures == 1 "
                    f"(recibido: {roll.expected_exposures})."
                )
            if roll.session_id is not None:
                active_count = active_exposures_by_session.get(roll.session_id, 0)
                if active_count > 1:
                    errors.append(
                        f"INV-03: la placa/chasis '{roll.code}' (sesión '{roll.session_id}') "
                        f"tiene {active_count} exposiciones activas (máximo permitido: 1)."
                    )

    # INV-04: Validación estricta de Kits (monturas, lente fijo, accesorios)
    for kit in dataset.kits:
        kit_input = KitInput(
            name=kit.name,
            body_id=kit.body_id,
            default_lens_id=kit.default_lens_id,
            additional_lens_ids=kit.additional_lens_ids,
            accessory_ids=kit.accessory_ids,
            notes=kit.notes,
        )
        try:
            validate_kit_composition(
                kit_input,
                dataset.camera_bodies,
                dataset.lenses,
                dataset.accessories,
                require_active_entities=False,
            )
        except DomainError as exc:
            errors.append(f"INV-04: kit '{kit.name}' ('{kit.id}') inválido: {exc.message}")

    # INV-05: Lentes de exposición pertenecen al Kit (o None si cuerpo de lente fijo)
    for exposure in dataset.exposures:
        session = session_map[exposure.session_id]
        kit = kit_map[session.kit_id]
        body = body_map[session.body_id]
        if body.interchangeable_lens:
            allowed_lens_ids = set(get_kit_lens_ids(kit))
            if exposure.lens_id is None:
                errors.append(
                    f"INV-05: la exposición '{exposure.id}' (sesión '{session.id}') "
                    "requiere un lensId del kit para un cuerpo de lentes intercambiables."
                )
            elif exposure.lens_id not in allowed_lens_ids:
                errors.append(
                    f"INV-05: el lente '{exposure.lens_id}' usado en la exposición "
                    f"'{exposure.id}' no pertenece al kit '{kit.name}' ('{kit.id}')."
                )
        elif exposure.lens_id is not None:
            errors.append(
                f"INV-05: la exposición '{exposure.id}' en cuerpo de lente fijo "
                f"'{body.brand} {body.model}' no puede especificar lensId."
            )
