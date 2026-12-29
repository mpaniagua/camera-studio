"""Pruebas de esquema y restricciones SQLite para los 24 modelos ORM.

See: REQ-001, REQ-012, REQ-020, NFR-002, NFR-005
"""

from __future__ import annotations

import pytest
from sqlalchemy import Engine, insert, inspect, select, text
from sqlalchemy.exc import IntegrityError

from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.models import (
    Base,
    CameraBodyRow,
    CodeSequenceRow,
    DevFormulaRow,
    DevFormulaStepRow,
    DevProcessRow,
    DevSessionRow,
    DevSessionStepRow,
    ExposureRow,
    FilmManufacturerRow,
    FilmRollRow,
    FilmStockRow,
    KitRow,
    LensMountRow,
    LensRow,
    NegativeFormatRow,
    PhotoSessionRow,
    init_database,
)

EXPECTED_TABLES: frozenset[str] = frozenset(
    {
        "app_meta",
        "negative_formats",
        "lens_mounts",
        "accessory_types",
        "film_manufacturers",
        "dev_processes",
        "film_stocks",
        "dev_formulas",
        "dev_formula_steps",
        "camera_bodies",
        "camera_body_formats",
        "lenses",
        "accessories",
        "accessory_compatible_bodies",
        "kits",
        "kit_additional_lenses",
        "kit_accessories",
        "code_sequences",
        "film_rolls",
        "photo_sessions",
        "exposures",
        "dev_sessions",
        "dev_session_rolls",
        "dev_session_steps",
    }
)

NOW_ISO = "2026-12-29T20:00:00.000Z"


def _make_initialized_engine() -> Engine:
    engine = create_sqlite_engine("sqlite:///:memory:")
    init_database(engine)
    return engine


def _seed_minimal_prereqs(engine: Engine) -> None:
    """Inserta registros padre mínimos para probar FKs, UNIQUE, CHECK y ciclos."""
    with engine.begin() as conn:
        conn.execute(
            insert(NegativeFormatRow),
            {
                "id": "fmt-35",
                "name": "35mm Full Frame",
                "category": "35mm",
                "code_prefix": "35",
                "dimensions": "24×36",
                "standard_capacity": 36,
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(LensMountRow),
            {
                "id": "mnt-nikon-f",
                "name": "Nikon F",
                "notes": "",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(FilmManufacturerRow),
            {
                "id": "mfr-kodak",
                "name": "Kodak",
                "country_or_notes": "USA",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(DevProcessRow),
            {
                "id": "proc-bw",
                "name": "B&N",
                "description": "Blanco y negro",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(FilmStockRow),
            {
                "id": "stk-trix",
                "name": "Tri-X 400",
                "manufacturer_id": "mfr-kodak",
                "nominal_iso": 400,
                "recommended_process_id": "proc-bw",
                "available_categories_json": '["35mm"]',
                "notes": "",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(DevFormulaRow),
            {
                "id": "frm-d76",
                "name": "D-76",
                "process_id": "proc-bw",
                "preparation_notes": "",
                "base_dilution": "1+1",
                "target_temp_c": 20.0,
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(CameraBodyRow),
            {
                "id": "body-fm2",
                "brand": "Nikon",
                "model": "FM2n",
                "nickname": "",
                "serial_number": "",
                "camera_type": "SLR",
                "technology": "Analógica",
                "interchangeable_lens": True,
                "mount_id": "mnt-nikon-f",
                "fixed_lens_focal_length_mm": None,
                "fixed_lens_max_aperture": None,
                "notes": "",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(LensRow),
            {
                "id": "lens-50",
                "brand": "Nikon",
                "model": "50mm f/1.4",
                "focal_length_min_mm": 50.0,
                "focal_length_max_mm": 50.0,
                "max_aperture": 1.4,
                "min_aperture": 16.0,
                "mount_id": "mnt-nikon-f",
                "focus_type": "MF",
                "filter_diameter_mm": 52.0,
                "notes": "",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )
        conn.execute(
            insert(KitRow),
            {
                "id": "kit-fm2-50",
                "name": "FM2n + 50mm",
                "body_id": "body-fm2",
                "default_lens_id": "lens-50",
                "notes": "",
                "status": "Activo",
                "created_at": NOW_ISO,
                "updated_at": NOW_ISO,
            },
        )


def test_init_database_creates_all_24_tables() -> None:
    """Verifica que init_database cree exactamente las 24 tablas esperadas.

    See: REQ-001, NFR-002, NFR-005
    """
    engine = _make_initialized_engine()
    try:
        table_names = set(inspect(engine).get_table_names())
        assert len(Base.metadata.tables) == 24
        assert table_names == EXPECTED_TABLES
        # Llamada idempotente
        init_database(engine)
        assert set(inspect(engine).get_table_names()) == EXPECTED_TABLES
    finally:
        engine.dispose()


def test_unique_constraints_enforced() -> None:
    """Verifica restricciones UNIQUE en film_rolls.code, exposures y code_sequences.

    See: REQ-020, INV-01, NFR-005
    """
    engine = _make_initialized_engine()
    try:
        _seed_minimal_prereqs(engine)

        # code_sequences UNIQUE(prefix, year)
        with engine.begin() as conn:
            conn.execute(
                insert(CodeSequenceRow),
                {"key": "35:2026", "prefix": "35", "year": 2026, "last_number": 1},
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(CodeSequenceRow),
                {"key": "35:2026-dup", "prefix": "35", "year": 2026, "last_number": 2},
            )

        # film_rolls UNIQUE(code)
        with engine.begin() as conn:
            conn.execute(
                insert(FilmRollRow),
                {
                    "id": "roll-1",
                    "code": "35-2026-001",
                    "film_stock_id": "stk-trix",
                    "format_id": "fmt-35",
                    "format_category": "35mm",
                    "modality": "Rollo",
                    "expected_exposures": 36,
                    "planned_effective_iso": 400,
                    "holder_label": "",
                    "status": "En Stock",
                    "session_id": None,
                    "dev_session_id": None,
                    "archive_reason": "",
                    "notes": "",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(FilmRollRow),
                {
                    "id": "roll-2",
                    "code": "35-2026-001",
                    "film_stock_id": "stk-trix",
                    "format_id": "fmt-35",
                    "format_category": "35mm",
                    "modality": "Rollo",
                    "expected_exposures": 36,
                    "planned_effective_iso": 400,
                    "holder_label": "",
                    "status": "En Stock",
                    "session_id": None,
                    "dev_session_id": None,
                    "archive_reason": "",
                    "notes": "",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )

        # exposures UNIQUE(session_id, frame_number)
        with engine.begin() as conn:
            conn.execute(
                insert(PhotoSessionRow),
                {
                    "id": "sess-1",
                    "title": "Calle",
                    "type": "Analógica",
                    "kit_id": "kit-fm2-50",
                    "body_id": "body-fm2",
                    "film_roll_id": "roll-1",
                    "frame_format_id": "fmt-35",
                    "location": "CDMX",
                    "notes": "",
                    "status": "En curso",
                    "started_at": NOW_ISO,
                    "finished_at": None,
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
            conn.execute(
                insert(ExposureRow),
                {
                    "id": "exp-1",
                    "session_id": "sess-1",
                    "frame_number": 1,
                    "taken_at": NOW_ISO,
                    "lens_id": "lens-50",
                    "effective_iso": 400,
                    "shutter_speed": "1/250",
                    "aperture": "f/8",
                    "exposure_compensation": "0",
                    "filter": "",
                    "notes": "",
                    "status": "Activa",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(ExposureRow),
                {
                    "id": "exp-2",
                    "session_id": "sess-1",
                    "frame_number": 1,
                    "taken_at": NOW_ISO,
                    "lens_id": "lens-50",
                    "effective_iso": 400,
                    "shutter_speed": "1/125",
                    "aperture": "f/5.6",
                    "exposure_compensation": "0",
                    "filter": "",
                    "notes": "",
                    "status": "Activa",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
    finally:
        engine.dispose()


def test_check_constraints_enforced() -> None:
    """Verifica CHECK constraints en ISO, rango focal y duraciones.

    See: REQ-005, REQ-007, REQ-010, NFR-005
    """
    engine = _make_initialized_engine()
    try:
        _seed_minimal_prereqs(engine)

        # nominal_iso > 0
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(FilmStockRow),
                {
                    "id": "stk-bad",
                    "name": "Bad ISO",
                    "manufacturer_id": "mfr-kodak",
                    "nominal_iso": 0,
                    "recommended_process_id": "proc-bw",
                    "available_categories_json": '["35mm"]',
                    "notes": "",
                    "status": "Activo",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )

        # focal_length_min_mm <= focal_length_max_mm
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(LensRow),
                {
                    "id": "lens-bad",
                    "brand": "Nikon",
                    "model": "Invalid Zoom",
                    "focal_length_min_mm": 70.0,
                    "focal_length_max_mm": 35.0,
                    "max_aperture": 2.8,
                    "min_aperture": None,
                    "mount_id": "mnt-nikon-f",
                    "focus_type": "MF",
                    "filter_diameter_mm": None,
                    "notes": "",
                    "status": "Activo",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )

        # duration_seconds > 0
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(DevFormulaStepRow),
                {
                    "id": "fstep-bad",
                    "formula_id": "frm-d76",
                    "step_order": 1,
                    "name": "Revelador",
                    "duration_seconds": 0,
                    "agitation_notes": "",
                    "agitation_initial_seconds": None,
                    "agitation_interval_seconds": None,
                    "agitation_duration_seconds": None,
                },
            )

        # actual_duration_ms >= 0
        with engine.begin() as conn:
            conn.execute(
                insert(DevSessionRow),
                {
                    "id": "dev-1",
                    "mode": "Manual",
                    "status": "Completada",
                    "process_id": "proc-bw",
                    "formula_id": "frm-d76",
                    "dilution": "1+1",
                    "actual_temp_c": 20.0,
                    "push_pull_stops": 0.0,
                    "chemistry_prep_notes": "",
                    "cross_process_confirmed": False,
                    "timer_active_step_index": None,
                    "timer_segment_started_at_ms": None,
                    "timer_accumulated_before_segment_ms": None,
                    "timer_last_updated_at_ms": None,
                    "result_notes": "",
                    "started_at": NOW_ISO,
                    "completed_at": NOW_ISO,
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(DevSessionStepRow),
                {
                    "id": "dstep-bad",
                    "dev_session_id": "dev-1",
                    "step_order": 1,
                    "name": "Revelador",
                    "planned_duration_seconds": 600,
                    "actual_duration_ms": -1,
                    "agitation_notes": "",
                    "agitation_initial_seconds": None,
                    "agitation_interval_seconds": None,
                    "agitation_duration_seconds": None,
                    "status": "Completado",
                },
            )
    finally:
        engine.dispose()


def test_foreign_key_enforcement_rejects_orphan_inserts() -> None:
    """Verifica que SQLite rechace inserciones huérfanas con PRAGMA foreign_keys=ON.

    See: REQ-012, NFR-005
    """
    engine = _make_initialized_engine()
    try:
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(FilmStockRow),
                {
                    "id": "stk-orphan",
                    "name": "Orphan Film",
                    "manufacturer_id": "missing-mfr",
                    "nominal_iso": 400,
                    "recommended_process_id": "missing-proc",
                    "available_categories_json": '["35mm"]',
                    "notes": "",
                    "status": "Activo",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
    finally:
        engine.dispose()


def test_cyclic_roll_session_commit_with_deferred_foreign_keys() -> None:
    """Verifica commit atómico del ciclo film_rolls.session_id <-> photo_sessions.film_roll_id.

    See: REQ-020, INV-02, NFR-005
    """
    engine = _make_initialized_engine()
    try:
        _seed_minimal_prereqs(engine)

        with engine.begin() as conn:
            conn.execute(text("PRAGMA defer_foreign_keys = ON"))
            conn.execute(
                insert(FilmRollRow),
                {
                    "id": "roll-cycle",
                    "code": "35-2026-001",
                    "film_stock_id": "stk-trix",
                    "format_id": "fmt-35",
                    "format_category": "35mm",
                    "modality": "Rollo",
                    "expected_exposures": 36,
                    "planned_effective_iso": 400,
                    "holder_label": "",
                    "status": "Cargado",
                    "session_id": "sess-cycle",
                    "dev_session_id": None,
                    "archive_reason": "",
                    "notes": "",
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )
            conn.execute(
                insert(PhotoSessionRow),
                {
                    "id": "sess-cycle",
                    "title": "Sesión cíclica",
                    "type": "Analógica",
                    "kit_id": "kit-fm2-50",
                    "body_id": "body-fm2",
                    "film_roll_id": "roll-cycle",
                    "frame_format_id": "fmt-35",
                    "location": "Estudio",
                    "notes": "",
                    "status": "En curso",
                    "started_at": NOW_ISO,
                    "finished_at": None,
                    "created_at": NOW_ISO,
                    "updated_at": NOW_ISO,
                },
            )

        with engine.connect() as conn:
            roll_session_id = conn.execute(
                select(FilmRollRow.session_id).where(FilmRollRow.id == "roll-cycle")
            ).scalar_one()
            session_roll_id = conn.execute(
                select(PhotoSessionRow.film_roll_id).where(PhotoSessionRow.id == "sess-cycle")
            ).scalar_one()
            assert roll_session_id == "sess-cycle"
            assert session_roll_id == "roll-cycle"
    finally:
        engine.dispose()
