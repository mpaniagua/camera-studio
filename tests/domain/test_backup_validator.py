"""Pruebas exhaustivas de serialización y validación de respaldos JSON (INV-09).

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-044.1), INV-09, NFR-007, NFR-009
"""

from __future__ import annotations

import json
from typing import Any

from camera_studio.domain.backup_validator import (
    create_backup_file,
    parse_and_validate_backup_json,
    serialize_backup_file,
)
from camera_studio.domain.types import (
    BACKUP_APP_NAME,
    BACKUP_SCHEMA_VERSION,
    Accessory,
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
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
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

NOW_ISO = "2026-12-28T20:10:22.000Z"


def _build_full_dataset() -> CameraStudioDataset:
    """Construye un dataset válido con las 16 colecciones y casos límite."""
    fmt_35 = NegativeFormat(
        id="fmt-35",
        name="35mm",
        category=FormatCategory.MM35,
        code_prefix="35",
        dimensions="24×36 mm",
        standard_capacity=36,
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    fmt_4x5 = NegativeFormat(
        id="fmt-4x5",
        name="4×5 pulgadas",
        category=FormatCategory.LARGE_FORMAT,
        code_prefix="4X5",
        dimensions="4×5 in",
        standard_capacity=1,
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    fmt_dig = NegativeFormat(
        id="fmt-dig",
        name="Full Frame Digital",
        category=FormatCategory.DIGITAL,
        code_prefix=None,
        dimensions="24×36 mm",
        standard_capacity=None,
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    mount_f = LensMount(
        id="mnt-f",
        name="Nikon F",
        notes="Montura bayoneta F",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    mount_m = LensMount(
        id="mnt-m",
        name="Leica M",
        notes="Montura telemétrica M",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    mount_lf = LensMount(
        id="mnt-lf",
        name="Linhof Technika",
        notes="Tablero gran formato",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    acc_type = AccessoryType(
        id="at-filter",
        name="Filtro",
        description="Filtros ópticos roscados",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    mfg = FilmManufacturer(
        id="mfg-ilford",
        name="Ilford",
        country_or_notes="Reino Unido",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    proc_bn = DevProcess(
        id="proc-bn",
        name="B&N",
        description="Blanco y negro tradicional",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    stock_hp5 = FilmStock(
        id="stk-hp5",
        name="HP5 Plus 400",
        manufacturer_id="mfg-ilford",
        nominal_iso=400,
        recommended_process_id="proc-bn",
        available_categories=(
            AnalogFormatCategory.MM35,
            AnalogFormatCategory.MEDIUM_120,
            AnalogFormatCategory.LARGE_FORMAT,
        ),
        notes="Película pancromática versátil",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    agitation = AgitationConfig(
        initial_seconds=30,
        interval_seconds=60,
        duration_seconds=10,
    )
    formula = DevFormula(
        id="form-d76",
        name="D-76 1+1",
        process_id="proc-bn",
        preparation_notes="Agitar suavemente",
        base_dilution="1+1",
        target_temp_c=20.0,
        steps=(
            FormulaStep(
                id="fstep-1",
                order=1,
                name="Revelador",
                duration_seconds=660,
                agitation_notes="30s iniciales y 10s cada minuto",
                agitation_config=agitation,
            ),
        ),
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    body_fm2 = CameraBody(
        id="body-fm2",
        brand="Nikon",
        model="FM2n",
        nickname="La mecánica",
        serial_number="SN-1001",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("fmt-35",),
        interchangeable_lens=True,
        mount_id="mnt-f",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    body_lf = CameraBody(
        id="body-lf",
        brand="Chamonix",
        model="45F-2",
        nickname="Gran Formato",
        serial_number="SN-4X5",
        camera_type=CameraType.LARGE_FORMAT,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("fmt-4x5",),
        interchangeable_lens=True,
        mount_id="mnt-lf",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    body_fixed = CameraBody(
        id="body-fixed",
        brand="Ricoh",
        model="GR III",
        nickname="Bolsillo digital",
        serial_number="SN-DIG",
        camera_type=CameraType.POINT_AND_SHOOT,
        technology=BodyTechnology.DIGITAL,
        compatible_format_ids=("fmt-dig",),
        interchangeable_lens=False,
        mount_id=None,
        fixed_lens=FixedLensSpec(focal_length_mm=28.0, max_aperture=2.8),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    body_archived = CameraBody(
        id="body-arch",
        brand="Pentax",
        model="K1000",
        nickname="Retirada",
        serial_number="SN-OLD",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("fmt-35",),
        interchangeable_lens=True,
        mount_id="mnt-f",
        fixed_lens=None,
        notes="Cuerpo archivado para preservar historial",
        status=RecordStatus.ARCHIVED,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    lens_50 = Lens(
        id="lens-50",
        brand="Nikon",
        model="50mm f/1.4 AI-S",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id="mnt-f",
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    lens_35 = Lens(
        id="lens-35",
        brand="Nikon",
        model="35mm f/2 AI-S",
        focal_length_min_mm=35.0,
        focal_length_max_mm=35.0,
        max_aperture=2.0,
        min_aperture=22.0,
        mount_id="mnt-f",
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    lens_m = Lens(
        id="lens-m",
        brand="Leica",
        model="Summicron 50mm",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=2.0,
        min_aperture=16.0,
        mount_id="mnt-m",
        focus_type=FocusType.MF,
        filter_diameter_mm=39.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    lens_lf = Lens(
        id="lens-lf",
        brand="Rodenstock",
        model="Sironar-N 150mm",
        focal_length_min_mm=150.0,
        focal_length_max_mm=150.0,
        max_aperture=5.6,
        min_aperture=64.0,
        mount_id="mnt-lf",
        focus_type=FocusType.MF,
        filter_diameter_mm=49.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    acc_yellow = Accessory(
        id="acc-yellow",
        name="Filtro Amarillo #8",
        accessory_type_id="at-filter",
        compatible_body_ids=("body-fm2",),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    kit_fm2 = Kit(
        id="kit-fm2",
        name="Calle 35mm",
        body_id="body-fm2",
        default_lens_id="lens-50",
        additional_lens_ids=("lens-35",),
        accessory_ids=("acc-yellow",),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    kit_lf = Kit(
        id="kit-lf",
        name="Arquitectura 4×5",
        body_id="body-lf",
        default_lens_id="lens-lf",
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    kit_dig = Kit(
        id="kit-dig",
        name="Digital Diario",
        body_id="body-fixed",
        default_lens_id=None,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    seq_35 = CodeSequence(key="35:2026", prefix="35", year=2026, last_number=1)
    seq_4x5 = CodeSequence(key="4X5:2026", prefix="4X5", year=2026, last_number=1)

    roll_35 = FilmRoll(
        id="roll-35-1",
        code="35-2026-001",
        film_stock_id="stk-hp5",
        format_id="fmt-35",
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=400,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id="sess-35",
        dev_session_id="dev-1",
        archive_reason="",
        notes="Rollo callejero",
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    sheet_4x5 = FilmRoll(
        id="roll-4x5-1",
        code="4X5-2026-001",
        film_stock_id="stk-hp5",
        format_id="fmt-4x5",
        format_category=AnalogFormatCategory.LARGE_FORMAT,
        modality=FilmModality.SHEET_HOLDER,
        expected_exposures=1,
        planned_effective_iso=400,
        holder_label="Chasis #1 - Cara A",
        status=FilmRollStatus.LOADED,
        session_id="sess-4x5",
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    sess_35 = PhotoSession(
        id="sess-35",
        title="Centro Histórico",
        type=BodyTechnology.ANALOG,
        kit_id="kit-fm2",
        body_id="body-fm2",
        film_roll_id="roll-35-1",
        frame_format_id="fmt-35",
        location="Ciudad",
        notes="",
        status=SessionStatus.FINISHED,
        started_at=NOW_ISO,
        finished_at=NOW_ISO,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    sess_4x5 = PhotoSession(
        id="sess-4x5",
        title="Fachada Sur",
        type=BodyTechnology.ANALOG,
        kit_id="kit-lf",
        body_id="body-lf",
        film_roll_id="roll-4x5-1",
        frame_format_id="fmt-4x5",
        location="Estudio",
        notes="",
        status=SessionStatus.IN_PROGRESS,
        started_at=NOW_ISO,
        finished_at=None,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    sess_dig = PhotoSession(
        id="sess-dig",
        title="Pruebas Luz",
        type=BodyTechnology.DIGITAL,
        kit_id="kit-dig",
        body_id="body-fixed",
        film_roll_id=None,
        frame_format_id="fmt-dig",
        location="Parque",
        notes="",
        status=SessionStatus.IN_PROGRESS,
        started_at=NOW_ISO,
        finished_at=None,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    exp_35_active = Exposure(
        id="exp-1",
        session_id="sess-35",
        frame_number=1,
        taken_at=NOW_ISO,
        lens_id="lens-50",
        effective_iso=400,
        shutter_speed="1/250",
        aperture="f/8",
        exposure_compensation="0",
        filter="Amarillo #8",
        notes="",
        status=ExposureStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    exp_35_annulled = Exposure(
        id="exp-2",
        session_id="sess-35",
        frame_number=2,
        taken_at=NOW_ISO,
        lens_id="lens-35",
        effective_iso=400,
        shutter_speed="1/125",
        aperture="f/5.6",
        exposure_compensation="+1",
        filter="",
        notes="Tapa puesta",
        status=ExposureStatus.ANNULLED,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    exp_4x5_annulled = Exposure(
        id="exp-3",
        session_id="sess-4x5",
        frame_number=1,
        taken_at=NOW_ISO,
        lens_id="lens-lf",
        effective_iso=400,
        shutter_speed="1/15",
        aperture="f/22",
        exposure_compensation="0",
        filter="",
        notes="Obturador mal cerrado",
        status=ExposureStatus.ANNULLED,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    exp_4x5_active = Exposure(
        id="exp-4",
        session_id="sess-4x5",
        frame_number=2,
        taken_at=NOW_ISO,
        lens_id="lens-lf",
        effective_iso=400,
        shutter_speed="1/8",
        aperture="f/32",
        exposure_compensation="0",
        filter="",
        notes="Toma válida",
        status=ExposureStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )
    exp_dig = Exposure(
        id="exp-5",
        session_id="sess-dig",
        frame_number=1,
        taken_at=NOW_ISO,
        lens_id=None,
        effective_iso=200,
        shutter_speed="1/500",
        aperture="f/5.6",
        exposure_compensation="-0.3",
        filter="",
        notes="",
        status=ExposureStatus.ACTIVE,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    dev_session = DevSession(
        id="dev-1",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.IN_PROGRESS,
        film_roll_ids=("roll-35-1",),
        process_id="proc-bn",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="Preparado al momento",
        cross_process_confirmed=False,
        steps=(
            DevSessionStep(
                id="dstep-1",
                order=1,
                name="Revelador",
                planned_duration_seconds=660,
                actual_duration_ms=45_000,
                agitation_notes="10s cada minuto",
                agitation_config=agitation,
                status=DevStepStatus.IN_PROGRESS,
            ),
        ),
        timer_state=DevTimerState(
            active_step_index=0,
            segment_started_at_ms=1_700_000_000_000,
            accumulated_before_segment_ms=45_000,
            last_updated_at_ms=1_700_000_045_000,
        ),
        result_notes="",
        started_at=NOW_ISO,
        completed_at=None,
        created_at=NOW_ISO,
        updated_at=NOW_ISO,
    )

    return CameraStudioDataset(
        negative_formats=(fmt_35, fmt_4x5, fmt_dig),
        lens_mounts=(mount_f, mount_m, mount_lf),
        accessory_types=(acc_type,),
        film_manufacturers=(mfg,),
        film_stocks=(stock_hp5,),
        dev_processes=(proc_bn,),
        dev_formulas=(formula,),
        camera_bodies=(body_fm2, body_lf, body_fixed, body_archived),
        lenses=(lens_50, lens_35, lens_m, lens_lf),
        accessories=(acc_yellow,),
        kits=(kit_fm2, kit_lf, kit_dig),
        code_sequences=(seq_35, seq_4x5),
        film_rolls=(roll_35, sheet_4x5),
        photo_sessions=(sess_35, sess_4x5, sess_dig),
        exposures=(exp_35_active, exp_35_annulled, exp_4x5_annulled, exp_4x5_active, exp_dig),
        dev_sessions=(dev_session,),
    )


def _export_dict(dataset: CameraStudioDataset | None = None) -> dict[str, Any]:
    ds = dataset if dataset is not None else _build_full_dataset()
    raw = serialize_backup_file(create_backup_file(ds, NOW_ISO))
    parsed: dict[str, Any] = json.loads(raw)
    return parsed


# ============================================================================
# Round-trip completo (AC-042.1, AC-043.1, INV-09, NFR-009)
# ============================================================================


def test_round_trip_full_dataset_preserves_all_16_collections() -> None:
    dataset = _build_full_dataset()
    backup = create_backup_file(dataset, NOW_ISO)

    assert backup.schema_version == BACKUP_SCHEMA_VERSION
    assert backup.app_name == BACKUP_APP_NAME
    assert backup.exported_at == NOW_ISO

    raw_json = serialize_backup_file(backup)
    payload = json.loads(raw_json)
    assert payload["schemaVersion"] == 1
    assert payload["appName"] == "Camera Studio"
    assert payload["exportedAt"] == NOW_ISO
    assert set(payload["data"].keys()) == {
        "negativeFormats",
        "lensMounts",
        "accessoryTypes",
        "filmManufacturers",
        "filmStocks",
        "devProcesses",
        "devFormulas",
        "cameraBodies",
        "lenses",
        "accessories",
        "kits",
        "codeSequences",
        "filmRolls",
        "photoSessions",
        "exposures",
        "devSessions",
    }

    # Verifica preservación de UTF-8 sin escape ASCII
    assert "Analógica" in raw_json
    assert "Arquitectura 4×5" in raw_json

    result = parse_and_validate_backup_json(raw_json)
    assert result.valid is True
    assert result.errors == ()
    assert result.backup == backup
    assert result.summary is not None
    assert result.summary.schema_version == 1
    assert result.summary.exported_at == NOW_ISO
    assert result.summary.counts["camera_bodies"] == 4
    assert result.summary.counts["exposures"] == 5
    assert result.summary.counts["code_sequences"] == 2
    assert result.summary.total_records == sum(result.summary.counts.values())


# ============================================================================
# Validaciones estructurales de raíz y sintaxis
# ============================================================================


def test_rejects_corrupt_json_and_non_object_root() -> None:
    for bad in ("{not valid json", "[]", '"hola"', "123", "null"):
        result = parse_and_validate_backup_json(bad)
        assert result.valid is False
        assert result.backup is None
        assert result.summary is None
        assert len(result.errors) >= 1


def test_rejects_unsupported_schema_version_and_wrong_app_name() -> None:
    payload = _export_dict()
    payload["schemaVersion"] = 2
    payload["appName"] = "Other App"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("appName" in err for err in result.errors)
    assert any("schemaVersion" in err for err in result.errors)


def test_rejects_bool_as_schema_version() -> None:
    payload = _export_dict()
    payload["schemaVersion"] = True

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("schemaVersion" in err for err in result.errors)


def test_rejects_missing_or_invalid_exported_at_and_collections() -> None:
    payload = _export_dict()
    payload["exportedAt"] = "2026-12-28T20:10:22"  # sin zona horaria
    del payload["data"]["devSessions"]

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("exportedAt" in err for err in result.errors)
    assert any("devSessions" in err for err in result.errors)


# ============================================================================
# Integridad referencial y unicidad (AC-044.1)
# ============================================================================


def test_rejects_broken_exposure_lens_reference() -> None:
    payload = _export_dict()
    payload["data"]["exposures"][0]["lensId"] = "lens-inexistente"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("lens-inexistente" in err for err in result.errors)


def test_rejects_duplicate_film_roll_code() -> None:
    payload = _export_dict()
    payload["data"]["filmRolls"][1]["code"] = payload["data"]["filmRolls"][0]["code"]

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("código de rollo/placa duplicado" in err for err in result.errors)


def test_rejects_duplicate_frame_number_in_same_session() -> None:
    payload = _export_dict()
    payload["data"]["exposures"][1]["frameNumber"] = 1

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("número de fotograma 1 duplicado" in err for err in result.errors)


def test_rejects_duplicate_entity_id_and_sequence_key() -> None:
    payload = _export_dict()
    payload["data"]["lensMounts"][1]["id"] = payload["data"]["lensMounts"][0]["id"]
    payload["data"]["codeSequences"][1]["key"] = payload["data"]["codeSequences"][0]["key"]

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("lensMounts: identificador duplicado" in err for err in result.errors)
    assert any("codeSequences: clave duplicada" in err for err in result.errors)


# ============================================================================
# Invariantes críticos INV-01..INV-06
# ============================================================================


def test_inv01_rejects_sequence_lower_than_emitted_code() -> None:
    payload = _export_dict()
    payload["data"]["codeSequences"][0]["lastNumber"] = 0

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-01" in err for err in result.errors)


def test_inv01_rejects_malformed_roll_code() -> None:
    payload = _export_dict()
    payload["data"]["filmRolls"][0]["code"] = "BAD_CODE"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-01" in err for err in result.errors)


def test_inv02_rejects_inconsistent_roll_session_state() -> None:
    payload = _export_dict()
    # roll_35 está EXPOSED pero cambiamos su sesión a IN_PROGRESS
    payload["data"]["photoSessions"][0]["status"] = SessionStatus.IN_PROGRESS.value

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-02" in err for err in result.errors)


def test_inv03_rejects_two_active_exposures_in_large_format() -> None:
    payload = _export_dict()
    # exp-3 pertenece a sess-4x5 (Placa/Chasis); la activamos junto a exp-4
    for exp in payload["data"]["exposures"]:
        if exp["id"] == "exp-3":
            exp["status"] = ExposureStatus.ACTIVE.value

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-03" in err for err in result.errors)


def test_inv03_rejects_sheet_holder_with_expected_exposures_not_one() -> None:
    payload = _export_dict()
    payload["data"]["filmRolls"][1]["expectedExposures"] = 2

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-03" in err for err in result.errors)


def test_inv04_rejects_kit_with_incompatible_lens_mount() -> None:
    payload = _export_dict()
    # kit-fm2 tiene cuerpo Nikon F; asignamos lente Leica M
    payload["data"]["kits"][0]["defaultLensId"] = "lens-m"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-04" in err for err in result.errors)


def test_inv05_rejects_exposure_lens_outside_kit() -> None:
    payload = _export_dict()
    # lens-m existe en lentes, pero no pertenece a kit-fm2
    payload["data"]["exposures"][0]["lensId"] = "lens-m"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-05" in err for err in result.errors)


def test_inv05_rejects_fixed_lens_exposure_with_lens_id() -> None:
    payload = _export_dict()
    for exp in payload["data"]["exposures"]:
        if exp["id"] == "exp-5":
            exp["lensId"] = "lens-50"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-05" in err for err in result.errors)


def test_inv06_rejects_digital_session_with_film_roll_id() -> None:
    payload = _export_dict()
    payload["data"]["photoSessions"][2]["filmRollId"] = "roll-35-1"

    result = parse_and_validate_backup_json(json.dumps(payload))
    assert result.valid is False
    assert any("INV-06" in err for err in result.errors)
