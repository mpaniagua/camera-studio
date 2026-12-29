"""Pruebas de integración para los casos de uso de respaldo y restauración JSON.

Valida exportación completa, inspección sin efectos secundarios, confirmación
explícita obligatoria, rechazo atómico de respaldos corruptos o con referencias
rotas y preservación de secuencias ``INV-01`` sobre SQLite real.

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007
"""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

from camera_studio.application.backup_use_cases import (
    export_backup_use_case,
    inspect_backup_json_use_case,
    restore_backup_use_case,
)
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.errors import BackupValidationError, ValidationError
from camera_studio.domain.roll_code import allocate_next_roll_code
from camera_studio.domain.types import (
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FocusType,
    FormatCategory,
    Kit,
    Lens,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.ports import WriteBatch


def _build_deps(sqlite_url: str) -> AppDependencies:
    deps = create_runtime_dependencies(sqlite_url, enable_cache=True)
    initialize_application_storage(deps)
    return deps


def _populate_rich_dataset(deps: AppDependencies, now_iso: str) -> CameraStudioDataset:
    """Agrega equipo, kit, rollos, sesión, exposiciones (activa/anulada) y secuencias."""
    seed = deps.repository.load_dataset()

    fmt_35 = next(f for f in seed.negative_formats if f.category is FormatCategory.MM35)
    mount = seed.lens_mounts[0]
    stock = seed.film_stocks[0]

    body = CameraBody(
        id="body-fm2",
        brand="Nikon",
        model="FM2",
        nickname="Clásica",
        serial_number="N123456",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=(fmt_35.id,),
        interchangeable_lens=True,
        mount_id=mount.id,
        fixed_lens=None,
        notes="Cuerpo principal",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    archived_body = CameraBody(
        id="body-archived",
        brand="Canon",
        model="AE-1",
        nickname="Guardada",
        serial_number="C987654",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=(fmt_35.id,),
        interchangeable_lens=True,
        mount_id=mount.id,
        fixed_lens=None,
        notes="Archivada para histórico",
        status=RecordStatus.ARCHIVED,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens = Lens(
        id="lens-50",
        brand="Nikon",
        model="50mm f/1.4",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id=mount.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit = Kit(
        id="kit-street",
        name="Calle 35mm",
        body_id=body.id,
        default_lens_id=lens.id,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    seq = CodeSequence(
        key="35:2026",
        prefix="35",
        year=2026,
        last_number=7,
    )
    roll_loaded = FilmRoll(
        id="roll-007",
        code="35-2026-007",
        film_stock_id=stock.id,
        format_id=fmt_35.id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=stock.nominal_iso,
        holder_label="",
        status=FilmRollStatus.LOADED,
        session_id="sess-1",
        dev_session_id=None,
        archive_reason="",
        notes="Rollo activo",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_archived = FilmRoll(
        id="roll-006",
        code="35-2026-006",
        film_stock_id=stock.id,
        format_id=fmt_35.id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=stock.nominal_iso,
        holder_label="",
        status=FilmRollStatus.ARCHIVED,
        session_id=None,
        dev_session_id=None,
        archive_reason="Dañado en carga",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )
    session = PhotoSession(
        id="sess-1",
        title="Paseo nocturno",
        type=BodyTechnology.ANALOG,
        kit_id=kit.id,
        body_id=body.id,
        film_roll_id=roll_loaded.id,
        frame_format_id=fmt_35.id,
        location="Centro",
        notes="",
        status=SessionStatus.IN_PROGRESS,
        started_at=now_iso,
        finished_at=None,
        created_at=now_iso,
        updated_at=now_iso,
    )
    exp_active = Exposure(
        id="exp-1",
        session_id=session.id,
        frame_number=1,
        taken_at=now_iso,
        lens_id=lens.id,
        effective_iso=stock.nominal_iso,
        shutter_speed="1/250",
        aperture="f/2.8",
        exposure_compensation="0",
        filter="",
        notes="Toma válida",
        status=ExposureStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    exp_annulled = Exposure(
        id="exp-2",
        session_id=session.id,
        frame_number=2,
        taken_at=now_iso,
        lens_id=lens.id,
        effective_iso=stock.nominal_iso,
        shutter_speed="1/60",
        aperture="f/4",
        exposure_compensation="0",
        filter="",
        notes="Tapa puesta",
        status=ExposureStatus.ANNULLED,
        created_at=now_iso,
        updated_at=now_iso,
    )

    deps.repository.commit_batch(
        WriteBatch(
            camera_bodies=(body, archived_body),
            lenses=(lens,),
            kits=(kit,),
            code_sequences=(seq,),
            film_rolls=(roll_loaded, roll_archived),
            photo_sessions=(session,),
            exposures=(exp_active, exp_annulled),
        )
    )
    return deps.repository.load_dataset()


def test_export_backup_includes_archived_annulled_and_code_sequences(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Exporta todo el dataset incluyendo archivados, anulados y codeSequences (AC-042.1)."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        _populate_rich_dataset(deps, fixed_now_iso)

        raw_json = export_backup_use_case(deps)
        payload = json.loads(raw_json)

        assert payload["schemaVersion"] == 1
        assert payload["appName"] == "Camera Studio"
        assert isinstance(payload["exportedAt"], str)

        data = payload["data"]
        body_statuses = {item["id"]: item["status"] for item in data["cameraBodies"]}
        assert body_statuses["body-fm2"] == RecordStatus.ACTIVE.value
        assert body_statuses["body-archived"] == RecordStatus.ARCHIVED.value

        roll_statuses = {item["id"]: item["status"] for item in data["filmRolls"]}
        assert roll_statuses["roll-007"] == FilmRollStatus.LOADED.value
        assert roll_statuses["roll-006"] == FilmRollStatus.ARCHIVED.value

        exposure_statuses = {item["id"]: item["status"] for item in data["exposures"]}
        assert exposure_statuses["exp-1"] == ExposureStatus.ACTIVE.value
        assert exposure_statuses["exp-2"] == ExposureStatus.ANNULLED.value

        sequences = {item["key"]: item["lastNumber"] for item in data["codeSequences"]}
        assert sequences == {"35:2026": 7}
    finally:
        deps.repository.close()


def test_inspect_backup_json_validates_without_side_effects(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Inspecciona respaldos válidos e inválidos sin leer ni tocar SQLite."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        dataset = _populate_rich_dataset(deps, fixed_now_iso)
        raw_json = export_backup_use_case(deps)
    finally:
        deps.repository.close()

    valid_result = inspect_backup_json_use_case(raw_json)
    assert valid_result.valid is True
    assert valid_result.errors == ()
    assert valid_result.summary is not None
    assert valid_result.summary.counts["film_rolls"] == len(dataset.film_rolls)
    assert valid_result.summary.counts["code_sequences"] == 1
    assert valid_result.backup is not None

    invalid_result = inspect_backup_json_use_case("{json roto")
    assert invalid_result.valid is False
    assert invalid_result.summary is None
    assert invalid_result.backup is None
    assert len(invalid_result.errors) >= 1


def test_restore_backup_requires_explicit_confirmation(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Rechaza restaurar con confirm=False dejando la base intacta (AC-043.2)."""
    source_deps = _build_deps(tmp_sqlite_url)
    try:
        _populate_rich_dataset(source_deps, fixed_now_iso)
        backup_json = export_backup_use_case(source_deps)
    finally:
        source_deps.repository.close()

    target_url = f"{tmp_sqlite_url}_target"
    target_deps = _build_deps(target_url)
    try:
        before = target_deps.repository.load_dataset()

        with pytest.raises(ValidationError, match="confirmar"):
            restore_backup_use_case(target_deps, backup_json, confirm=False)

        after = target_deps.repository.load_dataset()
        assert after == before
        assert after.film_rolls == ()
        assert after.code_sequences == ()
    finally:
        target_deps.repository.close()


def test_restore_backup_rejects_corrupt_json_and_broken_reference(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Lanza BackupValidationError ante JSON corrupto o FK rota sin alterar SQLite (AC-044.1)."""
    deps = _build_deps(tmp_sqlite_url)
    try:
        original = _populate_rich_dataset(deps, fixed_now_iso)
        valid_json = export_backup_use_case(deps)

        with pytest.raises(BackupValidationError) as corrupt_exc:
            restore_backup_use_case(deps, "{not valid json", confirm=True)
        assert len(corrupt_exc.value.validation_errors) >= 1
        assert deps.repository.load_dataset() == original

        payload = json.loads(valid_json)
        payload["data"]["filmRolls"][0]["filmStockId"] = "stock-inexistente"
        broken_fk_json = json.dumps(payload)

        with pytest.raises(BackupValidationError) as fk_exc:
            restore_backup_use_case(deps, broken_fk_json, confirm=True)
        assert len(fk_exc.value.validation_errors) >= 1
        assert deps.repository.load_dataset() == original

        wrong_version_payload = json.loads(valid_json)
        wrong_version_payload["schemaVersion"] = 999
        wrong_version_json = json.dumps(wrong_version_payload)

        with pytest.raises(BackupValidationError):
            restore_backup_use_case(deps, wrong_version_json, confirm=True)
        assert deps.repository.load_dataset() == original
    finally:
        deps.repository.close()


def test_restore_backup_replaces_data_atomically_and_preserves_sequences(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Restaura atómicamente y preserva el consecutivo INV-01 para nuevos rollos (AC-043.1)."""
    source_deps = _build_deps(tmp_sqlite_url)
    try:
        expected_dataset = _populate_rich_dataset(source_deps, fixed_now_iso)
        backup_json = export_backup_use_case(source_deps)
    finally:
        source_deps.repository.close()

    target_deps = _build_deps(f"{tmp_sqlite_url}_restore")
    try:
        seed = target_deps.repository.load_dataset()
        extra_mount = replace(
            seed.lens_mounts[0],
            id="mnt-extra-to-wipe",
            name="Montura Temporal",
            created_at=fixed_now_iso,
            updated_at=fixed_now_iso,
        )
        target_deps.repository.commit_batch(WriteBatch(lens_mounts=(extra_mount,)))

        summary = restore_backup_use_case(target_deps, backup_json, confirm=True)
        restored = target_deps.repository.load_dataset()

        assert summary.schema_version == 1
        assert summary.counts["film_rolls"] == len(expected_dataset.film_rolls)
        assert summary.counts["exposures"] == len(expected_dataset.exposures)
        assert summary.counts["code_sequences"] == 1
        assert summary.total_records == sum(summary.counts.values())

        assert all(m.id != "mnt-extra-to-wipe" for m in restored.lens_mounts)
        assert {r.code for r in restored.film_rolls} == {"35-2026-006", "35-2026-007"}
        assert {e.status for e in restored.exposures} == {
            ExposureStatus.ACTIVE,
            ExposureStatus.ANNULLED,
        }

        next_code, next_seq = allocate_next_roll_code("35", 2026, restored.code_sequences)
        assert next_code == "35-2026-008"
        assert next_seq.last_number == 8
    finally:
        target_deps.repository.close()
