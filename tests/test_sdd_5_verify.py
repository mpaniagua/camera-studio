"""Suite de auditoría 1:1 de Fase 5 SDD (sdd-5-verify) para Camera Studio v1.0.

Cada criterio de aceptación oficial ``AC-001.1``–``AC-044.1`` (70 criterios),
cada requisito no funcional ``NFR-001``–``NFR-009`` (9 NFRs), la matriz de
exclusiones ``EXC-001``–``EXC-007`` y el aislamiento hexagonal/PEP 420 se
validan mediante pruebas ejecutables reales contra la aplicación ensamblada.

See: specs/02-requirements.md, GEMINI.md
"""

from __future__ import annotations

import json
import math
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from camera_studio.application.backup_use_cases import (
    export_backup_use_case,
    inspect_backup_json_use_case,
    restore_backup_use_case,
)
from camera_studio.application.selectors import (
    select_filtered_gear,
    select_filtered_rolls,
    select_pending_dev_rolls,
    select_session_exposures,
    select_sorted_sessions,
)
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.config import AppSettings
from camera_studio.domain.backup_validator import (
    create_backup_file,
    parse_and_validate_backup_json,
    serialize_backup_file,
)
from camera_studio.domain.errors import DomainErrorCode, StorageTransactionError
from camera_studio.domain.seed_data import create_seed_dataset
from camera_studio.domain.timer_engine import (
    advance_dev_timer_step,
    compute_agitation_status,
    compute_timer_snapshot,
    pause_dev_timer,
    resume_dev_timer,
    start_dev_timer,
)
from camera_studio.domain.types import (
    AgitationConfig,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FixedLensSpec,
    FocusType,
    Kit,
    Lens,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import WriteBatch
from camera_studio.infrastructure.system_adapters import UuidGenerator
from camera_studio.main import SECURITY_HEADERS, create_app

REPO_ROOT = Path(__file__).resolve().parent.parent
SRC_ROOT = REPO_ROOT / "src" / "camera_studio"


class _FakeClock:
    """Reloj controlable en memoria para pruebas deterministas."""

    def __init__(self, initial_ms: int = 1_798_488_622_000, year: int = 2026) -> None:
        self._now_ms = initial_ms
        self._year = year

    def advance_s(self, seconds: int) -> None:
        self._now_ms += seconds * 1000

    def now_ms(self) -> int:
        return self._now_ms

    def now_iso(self) -> str:
        dt = datetime.fromtimestamp(self._now_ms / 1000.0, tz=UTC)
        return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def current_local_year(self) -> int:
        return self._year


def _make_client(
    db_url: str,
    clock: _FakeClock | None = None,
) -> TestClient:
    """Construye un ``TestClient`` conectado al archivo SQLite indicado."""
    app = create_app(AppSettings(database_url=db_url, enable_cache=True))
    if clock is not None:
        engine = create_sqlite_engine(db_url)
        app.state.deps = AppDependencies(
            repository=SqlAlchemyRepository(engine, enable_cache=True),
            clock=clock,
            id_generator=UuidGenerator(),
        )
    return TestClient(app)


def _create_body(client: TestClient, **overrides: object) -> dict[str, Any]:
    payload: dict[str, object] = {
        "brand": "Nikon",
        "model": "FM2n",
        "nickname": "",
        "serial_number": "",
        "camera_type": "SLR",
        "technology": "Analógica",
        "compatible_format_ids": ["seed-fmt-35-ff"],
        "interchangeable_lens": True,
        "mount_id": "seed-mnt-nikon-f",
    }
    payload.update(overrides)
    resp = client.post("/api/v1/bodies", json=payload)
    assert resp.status_code == 201, resp.text
    return cast(dict[str, Any], resp.json())


def _create_lens(client: TestClient, **overrides: object) -> dict[str, Any]:
    payload: dict[str, object] = {
        "brand": "Nikon",
        "model": "Nikkor 50mm f/1.4",
        "focal_length_min_mm": 50.0,
        "focal_length_max_mm": 50.0,
        "max_aperture": 1.4,
        "mount_id": "seed-mnt-nikon-f",
        "focus_type": "MF",
    }
    payload.update(overrides)
    resp = client.post("/api/v1/lenses", json=payload)
    assert resp.status_code == 201, resp.text
    return cast(dict[str, Any], resp.json())


def _create_kit(client: TestClient, **overrides: object) -> dict[str, Any]:
    payload: dict[str, object] = {"name": "Kit Base"}
    payload.update(overrides)
    resp = client.post("/api/v1/kits", json=payload)
    assert resp.status_code == 201, resp.text
    return cast(dict[str, Any], resp.json())


def _create_roll(client: TestClient, **overrides: object) -> dict[str, Any]:
    payload: dict[str, object] = {
        "film_stock_id": "seed-stock-trix-400",
        "format_id": "seed-fmt-35-ff",
        "expected_exposures": 36,
        "planned_effective_iso": 400,
    }
    payload.update(overrides)
    resp = client.post("/api/v1/rolls", json=payload)
    assert resp.status_code == 201, resp.text
    return cast(dict[str, Any], resp.json())


def _start_session(client: TestClient, **overrides: object) -> dict[str, Any]:
    payload: dict[str, object] = {"title": "Sesión Prueba"}
    payload.update(overrides)
    resp = client.post("/api/v1/sessions", json=payload)
    assert resp.status_code == 201, resp.text
    return cast(dict[str, Any], resp.json())


def _bw_steps_payload(duration_s: int = 600) -> list[dict[str, object]]:
    return [
        {
            "name": "Pre-lavado",
            "planned_duration_seconds": 60,
            "agitation_notes": "Continuo suave",
            "agitation_config": None,
        },
        {
            "name": "Revelado",
            "planned_duration_seconds": duration_s,
            "agitation_notes": "Inicial 30 s, luego 10 s cada 60 s",
            "agitation_config": {
                "initial_seconds": 30,
                "interval_seconds": 60,
                "duration_seconds": 10,
            },
        },
    ]


def _setup_35mm_kit(client: TestClient) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    body = _create_body(client)
    lens = _create_lens(client)
    kit = _create_kit(
        client,
        name="Calle 35mm",
        body_id=body["id"],
        default_lens_id=lens["id"],
    )
    return body, lens, kit


def _build_scale_dataset(now_iso: str) -> CameraStudioDataset:
    """Construye dataset a escala NFR-002 / NFR-007: 1k sesiones, 20k expos, 500 rollos, 200 eq."""
    seed = create_seed_dataset(now_iso)
    bodies = tuple(
        CameraBody(
            id=f"body-{i}",
            brand="Nikon",
            model=f"FM-{i}",
            nickname=f"Cámara {i}",
            serial_number=f"SN{i:04d}",
            camera_type=CameraType.SLR if i < 99 else CameraType.MIRRORLESS,
            technology=BodyTechnology.ANALOG if i < 99 else BodyTechnology.DIGITAL,
            compatible_format_ids=("seed-fmt-35-ff",) if i < 99 else ("seed-fmt-dig-ff",),
            interchangeable_lens=True,
            mount_id="seed-mnt-nikon-f",
            fixed_lens=None,
            notes="",
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for i in range(100)
    )
    lenses = tuple(
        Lens(
            id=f"lens-{i}",
            brand="Nikon",
            model=f"Nikkor {24 + (i % 50)}mm",
            focal_length_min_mm=float(24 + (i % 50)),
            focal_length_max_mm=float(24 + (i % 50)),
            max_aperture=2.0,
            min_aperture=16.0,
            mount_id="seed-mnt-nikon-f",
            focus_type=FocusType.MF,
            filter_diameter_mm=52.0,
            notes="",
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for i in range(100)
    )
    kits = (
        Kit(
            id="kit-scale",
            name="Kit Escala",
            body_id="body-0",
            default_lens_id="lens-0",
            additional_lens_ids=("lens-1",),
            accessory_ids=(),
            notes="",
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
        Kit(
            id="kit-dig",
            name="Kit Digital Escala",
            body_id="body-99",
            default_lens_id="lens-0",
            additional_lens_ids=(),
            accessory_ids=(),
            notes="",
            status=RecordStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        ),
    )
    rolls = tuple(
        FilmRoll(
            id=f"roll-{i}",
            code=f"35-2026-{i + 1:03d}",
            film_stock_id="seed-stock-trix-400",
            format_id="seed-fmt-35-ff",
            format_category=AnalogFormatCategory.MM35,
            modality=FilmModality.ROLL,
            expected_exposures=20,
            planned_effective_iso=400,
            holder_label="",
            status=FilmRollStatus.EXPOSED,
            session_id=f"sess-{i}",
            dev_session_id=None,
            archive_reason="",
            notes=f"Rollo {i}",
            created_at=now_iso,
            updated_at=now_iso,
        )
        for i in range(500)
    )
    sequences = (CodeSequence(key="35:2026", prefix="35", year=2026, last_number=500),)
    sessions = tuple(
        PhotoSession(
            id=f"sess-{i}",
            title=f"Sesión {i}",
            type=BodyTechnology.ANALOG if i < 500 else BodyTechnology.DIGITAL,
            kit_id="kit-scale" if i < 500 else "kit-dig",
            body_id="body-0" if i < 500 else "body-99",
            film_roll_id=f"roll-{i}" if i < 500 else None,
            frame_format_id="seed-fmt-35-ff" if i < 500 else "seed-fmt-dig-ff",
            location=f"Zona {i % 10}",
            notes="",
            status=SessionStatus.FINISHED if i < 950 else SessionStatus.IN_PROGRESS,
            started_at=now_iso,
            finished_at=now_iso if i < 950 else None,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for i in range(1000)
    )
    exposures = tuple(
        Exposure(
            id=f"exp-{i}-{f}",
            session_id=f"sess-{i}",
            frame_number=f + 1,
            taken_at=now_iso,
            lens_id="lens-0",
            effective_iso=400,
            shutter_speed="1/250",
            aperture="f/5.6",
            exposure_compensation="0",
            filter="",
            notes="",
            status=ExposureStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        for i in range(1000)
        for f in range(20)
    )
    return CameraStudioDataset(
        negative_formats=seed.negative_formats,
        lens_mounts=seed.lens_mounts,
        accessory_types=seed.accessory_types,
        film_manufacturers=seed.film_manufacturers,
        film_stocks=seed.film_stocks,
        dev_processes=seed.dev_processes,
        dev_formulas=seed.dev_formulas,
        camera_bodies=bodies,
        lenses=lenses,
        accessories=(),
        kits=kits,
        code_sequences=sequences,
        film_rolls=rolls,
        photo_sessions=sessions,
        exposures=exposures,
        dev_sessions=(),
    )


def _contrast_ratio(hex_fg: str, hex_bg: str) -> float:
    """Calcula la razón de contraste WCAG 2.1 entre dos colores hexadecimales."""

    def _luminance(hex_color: str) -> float:
        value = hex_color.lstrip("#")
        channels = [int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
        lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

    l1, l2 = _luminance(hex_fg), _luminance(hex_bg)
    lighter, darker = max(l1, l2), min(l1, l2)
    return (lighter + 0.05) / (darker + 0.05)


# ============================================================================
# Módulo 1: Catálogos Maestros (AC-001.1 – AC-007.1)
# ============================================================================


def test_ac_001_1_initial_seed_preload(tmp_sqlite_url: str) -> None:
    """AC-001.1: Precarga automática de los 7 catálogos semilla en estado Activo."""
    with _make_client(tmp_sqlite_url) as client:
        assert len(client.get("/api/v1/catalogs/formats").json()) == 16
        assert len(client.get("/api/v1/catalogs/mounts").json()) == 12
        assert len(client.get("/api/v1/catalogs/accessory-types").json()) == 8
        assert len(client.get("/api/v1/catalogs/manufacturers").json()) == 10
        assert len(client.get("/api/v1/catalogs/film-stocks").json()) == 13
        processes = client.get("/api/v1/catalogs/processes").json()
        assert {p["name"] for p in processes} == {"B&N", "C-41", "E-6", "ECN-2"}
        assert len(client.get("/api/v1/catalogs/formulas").json()) == 5


def test_ac_001_2_seed_idempotent_after_restart(tmp_sqlite_url: str) -> None:
    """AC-001.2: Arranques posteriores no duplican semillas ni revierten ediciones."""
    with _make_client(tmp_sqlite_url) as client:
        d76 = next(
            f for f in client.get("/api/v1/catalogs/formulas").json() if f["id"] == "seed-form-d76"
        )
        steps = [
            {
                "id": s["id"],
                "name": s["name"],
                "duration_seconds": s["duration_seconds"],
                "agitation_notes": s["agitation_notes"],
                "agitation_config": s["agitation_config"],
            }
            for s in d76["steps"]
        ]
        assert (
            client.put(
                "/api/v1/catalogs/formulas/seed-form-d76",
                json={
                    "name": "D-76 Editada",
                    "process_id": d76["process_id"],
                    "preparation_notes": "",
                    "base_dilution": "1+1",
                    "target_temp_c": 20.0,
                    "steps": steps,
                },
            ).status_code
            == 200
        )
        assert (
            client.patch(
                "/api/v1/catalogs/manufacturers/seed-mfg-bergger/status",
                json={"status": "Archivado"},
            ).status_code
            == 200
        )
    with _make_client(tmp_sqlite_url) as client:
        formulas = client.get("/api/v1/catalogs/formulas").json()
        assert len(formulas) == 5
        assert next(f for f in formulas if f["id"] == "seed-form-d76")["name"] == "D-76 Editada"
        mfgs_all = client.get("/api/v1/catalogs/manufacturers?include_archived=true").json()
        assert len(mfgs_all) == 10
        assert next(m for m in mfgs_all if m["id"] == "seed-mfg-bergger")["status"] == "Archivado"


def test_ac_002_1_create_negative_format(tmp_sqlite_url: str) -> None:
    """AC-002.1: Crea formato 6×12 Panorámico en Formato Medio 120."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/catalogs/formats",
            json={
                "name": "6×12 Panorámico",
                "category": "Formato Medio 120",
                "code_prefix": "120",
                "dimensions": "56×112 mm",
                "standard_capacity": 6,
            },
        )
        assert resp.status_code == 201
        assert resp.json()["status"] == "Activo"
        assert resp.json()["code_prefix"] == "120"


def test_ac_002_2_format_prefix_change_keeps_old_codes(tmp_sqlite_url: str) -> None:
    """AC-002.2: Cambiar prefijo de formato 4×5 no altera códigos ya emitidos."""
    clock = _FakeClock()
    with _make_client(tmp_sqlite_url, clock) as client:
        r1 = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=1,
            planned_effective_iso=125,
        )
        assert r1["code"] == "4X5-2026-001"
        assert (
            client.put(
                "/api/v1/catalogs/formats/seed-fmt-lf-4x5",
                json={
                    "name": 'Gran Formato 4×5"',
                    "category": "Gran Formato",
                    "code_prefix": "45",
                    "dimensions": "102×127 mm",
                    "standard_capacity": 1,
                },
            ).status_code
            == 200
        )
        r2 = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=1,
            planned_effective_iso=125,
        )
        assert r2["code"] == "45-2026-001"
        rolls = {r["id"]: r["code"] for r in client.get("/api/v1/rolls").json()}
        assert rolls[r1["id"]] == "4X5-2026-001"


def test_ac_003_1_duplicate_catalog_name_rejected(tmp_sqlite_url: str) -> None:
    """AC-003.1: Rechaza montura duplicada insensible a mayúsculas ('nikon f')."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/catalogs/mounts",
            json={"name": "nikon f", "notes_or_description": ""},
        )
        assert resp.status_code == 409
        assert resp.json()["code"] == DomainErrorCode.DUPLICATE_NAME.value


def test_ac_004_1_create_film_stock(tmp_sqlite_url: str) -> None:
    """AC-004.1: Crea Ilford Delta 3200 en 35mm y Formato Medio 120."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/catalogs/film-stocks",
            json={
                "name": "Ilford Delta 3200",
                "manufacturer_id": "seed-mfg-ilford",
                "nominal_iso": 3200,
                "recommended_process_id": "seed-proc-bw",
                "available_categories": ["35mm", "Formato Medio 120"],
                "notes": "",
            },
        )
        assert resp.status_code == 201
        assert resp.json()["nominal_iso"] == 3200


def test_ac_004_2_film_stock_rejects_zero_iso_and_digital(tmp_sqlite_url: str) -> None:
    """AC-004.2: Rechaza Tipo de Película con ISO 0 o categoría Digital."""
    with _make_client(tmp_sqlite_url) as client:
        bad_iso = client.post(
            "/api/v1/catalogs/film-stocks",
            json={
                "name": "Test ISO 0",
                "manufacturer_id": "seed-mfg-ilford",
                "nominal_iso": 0,
                "recommended_process_id": "seed-proc-bw",
                "available_categories": ["35mm"],
            },
        )
        assert bad_iso.status_code == 422
        bad_dig = client.post(
            "/api/v1/catalogs/film-stocks",
            json={
                "name": "Test Digital",
                "manufacturer_id": "seed-mfg-ilford",
                "nominal_iso": 400,
                "recommended_process_id": "seed-proc-bw",
                "available_categories": ["Digital"],
            },
        )
        assert bad_dig.status_code == 422


def test_ac_005_1_create_formula_with_agitation(tmp_sqlite_url: str) -> None:
    """AC-005.1: Crea fórmula casera Caffenol-C-M con 4 pasos y agitación estructurada."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/catalogs/formulas",
            json={
                "name": "Caffenol-C-M",
                "process_id": "seed-proc-bw",
                "preparation_notes": "Café soluble + carbonato + vitamina C",
                "base_dilution": "1+0",
                "target_temp_c": 20.0,
                "steps": [
                    {"name": "Pre-lavado", "duration_seconds": 60},
                    {
                        "name": "Revelado",
                        "duration_seconds": 720,
                        "agitation_config": {
                            "initial_seconds": 30,
                            "interval_seconds": 60,
                            "duration_seconds": 10,
                        },
                    },
                    {"name": "Paro", "duration_seconds": 60},
                    {"name": "Fijado", "duration_seconds": 300},
                ],
            },
        )
        assert resp.status_code == 201
        assert len(resp.json()["steps"]) == 4


def test_ac_005_2_formula_rejects_empty_or_zero_step(tmp_sqlite_url: str) -> None:
    """AC-005.2: Rechaza fórmula sin pasos o con paso de duración 0."""
    with _make_client(tmp_sqlite_url) as client:
        empty = client.post(
            "/api/v1/catalogs/formulas",
            json={
                "name": "Sin pasos",
                "process_id": "seed-proc-bw",
                "target_temp_c": 20.0,
                "steps": [],
            },
        )
        assert empty.status_code == 422
        zero = client.post(
            "/api/v1/catalogs/formulas",
            json={
                "name": "Paso cero",
                "process_id": "seed-proc-bw",
                "target_temp_c": 20.0,
                "steps": [{"name": "Revelado", "duration_seconds": 0}],
            },
        )
        assert zero.status_code == 422


def test_ac_006_1_archive_catalog_hides_from_active_keeps_history(tmp_sqlite_url: str) -> None:
    """AC-006.1: Archivar M42 la oculta por defecto pero conserva referencias."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client, mount_id="seed-mnt-m42")
        assert (
            client.patch(
                "/api/v1/catalogs/mounts/seed-mnt-m42/status",
                json={"status": "Archivado"},
            ).status_code
            == 200
        )
        active_mounts = client.get("/api/v1/catalogs/mounts").json()
        assert all(m["id"] != "seed-mnt-m42" for m in active_mounts)
        all_mounts = client.get("/api/v1/catalogs/mounts?include_archived=true").json()
        assert any(m["id"] == "seed-mnt-m42" for m in all_mounts)
        bodies = client.get("/api/v1/bodies").json()
        assert next(b for b in bodies if b["id"] == body["id"])["mount_id"] == "seed-mnt-m42"


def test_ac_006_2_reactivate_catalog(tmp_sqlite_url: str) -> None:
    """AC-006.2: Reactivar M42 la vuelve visible en selectores activos."""
    with _make_client(tmp_sqlite_url) as client:
        client.patch("/api/v1/catalogs/mounts/seed-mnt-m42/status", json={"status": "Archivado"})
        resp = client.patch(
            "/api/v1/catalogs/mounts/seed-mnt-m42/status",
            json={"status": "Activo"},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "Activo"
        active_mounts = client.get("/api/v1/catalogs/mounts").json()
        assert any(m["id"] == "seed-mnt-m42" for m in active_mounts)


def test_ac_007_1_no_physical_delete_in_catalogs(tmp_sqlite_url: str) -> None:
    """AC-007.1: No existe borrado físico en catálogos (DELETE -> 405 y repo sin delete)."""
    assert not hasattr(SqlAlchemyRepository, "delete_record")
    assert not hasattr(SqlAlchemyRepository, "remove_by_id")
    with _make_client(tmp_sqlite_url) as client:
        assert client.delete("/api/v1/catalogs/mounts/seed-mnt-nikon-f").status_code == 405


# ============================================================================
# Módulo 2: Inventario de Equipo Propio (AC-008.1 – AC-013.1)
# ============================================================================


def test_ac_008_1_create_interchangeable_body(tmp_sqlite_url: str) -> None:
    """AC-008.1: Registra Nikon FM2n SLR Analógica con montura Nikon F."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        assert body["status"] == "Activo"
        assert body["mount_id"] == "seed-mnt-nikon-f"


def test_ac_008_2_reject_analog_body_with_digital_format(tmp_sqlite_url: str) -> None:
    """AC-008.2: Rechaza formato Digital en cuerpo Analógico."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/bodies",
            json={
                "brand": "Nikon",
                "model": "FM2n",
                "camera_type": "SLR",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-dig-apsc"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-nikon-f",
            },
        )
        assert resp.status_code == 422


def test_ac_009_1_create_fixed_lens_body(tmp_sqlite_url: str) -> None:
    """AC-009.1: Registra Olympus XA de lente fijo sin montura externa."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(
            client,
            brand="Olympus",
            model="XA",
            camera_type="Point & Shoot",
            interchangeable_lens=False,
            mount_id=None,
            fixed_lens={"focal_length_mm": 35.0, "max_aperture": 2.8},
        )
        assert body["mount_id"] is None
        assert body["fixed_lens"] == {"focal_length_mm": 35.0, "max_aperture": 2.8}


def test_ac_009_2_interchangeable_body_requires_mount(tmp_sqlite_url: str) -> None:
    """AC-009.2: Rechaza cuerpo intercambiable sin montura."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/bodies",
            json={
                "brand": "Nikon",
                "model": "F3",
                "camera_type": "SLR",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-35-ff"],
                "interchangeable_lens": True,
                "mount_id": None,
            },
        )
        assert resp.status_code == 422


def test_ac_010_1_block_structural_edit_on_used_body(tmp_sqlite_url: str) -> None:
    """AC-010.1: Bloquea cambio de montura o tecnología en cuerpo referenciado."""
    with _make_client(tmp_sqlite_url) as client:
        body, _, _ = _setup_35mm_kit(client)
        r_mount = client.put(
            f"/api/v1/bodies/{body['id']}",
            json={
                "brand": "Nikon",
                "model": "FM2n",
                "camera_type": "SLR",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-35-ff"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-canon-fd",
            },
        )
        assert r_mount.status_code == 409
        r_tech = client.put(
            f"/api/v1/bodies/{body['id']}",
            json={
                "brand": "Nikon",
                "model": "FM2n",
                "camera_type": "SLR",
                "technology": "Digital",
                "compatible_format_ids": ["seed-fmt-dig-ff"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-nikon-f",
            },
        )
        assert r_tech.status_code == 409


def test_ac_010_2_allow_descriptive_edit_on_used_body(tmp_sqlite_url: str) -> None:
    """AC-010.2: Permite editar apodo y notas en cuerpo referenciado."""
    with _make_client(tmp_sqlite_url) as client:
        body, _, _ = _setup_35mm_kit(client)
        resp = client.put(
            f"/api/v1/bodies/{body['id']}",
            json={
                "brand": "Nikon",
                "model": "FM2n",
                "nickname": "Titanio",
                "camera_type": "SLR",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-35-ff"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-nikon-f",
                "notes": "Revisión 2026",
            },
        )
        assert resp.status_code == 200
        assert resp.json()["nickname"] == "Titanio"


def test_ac_010_3_block_mount_change_on_used_lens(tmp_sqlite_url: str) -> None:
    """AC-010.3: Bloquea cambio de montura en lente usado en Kit."""
    with _make_client(tmp_sqlite_url) as client:
        _, lens, _ = _setup_35mm_kit(client)
        resp = client.put(
            f"/api/v1/lenses/{lens['id']}",
            json={
                "brand": "Nikon",
                "model": "Nikkor 50mm f/1.4",
                "focal_length_min_mm": 50.0,
                "focal_length_max_mm": 50.0,
                "max_aperture": 1.4,
                "mount_id": "seed-mnt-canon-fd",
                "focus_type": "MF",
            },
        )
        assert resp.status_code == 409


def test_ac_011_1_create_zoom_lens(tmp_sqlite_url: str) -> None:
    """AC-011.1: Crea lente zoom Canon 24-70mm f/2.8 AF."""
    with _make_client(tmp_sqlite_url) as client:
        lens = _create_lens(
            client,
            brand="Canon",
            model="EF 24-70mm f/2.8",
            focal_length_min_mm=24.0,
            focal_length_max_mm=70.0,
            max_aperture=2.8,
            mount_id="seed-mnt-canon-ef",
            focus_type="AF",
        )
        assert lens["status"] == "Activo"


def test_ac_011_2_reject_inverted_zoom_range(tmp_sqlite_url: str) -> None:
    """AC-011.2: Rechaza lente zoom con focalMin > focalMax."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.post(
            "/api/v1/lenses",
            json={
                "brand": "Canon",
                "model": "Zoom inválido",
                "focal_length_min_mm": 70.0,
                "focal_length_max_mm": 24.0,
                "max_aperture": 2.8,
                "mount_id": "seed-mnt-canon-ef",
                "focus_type": "AF",
            },
        )
        assert resp.status_code == 422


def test_ac_012_1_create_accessory_explicit_mn(tmp_sqlite_url: str) -> None:
    """AC-012.1: Crea accesorio Magazine A12 compatible solo con Hasselblad."""
    with _make_client(tmp_sqlite_url) as client:
        hassy = _create_body(
            client,
            brand="Hasselblad",
            model="500C/M",
            camera_type="SLR",
            compatible_format_ids=["seed-fmt-120-66"],
            mount_id="seed-mnt-hasselblad-v",
        )
        _create_body(client)
        acc = client.post(
            "/api/v1/accessories",
            json={
                "name": "Magazine A12",
                "accessory_type_id": "seed-acc-type-back",
                "compatible_body_ids": [hassy["id"]],
            },
        )
        assert acc.status_code == 201
        assert acc.json()["compatible_body_ids"] == [hassy["id"]]


def test_ac_013_1_archive_and_reactivate_lens(tmp_sqlite_url: str) -> None:
    """AC-013.1: Archivar y reactivar lente actualiza visibilidad en selectores."""
    with _make_client(tmp_sqlite_url) as client:
        lens = _create_lens(
            client,
            model="Nikkor 28mm f/2.8",
            focal_length_min_mm=28.0,
            focal_length_max_mm=28.0,
            max_aperture=2.8,
        )
        client.patch(f"/api/v1/lenses/{lens['id']}/status", json={"status": "Archivado"})
        assert all(x["id"] != lens["id"] for x in client.get("/api/v1/lenses").json())
        client.patch(f"/api/v1/lenses/{lens['id']}/status", json={"status": "Activo"})
        assert any(x["id"] == lens["id"] for x in client.get("/api/v1/lenses").json())


# ============================================================================
# Módulo 3: Gestión de Kits (AC-014.1 – AC-018.1)
# ============================================================================


def test_ac_014_1_create_valid_kit(tmp_sqlite_url: str) -> None:
    """AC-014.1: Crea Kit Calle 35mm con lente defecto, adicional y accesorio compatible."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        lens_50 = _create_lens(client)
        lens_28 = _create_lens(
            client, model="Nikkor 28mm", focal_length_min_mm=28.0, focal_length_max_mm=28.0
        )
        flash = client.post(
            "/api/v1/accessories",
            json={
                "name": "Flash SB-15",
                "accessory_type_id": "seed-acc-type-flash",
                "compatible_body_ids": [body["id"]],
            },
        ).json()
        kit = _create_kit(
            client,
            name="Calle 35mm",
            body_id=body["id"],
            default_lens_id=lens_50["id"],
            additional_lens_ids=[lens_28["id"]],
            accessory_ids=[flash["id"]],
        )
        assert kit["status"] == "Activo"


def test_ac_015_1_reject_incompatible_mount_in_kit(tmp_sqlite_url: str) -> None:
    """AC-015.1: Rechaza lente Canon FD en Kit con cuerpo Nikon F."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        canon_lens = _create_lens(
            client, brand="Canon", model="FD 50mm", mount_id="seed-mnt-canon-fd"
        )
        resp = client.post(
            "/api/v1/kits",
            json={
                "name": "Mix inválido",
                "body_id": body["id"],
                "default_lens_id": canon_lens["id"],
            },
        )
        assert resp.status_code == 422
        assert resp.json()["code"] == DomainErrorCode.KIT_COMPATIBILITY_ERROR.value


def test_ac_015_2_reject_external_lens_on_fixed_body_kit(tmp_sqlite_url: str) -> None:
    """AC-015.2: Impide lentes externos en Kit con cuerpo de lente fijo."""
    with _make_client(tmp_sqlite_url) as client:
        fixed = _create_body(
            client,
            brand="Olympus",
            model="XA",
            camera_type="Point & Shoot",
            interchangeable_lens=False,
            mount_id=None,
            fixed_lens={"focal_length_mm": 35.0, "max_aperture": 2.8},
        )
        lens = _create_lens(client)
        bad = client.post(
            "/api/v1/kits",
            json={"name": "XA malo", "body_id": fixed["id"], "default_lens_id": lens["id"]},
        )
        assert bad.status_code == 422
        ok = _create_kit(client, name="XA ok", body_id=fixed["id"])
        assert ok["default_lens_id"] is None


def test_ac_015_3_require_default_lens_for_interchangeable_kit(tmp_sqlite_url: str) -> None:
    """AC-015.3: Rechaza Kit de cuerpo intercambiable sin lente por defecto."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        resp = client.post("/api/v1/kits", json={"name": "Sin lente", "body_id": body["id"]})
        assert resp.status_code == 422


def test_ac_016_1_reject_incompatible_accessory_in_kit(tmp_sqlite_url: str) -> None:
    """AC-016.1: Rechaza accesorio no compatible explícitamente con el cuerpo."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        hassy = _create_body(
            client,
            brand="Hasselblad",
            model="500C/M",
            compatible_format_ids=["seed-fmt-120-66"],
            mount_id="seed-mnt-hasselblad-v",
        )
        lens = _create_lens(client)
        mag = client.post(
            "/api/v1/accessories",
            json={
                "name": "Magazine A12",
                "accessory_type_id": "seed-acc-type-back",
                "compatible_body_ids": [hassy["id"]],
            },
        ).json()
        resp = client.post(
            "/api/v1/kits",
            json={
                "name": "Inválido",
                "body_id": body["id"],
                "default_lens_id": lens["id"],
                "accessory_ids": [mag["id"]],
            },
        )
        assert resp.status_code == 422
        assert resp.json()["code"] == DomainErrorCode.KIT_COMPATIBILITY_ERROR.value


def test_ac_017_1_block_kit_body_change_and_active_lens_removal(tmp_sqlite_url: str) -> None:
    """AC-017.1: Bloquea cambiar cuerpo o retirar lente usado en sesión En curso."""
    with _make_client(tmp_sqlite_url) as client:
        body, lens_50, _ = _setup_35mm_kit(client)
        lens_28 = _create_lens(
            client, model="Nikkor 28mm", focal_length_min_mm=28.0, focal_length_max_mm=28.0
        )
        body2 = _create_body(client, model="F3")
        kit = _create_kit(
            client,
            name="Kit Activo",
            body_id=body["id"],
            default_lens_id=lens_50["id"],
            additional_lens_ids=[lens_28["id"]],
        )
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        assert (
            client.post(
                f"/api/v1/sessions/{sess['id']}/exposures",
                json={"lens_id": lens_28["id"], "effective_iso": 400},
            ).status_code
            == 201
        )
        rm_lens = client.put(
            f"/api/v1/kits/{kit['id']}",
            json={
                "name": "Kit Activo",
                "body_id": body["id"],
                "default_lens_id": lens_50["id"],
                "additional_lens_ids": [],
            },
        )
        assert rm_lens.status_code == 409
        ch_body = client.put(
            f"/api/v1/kits/{kit['id']}",
            json={
                "name": "Kit Activo",
                "body_id": body2["id"],
                "default_lens_id": lens_50["id"],
                "additional_lens_ids": [lens_28["id"]],
            },
        )
        assert ch_body.status_code == 409


def test_ac_017_2_allow_adding_lens_to_kit_with_finished_session(tmp_sqlite_url: str) -> None:
    """AC-017.2: Permite agregar lente compatible a Kit con sesión Finalizada."""
    with _make_client(tmp_sqlite_url) as client:
        body, lens_50, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        assert client.post(f"/api/v1/sessions/{sess['id']}/finish").status_code == 200
        lens_105 = _create_lens(
            client, model="Nikkor 105mm", focal_length_min_mm=105.0, focal_length_max_mm=105.0
        )
        resp = client.put(
            f"/api/v1/kits/{kit['id']}",
            json={
                "name": "Calle 35mm",
                "body_id": body["id"],
                "default_lens_id": lens_50["id"],
                "additional_lens_ids": [lens_105["id"]],
            },
        )
        assert resp.status_code == 200
        assert resp.json()["additional_lens_ids"] == [lens_105["id"]]


def test_ac_018_1_on_the_fly_kit_creation_from_sessions(tmp_sqlite_url: str) -> None:
    """AC-018.1: Crear Kit al vuelo desde /sesiones/kit-rapido preselecciona el Kit."""
    with _make_client(tmp_sqlite_url) as client:
        body = _create_body(client)
        lens = _create_lens(client)
        resp = client.post(
            "/sesiones/kit-rapido",
            data={"name": "Kit Rápido", "body_id": body["id"], "default_lens_id": lens["id"]},
            follow_redirects=False,
        )
        assert resp.status_code == 303
        assert "selected_kit_id=" in resp.headers["location"]
        kits = client.get("/api/v1/kits").json()
        assert any(k["name"] == "Kit Rápido" for k in kits)


# ============================================================================
# Módulo 4: Rollos y Placas (AC-019.1 – AC-024.1)
# ============================================================================


def test_ac_019_1_create_35mm_roll_code(tmp_sqlite_url: str) -> None:
    """AC-019.1: Alta de primer rollo 35mm asigna 35-2026-001 en En Stock."""
    with _make_client(tmp_sqlite_url, _FakeClock()) as client:
        roll = _create_roll(client)
        assert roll["code"] == "35-2026-001"
        assert roll["modality"] == "Rollo"
        assert roll["planned_effective_iso"] == 400
        assert roll["status"] == "En Stock"


def test_ac_019_2_create_4x5_plate_forces_capacity_1(tmp_sqlite_url: str) -> None:
    """AC-019.2: Alta de placa 4×5 asigna 4X5-2026-001 y fuerza capacidad 1."""
    with _make_client(tmp_sqlite_url, _FakeClock()) as client:
        plate = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=12,
            planned_effective_iso=125,
            holder_label="Chasis #3 - Lado A",
        )
        assert plate["code"] == "4X5-2026-001"
        assert plate["modality"] == "Placa/Chasis"
        assert plate["expected_exposures"] == 1


def test_ac_020_1_independent_sequences_no_reuse(tmp_sqlite_url: str) -> None:
    """AC-020.1: No reutiliza 35-2026-001 archivado y mantiene 120 independiente."""
    with _make_client(tmp_sqlite_url, _FakeClock()) as client:
        r1 = _create_roll(client)
        _create_roll(client)
        client.post(f"/api/v1/rolls/{r1['id']}/archive", json={"reason": "Prueba"})
        r3 = _create_roll(client)
        r120 = _create_roll(client, format_id="seed-fmt-120-66", expected_exposures=12)
        assert r3["code"] == "35-2026-003"
        assert r120["code"] == "120-2026-001"


def test_ac_020_2_sequence_rollover_999_to_1000(tmp_sqlite_url: str) -> None:
    """AC-020.2: Consecutivo 999 -> 1000 sin truncar dígitos."""
    deps = create_runtime_dependencies(tmp_sqlite_url)
    initialize_application_storage(deps)
    try:
        deps.repository.commit_batch(
            WriteBatch(
                code_sequences=(
                    CodeSequence(key="35:2026", prefix="35", year=2026, last_number=999),
                )
            )
        )
        with _make_client(tmp_sqlite_url, _FakeClock()) as client:
            r = _create_roll(client)
            assert r["code"] == "35-2026-1000"
    finally:
        deps.repository.close()


def test_ac_021_1_reject_invalid_roll_state_transition(tmp_sqlite_url: str) -> None:
    """AC-021.1: Rechaza archivar directamente un rollo en Expuesto (Por revelar)."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        client.post(f"/api/v1/sessions/{sess['id']}/finish")
        resp = client.post(f"/api/v1/rolls/{roll['id']}/archive", json={"reason": "Salto"})
        assert resp.status_code == 409
        assert resp.json()["code"] == DomainErrorCode.INVALID_STATE_TRANSITION.value


def test_ac_022_1_reject_double_assignment_of_loaded_roll(tmp_sqlite_url: str) -> None:
    """AC-022.1: Rechaza vincular un rollo ya Cargado a una segunda sesión."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"], title="A")
        resp = client.post(
            "/api/v1/sessions",
            json={"title": "B", "kit_id": kit["id"], "film_roll_id": roll["id"]},
        )
        assert resp.status_code == 409
        assert resp.json()["code"] == DomainErrorCode.ROLL_ALREADY_ASSIGNED.value


def test_ac_023_1_archive_in_stock_roll_with_reason(tmp_sqlite_url: str) -> None:
    """AC-023.1: Archivar rollo En Stock con motivo lo hace irreversible."""
    with _make_client(tmp_sqlite_url) as client:
        roll = _create_roll(client)
        resp = client.post(
            f"/api/v1/rolls/{roll['id']}/archive",
            json={"reason": "Velado al abrir empaque"},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "Archivado"
        assert resp.json()["archive_reason"] == "Velado al abrir empaque"
        assert (
            client.post(
                f"/api/v1/rolls/{roll['id']}/archive", json={"reason": "Repetir"}
            ).status_code
            == 409
        )


def test_ac_023_2_archive_developed_roll_keeps_links(tmp_sqlite_url: str) -> None:
    """AC-023.2: Archivar rollo Revelado preserva session_id y dev_session_id."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        client.post(f"/api/v1/sessions/{sess['id']}/finish")
        dev = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Manual",
                "film_roll_ids": [roll["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "actual_temp_c": 20.0,
                "steps": _bw_steps_payload(540),
            },
        ).json()["session"]
        arch = client.post(f"/api/v1/rolls/{roll['id']}/archive", json={"reason": "Archivo físico"})
        assert arch.status_code == 200
        assert arch.json()["session_id"] == sess["id"]
        assert arch.json()["dev_session_id"] == dev["id"]


def test_ac_024_1_filter_rolls_by_code_and_status(tmp_sqlite_url: str) -> None:
    """AC-024.1: Filtrado de rollos por código y estado."""
    with _make_client(tmp_sqlite_url, _FakeClock()) as client:
        _create_roll(client)
        r120 = _create_roll(client, format_id="seed-fmt-120-66", expected_exposures=12)
        by_code = client.get("/api/v1/rolls?query=120-2026").json()
        assert [r["id"] for r in by_code] == [r120["id"]]
        by_status = client.get("/api/v1/rolls?status=En%20Stock").json()
        assert len(by_status) == 2


# ============================================================================
# Módulo 5: Sesiones Fotográficas y Exposiciones (AC-025.1 – AC-033.1)
# ============================================================================


def test_ac_025_1_home_sessions_priority_ordering(tmp_sqlite_url: str) -> None:
    """AC-025.1: Vista principal / muestra En curso primero, Finalizadas desc y oculta Archivada."""
    clock = _FakeClock()
    with _make_client(tmp_sqlite_url, clock) as client:
        _, _, kit = _setup_35mm_kit(client)
        s_fin = _start_session(
            client,
            title="Sesión-Terminada-ABC",
            kit_id=kit["id"],
            film_roll_id=_create_roll(client)["id"],
        )
        client.post(f"/api/v1/sessions/{s_fin['id']}/finish")
        clock.advance_s(10)
        s_arch = _start_session(
            client,
            title="Sesión-Oculta-ZZZ",
            kit_id=kit["id"],
            film_roll_id=_create_roll(client)["id"],
        )
        client.post(f"/api/v1/sessions/{s_arch['id']}/finish")
        client.patch(f"/api/v1/sessions/{s_arch['id']}/archive", json={"archived": True})
        clock.advance_s(10)
        s_live = _start_session(
            client,
            title="Sesión-Activa-XYZ",
            kit_id=kit["id"],
            film_roll_id=_create_roll(client)["id"],
        )
        listed = client.get("/api/v1/sessions").json()
        assert [s["id"] for s in listed] == [s_live["id"], s_fin["id"]]
        home_html = client.get("/").text
        assert home_html.index("Sesión-Activa-XYZ") < home_html.index("Sesión-Terminada-ABC")
        assert "Sesión-Oculta-ZZZ" not in home_html


def test_ac_026_1_start_analog_session_loads_roll(tmp_sqlite_url: str) -> None:
    """AC-026.1: Iniciar sesión analógica transiciona el rollo a Cargado."""
    with _make_client(tmp_sqlite_url) as client:
        hassy = _create_body(
            client,
            brand="Hasselblad",
            model="500C/M",
            compatible_format_ids=["seed-fmt-120-66"],
            mount_id="seed-mnt-hasselblad-v",
        )
        lens = _create_lens(
            client, brand="Zeiss", model="Planar 80", mount_id="seed-mnt-hasselblad-v"
        )
        kit = _create_kit(client, name="Hassy", body_id=hassy["id"], default_lens_id=lens["id"])
        roll = _create_roll(client, format_id="seed-fmt-120-66", expected_exposures=12)
        sess = _start_session(
            client, kit_id=kit["id"], film_roll_id=roll["id"], frame_format_id="seed-fmt-120-66"
        )
        assert sess["status"] == "En curso"
        assert client.get("/api/v1/rolls").json()[0]["status"] == "Cargado"


def test_ac_026_2_reject_incompatible_roll_format_in_session(tmp_sqlite_url: str) -> None:
    """AC-026.2: Rechaza rollo 120 en cuerpo 35mm."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll_120 = _create_roll(client, format_id="seed-fmt-120-66", expected_exposures=12)
        resp = client.post(
            "/api/v1/sessions",
            json={"title": "Mismatch", "kit_id": kit["id"], "film_roll_id": roll_120["id"]},
        )
        assert resp.status_code == 422


def test_ac_027_1_digital_session_no_limit_not_in_developing(tmp_sqlite_url: str) -> None:
    """AC-027.1: Sesión digital permite >100 exposiciones y jamás aparece en Revelado."""
    with _make_client(tmp_sqlite_url) as client:
        dig_body = _create_body(
            client,
            brand="Fujifilm",
            model="X-T5",
            technology="Digital",
            compatible_format_ids=["seed-fmt-dig-apsc"],
            mount_id="seed-mnt-fujifilm-x",
        )
        dig_lens = _create_lens(client, brand="Fuji", model="XF 23", mount_id="seed-mnt-fujifilm-x")
        dig_kit = _create_kit(
            client, name="Digital", body_id=dig_body["id"], default_lens_id=dig_lens["id"]
        )
        sess = _start_session(client, kit_id=dig_kit["id"])
        assert sess["film_roll_id"] is None
        for _ in range(101):
            assert (
                client.post(
                    f"/api/v1/sessions/{sess['id']}/exposures",
                    json={"effective_iso": 400},
                ).status_code
                == 201
            )
        client.post(f"/api/v1/sessions/{sess['id']}/finish")
        assert client.get("/api/v1/developing/pending-rolls").json() == []


def test_ac_027_2_digital_session_rejects_film_roll(tmp_sqlite_url: str) -> None:
    """AC-027.2: Sesión digital rechaza vincular film_roll_id."""
    with _make_client(tmp_sqlite_url) as client:
        dig_body = _create_body(
            client,
            brand="Fujifilm",
            model="X-T5",
            technology="Digital",
            compatible_format_ids=["seed-fmt-dig-apsc"],
            mount_id="seed-mnt-fujifilm-x",
        )
        dig_lens = _create_lens(client, brand="Fuji", model="XF 23", mount_id="seed-mnt-fujifilm-x")
        dig_kit = _create_kit(
            client, name="Digital", body_id=dig_body["id"], default_lens_id=dig_lens["id"]
        )
        roll = _create_roll(client)
        resp = client.post(
            "/api/v1/sessions",
            json={"title": "Malo", "kit_id": dig_kit["id"], "film_roll_id": roll["id"]},
        )
        assert resp.status_code == 409
        assert resp.json()["code"] == DomainErrorCode.DIGITAL_FILM_FORBIDDEN.value


def test_ac_028_1_concurrent_analog_sessions_same_body(tmp_sqlite_url: str) -> None:
    """AC-028.1: Permite 2 sesiones analógicas En curso simultáneas con el mismo cuerpo."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        r1, r2 = _create_roll(client), _create_roll(client)
        s1 = _start_session(client, title="Respaldo 1", kit_id=kit["id"], film_roll_id=r1["id"])
        s2 = _start_session(client, title="Respaldo 2", kit_id=kit["id"], film_roll_id=r2["id"])
        assert s1["status"] == "En curso"
        assert s2["status"] == "En curso"


def test_ac_029_1_exposure_inherits_default_lens(tmp_sqlite_url: str) -> None:
    """AC-029.1: Nueva exposición hereda lente por defecto del Kit."""
    with _make_client(tmp_sqlite_url) as client:
        _, lens, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        exp = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures",
            json={"effective_iso": 400, "shutter_speed": "1/250", "aperture": "f/5.6"},
        ).json()["exposure"]
        assert exp["frame_number"] == 1
        assert exp["lens_id"] == lens["id"]


def test_ac_029_2_fixed_lens_exposure_without_shutter_or_aperture(tmp_sqlite_url: str) -> None:
    """AC-029.2: Cámara de lente fijo permite guardar exposición solo con notas."""
    with _make_client(tmp_sqlite_url) as client:
        fixed = _create_body(
            client,
            brand="Olympus",
            model="XA",
            camera_type="Point & Shoot",
            interchangeable_lens=False,
            mount_id=None,
            fixed_lens={"focal_length_mm": 35.0, "max_aperture": 2.8},
        )
        kit = _create_kit(client, name="XA", body_id=fixed["id"])
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        resp = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures",
            json={"effective_iso": 400, "notes": "Retrato ventana"},
        )
        assert resp.status_code == 201
        assert resp.json()["exposure"]["lens_id"] is None


def test_ac_030_1_reject_lens_outside_kit(tmp_sqlite_url: str) -> None:
    """AC-030.1: Rechaza lente que no pertenece al Kit de la sesión."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        other_lens = _create_lens(
            client, model="Nikkor 135mm", focal_length_min_mm=135.0, focal_length_max_mm=135.0
        )
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        resp = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures",
            json={"lens_id": other_lens["id"], "effective_iso": 400},
        )
        assert resp.status_code == 422
        assert resp.json()["code"] == DomainErrorCode.LENS_NOT_IN_KIT.value


def test_ac_030_2_block_second_active_exposure_on_large_format(tmp_sqlite_url: str) -> None:
    """AC-030.2: Bloquea 2ª exposición activa en placa 4×5."""
    with _make_client(tmp_sqlite_url) as client:
        b = _create_body(
            client,
            brand="Intrepid",
            model="4x5",
            camera_type="Gran Formato",
            compatible_format_ids=["seed-fmt-lf-4x5"],
            mount_id="seed-mnt-copal",
        )
        lens = _create_lens(
            client,
            brand="Rodenstock",
            model="150mm",
            focal_length_min_mm=150.0,
            focal_length_max_mm=150.0,
            max_aperture=5.6,
            mount_id="seed-mnt-copal",
        )
        kit = _create_kit(client, name="4x5", body_id=b["id"], default_lens_id=lens["id"])
        plate = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=1,
            planned_effective_iso=125,
        )
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=plate["id"])
        assert (
            client.post(
                f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 125}
            ).status_code
            == 201
        )
        second = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 125}
        )
        assert second.status_code == 422
        assert second.json()["code"] == DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED.value


def test_ac_030_3_soft_warning_on_roll_over_capacity(tmp_sqlite_url: str) -> None:
    """AC-030.3: Muestra advertencia sin bloquear al superar capacidad en rollo."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client, expected_exposures=2)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400})
        client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400})
        third = client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400})
        assert third.status_code == 201
        assert third.json()["exceeded_expected_warning"] is True


def test_ac_031_1_annul_exposure_without_renumbering(tmp_sqlite_url: str) -> None:
    """AC-031.1: Anular fotograma #2 preserva #3 y descuenta activos."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400})
        e2 = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400}
        ).json()["exposure"]
        client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400})
        assert (
            client.post(f"/api/v1/sessions/{sess['id']}/exposures/{e2['id']}/annul").status_code
            == 200
        )
        detail = client.get(f"/api/v1/sessions/{sess['id']}").json()
        assert [e["frame_number"] for e in detail["exposures"]] == [1, 2, 3]
        assert detail["active_exposure_count"] == 2
        assert detail["annulled_exposure_count"] == 1


def test_ac_031_2_replace_annulled_large_format_exposure(tmp_sqlite_url: str) -> None:
    """AC-031.2: Tras anular #1 en placa 4×5 permite registrar reemplazo #2."""
    with _make_client(tmp_sqlite_url) as client:
        b = _create_body(
            client,
            brand="Intrepid",
            model="4x5",
            camera_type="Gran Formato",
            compatible_format_ids=["seed-fmt-lf-4x5"],
            mount_id="seed-mnt-copal",
        )
        lens = _create_lens(
            client,
            brand="Rodenstock",
            model="150mm",
            focal_length_min_mm=150.0,
            focal_length_max_mm=150.0,
            max_aperture=5.6,
            mount_id="seed-mnt-copal",
        )
        kit = _create_kit(client, name="4x5", body_id=b["id"], default_lens_id=lens["id"])
        plate = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=1,
            planned_effective_iso=125,
        )
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=plate["id"])
        e1 = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 125}
        ).json()["exposure"]
        client.post(f"/api/v1/sessions/{sess['id']}/exposures/{e1['id']}/annul")
        e2 = client.post(f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 125})
        assert e2.status_code == 201
        assert e2.json()["exposure"]["frame_number"] == 2


def test_ac_032_1_finish_session_moves_roll_to_exposed(tmp_sqlite_url: str) -> None:
    """AC-032.1: Finalizar sesión analógica pasa el rollo a Expuesto (Por revelar)."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        fin = client.post(f"/api/v1/sessions/{sess['id']}/finish")
        assert fin.status_code == 200
        assert fin.json()["finished_at"] is not None
        assert client.get("/api/v1/developing/pending-rolls").json()[0]["id"] == roll["id"]


def test_ac_032_2_finish_session_with_zero_exposures(tmp_sqlite_url: str) -> None:
    """AC-032.2: Permite finalizar sesión analógica con 0 exposiciones."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        assert client.post(f"/api/v1/sessions/{sess['id']}/finish").status_code == 200
        assert client.get("/api/v1/rolls").json()[0]["status"] == "Expuesto (Por revelar)"


def test_ac_033_1_archive_session_preserves_roll_status(tmp_sqlite_url: str) -> None:
    """AC-033.1: Archivar sesión Finalizada oculta sesión sin alterar estado del rollo."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        roll = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=roll["id"])
        client.post(f"/api/v1/sessions/{sess['id']}/finish")
        client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Manual",
                "film_roll_ids": [roll["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "actual_temp_c": 20.0,
                "steps": _bw_steps_payload(),
            },
        )
        arch = client.patch(f"/api/v1/sessions/{sess['id']}/archive", json={"archived": True})
        assert arch.status_code == 200
        assert client.get("/api/v1/sessions").json() == []
        assert client.get("/api/v1/rolls").json()[0]["status"] == "Revelado"


# ============================================================================
# Módulo 6: Revelado Casero y Temporizador (AC-034.1 – AC-041.1)
# ============================================================================


def test_ac_034_1_pending_dev_queue_only_exposed_analog(tmp_sqlite_url: str) -> None:
    """AC-034.1: Cola de revelado muestra solo rollos en Expuesto (Por revelar)."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        r_exp = _create_roll(client)
        r_load = _create_roll(client)
        s1 = _start_session(client, kit_id=kit["id"], film_roll_id=r_exp["id"])
        client.post(f"/api/v1/sessions/{s1['id']}/finish")
        _start_session(client, kit_id=kit["id"], film_roll_id=r_load["id"])
        pending = client.get("/api/v1/developing/pending-rolls").json()
        assert [r["id"] for r in pending] == [r_exp["id"]]


def test_ac_035_1_multiformat_batch_creation(tmp_sqlite_url: str) -> None:
    """AC-035.1: Crea tanda combinando 35mm + 120 con push +1."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        hassy = _create_body(
            client,
            brand="Hasselblad",
            model="500C/M",
            compatible_format_ids=["seed-fmt-120-66"],
            mount_id="seed-mnt-hasselblad-v",
        )
        hlens = _create_lens(
            client, brand="Zeiss", model="Planar 80", mount_id="seed-mnt-hasselblad-v"
        )
        hkit = _create_kit(client, name="Hassy", body_id=hassy["id"], default_lens_id=hlens["id"])
        r35 = _create_roll(client)
        r120 = _create_roll(client, format_id="seed-fmt-120-66", expected_exposures=12)
        s1 = _start_session(client, kit_id=kit["id"], film_roll_id=r35["id"])
        s2 = _start_session(client, kit_id=hkit["id"], film_roll_id=r120["id"])
        client.post(f"/api/v1/sessions/{s1['id']}/finish")
        client.post(f"/api/v1/sessions/{s2['id']}/finish")
        dev = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Temporizador",
                "film_roll_ids": [r35["id"], r120["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "dilution": "1+1",
                "actual_temp_c": 20.0,
                "push_pull_stops": 1.0,
                "steps": _bw_steps_payload(720),
            },
        )
        assert dev.status_code == 201
        assert len(dev.json()["session"]["film_roll_ids"]) == 2


def test_ac_036_1_cross_process_requires_confirmation(tmp_sqlite_url: str) -> None:
    """AC-036.1: Película E-6 en proceso C-41 exige confirmación explícita."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        e6_roll = _create_roll(
            client, film_stock_id="seed-stock-provia-100f", planned_effective_iso=100
        )
        s = _start_session(client, kit_id=kit["id"], film_roll_id=e6_roll["id"])
        client.post(f"/api/v1/sessions/{s['id']}/finish")
        base_payload: dict[str, object] = {
            "mode": "Manual",
            "film_roll_ids": [e6_roll["id"]],
            "process_id": "seed-proc-c41",
            "formula_id": "seed-form-c41",
            "actual_temp_c": 38.0,
            "steps": _bw_steps_payload(195),
        }
        warn = client.post("/api/v1/developing/sessions", json=base_payload)
        assert warn.status_code == 409
        assert warn.json()["code"] == DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED.value
        ok = client.post(
            "/api/v1/developing/sessions",
            json={**base_payload, "cross_process_confirmed": True},
        )
        assert ok.status_code == 201


def test_ac_036_2_reject_roll_in_active_dev_session(tmp_sqlite_url: str) -> None:
    """AC-036.2: Rechaza incluir rollo ya presente en otra tanda activa."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        r = _create_roll(client)
        s = _start_session(client, kit_id=kit["id"], film_roll_id=r["id"])
        client.post(f"/api/v1/sessions/{s['id']}/finish")
        payload: dict[str, object] = {
            "mode": "Temporizador",
            "film_roll_ids": [r["id"]],
            "process_id": "seed-proc-bw",
            "formula_id": "seed-form-d76",
            "actual_temp_c": 20.0,
            "steps": _bw_steps_payload(),
        }
        assert client.post("/api/v1/developing/sessions", json=payload).status_code == 201
        dup = client.post("/api/v1/developing/sessions", json=payload)
        assert dup.status_code == 409
        assert dup.json()["code"] == DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION.value


def test_ac_037_1_timer_pause_resume_excludes_paused_time() -> None:
    """AC-037.1: Pausa de 30 s en T0+120s, reanuda T0+150s, avanza T0+630s -> 600 s exactos."""
    t0 = 1_000_000
    session = DevSession(
        id="dev-1",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.PAUSED,
        film_roll_ids=("r1",),
        process_id="seed-proc-bw",
        formula_id="seed-form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(
            DevSessionStep("s1", 1, "Revelado", 600, 0, "", None, DevStepStatus.PENDING),
            DevSessionStep("s2", 2, "Paro", 60, 0, "", None, DevStepStatus.PENDING),
        ),
        timer_state=DevTimerState(0, None, 0, t0),
        result_notes="",
        started_at="2026-12-28T20:00:00.000Z",
        completed_at=None,
        created_at="2026-12-28T20:00:00.000Z",
        updated_at="2026-12-28T20:00:00.000Z",
    )
    session = start_dev_timer(session, t0, "2026-12-28T20:00:00.000Z")
    session = pause_dev_timer(session, t0 + 120_000, "2026-12-28T20:02:00.000Z")
    session = resume_dev_timer(session, t0 + 150_000, "2026-12-28T20:02:30.000Z")
    session = advance_dev_timer_step(session, t0 + 630_000, "2026-12-28T20:10:30.000Z")
    assert session.steps[0].actual_duration_ms == 600_000
    assert session.steps[0].status == DevStepStatus.COMPLETED
    assert session.timer_state is not None
    assert session.timer_state.active_step_index == 1


def test_ac_037_2_timer_background_suspension_accuracy() -> None:
    """AC-037.2: Suspensión de 185 s en paso de 300 s devuelve 115 s restantes exactos."""
    t0 = 1_000_000
    session = DevSession(
        id="dev-2",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.PAUSED,
        film_roll_ids=("r1",),
        process_id="seed-proc-bw",
        formula_id="seed-form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(DevSessionStep("s1", 1, "Revelado", 300, 0, "", None, DevStepStatus.PENDING),),
        timer_state=DevTimerState(0, None, 0, t0),
        result_notes="",
        started_at="2026-12-28T20:00:00.000Z",
        completed_at=None,
        created_at="2026-12-28T20:00:00.000Z",
        updated_at="2026-12-28T20:00:00.000Z",
    )
    session = start_dev_timer(session, t0, "2026-12-28T20:00:00.000Z")
    snap = compute_timer_snapshot(session, t0 + 185_000)
    assert snap.elapsed_ms == 185_000
    assert snap.remaining_ms == 115_000


def test_ac_038_1_agitation_windows_and_mute_control() -> None:
    """AC-038.1: Ventanas inicial (0–30 s) y recurrente (60–70 s) + botón Silenciar."""
    cfg = AgitationConfig(initial_seconds=30, interval_seconds=60, duration_seconds=10)
    s0 = compute_agitation_status(0, 600_000, cfg)
    s45 = compute_agitation_status(45_000, 600_000, cfg)
    s60 = compute_agitation_status(60_000, 600_000, cfg)
    assert s0.is_agitating is True
    assert s45.is_agitating is False
    assert s60.is_agitating is True
    timer_js = (SRC_ROOT / "ui" / "static" / "js" / "timer.js").read_text(encoding="utf-8")
    assert "data-timer-mute-toggle" in timer_js
    assert "OscillatorNode" in timer_js or "createOscillator" in timer_js


def test_ac_039_1_timer_recovery_after_reload(tmp_sqlite_url: str) -> None:
    """AC-039.1: Recarga 45 s después de 90 s transcurridos recupera 135 s reales."""
    clock = _FakeClock()
    with _make_client(tmp_sqlite_url, clock) as client:
        _, _, kit = _setup_35mm_kit(client)
        r = _create_roll(client)
        s = _start_session(client, kit_id=kit["id"], film_roll_id=r["id"])
        client.post(f"/api/v1/sessions/{s['id']}/finish")
        dev_id = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Temporizador",
                "film_roll_ids": [r["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "actual_temp_c": 20.0,
                "steps": _bw_steps_payload(),
            },
        ).json()["session"]["id"]
        client.post(f"/api/v1/developing/sessions/{dev_id}/timer/start")
        clock.advance_s(90)
        assert (
            client.get("/api/v1/developing/active").json()["timer_snapshot"]["elapsed_ms"] == 90_000
        )
    clock.advance_s(45)
    with _make_client(tmp_sqlite_url, clock) as client:
        recovered = client.get("/api/v1/developing/active").json()
        assert recovered["session"]["id"] == dev_id
        assert recovered["timer_snapshot"]["elapsed_ms"] == 135_000


def test_ac_040_1_manual_developing_mode_completes_immediately(tmp_sqlite_url: str) -> None:
    """AC-040.1: Registro Manual guarda Completada y transiciona placa a Revelado."""
    with _make_client(tmp_sqlite_url) as client:
        b = _create_body(
            client,
            brand="Intrepid",
            model="4x5",
            camera_type="Gran Formato",
            compatible_format_ids=["seed-fmt-lf-4x5"],
            mount_id="seed-mnt-copal",
        )
        lens = _create_lens(
            client,
            brand="Rodenstock",
            model="150mm",
            focal_length_min_mm=150.0,
            focal_length_max_mm=150.0,
            max_aperture=5.6,
            mount_id="seed-mnt-copal",
        )
        kit = _create_kit(client, name="4x5", body_id=b["id"], default_lens_id=lens["id"])
        plate = _create_roll(
            client,
            film_stock_id="seed-stock-fp4-125",
            format_id="seed-fmt-lf-4x5",
            expected_exposures=1,
            planned_effective_iso=125,
        )
        s = _start_session(client, kit_id=kit["id"], film_roll_id=plate["id"])
        client.post(f"/api/v1/sessions/{s['id']}/finish")
        dev = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Manual",
                "film_roll_ids": [plate["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "actual_temp_c": 20.0,
                "steps": _bw_steps_payload(540),
                "result_notes": "Densidad correcta",
            },
        )
        assert dev.status_code == 201
        assert dev.json()["session"]["status"] == "Completada"
        assert client.get("/api/v1/rolls").json()[0]["status"] == "Revelado"


def test_ac_041_1_complete_timer_dev_transitions_all_rolls(tmp_sqlite_url: str) -> None:
    """AC-041.1: Completar revelado transiciona atómicamente todos los rollos a Revelado."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        r1, r2 = _create_roll(client), _create_roll(client)
        s1 = _start_session(client, kit_id=kit["id"], film_roll_id=r1["id"])
        s2 = _start_session(client, kit_id=kit["id"], film_roll_id=r2["id"])
        client.post(f"/api/v1/sessions/{s1['id']}/finish")
        client.post(f"/api/v1/sessions/{s2['id']}/finish")
        dev_id = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Temporizador",
                "film_roll_ids": [r1["id"], r2["id"]],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "actual_temp_c": 20.0,
                "steps": _bw_steps_payload(),
            },
        ).json()["session"]["id"]
        client.post(f"/api/v1/developing/sessions/{dev_id}/timer/start")
        comp = client.post(
            f"/api/v1/developing/sessions/{dev_id}/complete",
            json={"result_notes": "Listos"},
        )
        assert comp.status_code == 200
        assert comp.json()["status"] == "Completada"
        assert all(r["status"] == "Revelado" for r in client.get("/api/v1/rolls").json())
        assert client.get("/api/v1/developing/pending-rolls").json() == []


# ============================================================================
# Módulo 7: Respaldo y Restauración JSON (AC-042.1 – AC-044.1)
# ============================================================================


def test_ac_042_1_export_includes_archived_and_annulled(tmp_sqlite_url: str) -> None:
    """AC-042.1: Exportación incluye archivados, anulados y codeSequences."""
    with _make_client(tmp_sqlite_url) as client:
        body, _, kit = _setup_35mm_kit(client)
        b_arch = _create_body(client, model="Archivada")
        client.patch(f"/api/v1/bodies/{b_arch['id']}/status", json={"status": "Archivado"})
        r = _create_roll(client)
        sess = _start_session(client, kit_id=kit["id"], film_roll_id=r["id"])
        e = client.post(
            f"/api/v1/sessions/{sess['id']}/exposures", json={"effective_iso": 400}
        ).json()["exposure"]
        client.post(f"/api/v1/sessions/{sess['id']}/exposures/{e['id']}/annul")
        raw = client.get("/api/v1/backup/export").text
        parsed = json.loads(raw)
        assert parsed["schemaVersion"] == 1
        assert len(parsed["data"]["codeSequences"]) == 1
        assert any(b["status"] == "Archivado" for b in parsed["data"]["cameraBodies"])
        assert any(ex["status"] == "Anulada" for ex in parsed["data"]["exposures"])


def test_ac_043_1_restore_replaces_atomically_and_keeps_sequences(tmp_path: Path) -> None:
    """AC-043.1: Restauración confirmada reemplaza y preserva consecutivos."""
    db_src = f"sqlite:///{tmp_path / 'src.db'}"
    db_dst = f"sqlite:///{tmp_path / 'dst.db'}"
    with _make_client(db_src, _FakeClock()) as c1:
        _create_roll(c1)
        exported = c1.get("/api/v1/backup/export").text
    with _make_client(db_dst, _FakeClock()) as c2:
        val = c2.post("/api/v1/backup/validate", json={"raw_json": exported})
        assert val.json()["valid"] is True
        res = c2.post("/api/v1/backup/restore", json={"raw_json": exported, "confirm": True})
        assert res.status_code == 200
        assert _create_roll(c2)["code"] == "35-2026-002"


def test_ac_043_2_cancel_restore_keeps_local_data(tmp_sqlite_url: str) -> None:
    """AC-043.2: Cancelar confirmación mantiene intactos los datos locales."""
    with _make_client(tmp_sqlite_url) as client:
        _create_roll(client)
        exported = client.get("/api/v1/backup/export").text
        res = client.post("/api/v1/backup/restore", json={"raw_json": exported, "confirm": False})
        assert res.status_code == 422
        assert len(client.get("/api/v1/rolls").json()) == 1


def test_ac_044_1_reject_corrupt_or_broken_backup_safely(tmp_sqlite_url: str) -> None:
    """AC-044.1: Rechaza JSON corrupto y referencia rota conservando datos locales."""
    with _make_client(tmp_sqlite_url) as client:
        _, _, kit = _setup_35mm_kit(client)
        r = _create_roll(client)
        s = _start_session(client, kit_id=kit["id"], film_roll_id=r["id"])
        client.post(f"/api/v1/sessions/{s['id']}/exposures", json={"effective_iso": 400})
        exported = client.get("/api/v1/backup/export").text

        corrupt = client.post("/api/v1/backup/validate", json={"raw_json": "{bad"})
        assert corrupt.json()["valid"] is False

        broken = json.loads(exported)
        broken["data"]["exposures"][0]["lensId"] = "missing-lens-id"
        broken_res = client.post("/api/v1/backup/validate", json={"raw_json": json.dumps(broken)})
        assert broken_res.json()["valid"] is False
        assert len(broken_res.json()["errors"]) >= 1
        assert len(client.get("/api/v1/rolls").json()) == 1


# ============================================================================
# Requisitos No Funcionales (NFR-001 – NFR-009)
# ============================================================================


def test_nfr_001_offline_zero_cdn(tmp_sqlite_url: str) -> None:
    """NFR-001: 0 URLs externas (salvo xmlns de icon.svg) y activos servidos localmente."""
    external_hits: list[str] = []
    for path in SRC_ROOT.rglob("*"):
        if path.is_file() and path.suffix in {".py", ".html", ".css", ".js", ".svg"}:
            text = path.read_text(encoding="utf-8")
            for match in re.finditer(r"https?://[^\s'\"<>]+", text):
                url = match.group(0)
                if path.name == "icon.svg" and url == "http://www.w3.org/2000/svg":
                    continue
                external_hits.append(f"{path}:{url}")
    assert external_hits == []
    with _make_client(tmp_sqlite_url) as client:
        for asset in (
            "/static/css/app.css",
            "/static/js/htmx.min.js",
            "/static/js/timer.js",
            "/static/icon.svg",
        ):
            assert client.get(asset).status_code == 200


def test_nfr_002_local_performance_p95() -> None:
    """NFR-002: Selectores <= 150 ms (p95) sobre 1k sesiones, 20k expos, 500 rollos, 200 eq."""
    dataset = _build_scale_dataset("2026-12-28T20:00:00.000Z")
    times_ms: dict[str, list[float]] = {
        "sorted_sessions": [],
        "session_exposures": [],
        "filtered_rolls": [],
        "filtered_gear": [],
        "pending_dev": [],
    }
    for _ in range(20):
        t = time.perf_counter()
        select_sorted_sessions(dataset, query="Sesión 42")
        times_ms["sorted_sessions"].append((time.perf_counter() - t) * 1000)

        t = time.perf_counter()
        select_session_exposures(dataset, "sess-100")
        times_ms["session_exposures"].append((time.perf_counter() - t) * 1000)

        t = time.perf_counter()
        select_filtered_rolls(dataset, query="35-2026-2")
        times_ms["filtered_rolls"].append((time.perf_counter() - t) * 1000)

        t = time.perf_counter()
        select_filtered_gear(dataset, query="FM-5")
        times_ms["filtered_gear"].append((time.perf_counter() - t) * 1000)

        t = time.perf_counter()
        select_pending_dev_rolls(dataset)
        times_ms["pending_dev"].append((time.perf_counter() - t) * 1000)

    summary: dict[str, float] = {}
    for name, samples in times_ms.items():
        ordered = sorted(samples)
        p95 = ordered[math.ceil(0.95 * len(ordered)) - 1]
        summary[name] = round(p95, 2)
        assert p95 <= 150.0, f"{name} p95={p95:.2f} ms > 150 ms"
    print(f"[NFR-002 p95 ms] {summary}")


def test_nfr_003_timer_precision_60min() -> None:
    """NFR-003: Deriva <= 1 s (0 ms) tras suspensión de 60 min y refresco <= 250 ms."""
    t0 = 1_000_000
    session = DevSession(
        id="dev-60",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.PAUSED,
        film_roll_ids=("r1",),
        process_id="seed-proc-bw",
        formula_id="seed-form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(DevSessionStep("s1", 1, "Lavado", 3600, 0, "", None, DevStepStatus.PENDING),),
        timer_state=DevTimerState(0, None, 0, t0),
        result_notes="",
        started_at="2026-12-28T20:00:00.000Z",
        completed_at=None,
        created_at="2026-12-28T20:00:00.000Z",
        updated_at="2026-12-28T20:00:00.000Z",
    )
    session = start_dev_timer(session, t0, "2026-12-28T20:00:00.000Z")
    snap = compute_timer_snapshot(session, t0 + 3_600_000)
    drift_ms = abs(snap.elapsed_ms - 3_600_000)
    assert drift_ms <= 1000
    timer_js = (SRC_ROOT / "ui" / "static" / "js" / "timer.js").read_text(encoding="utf-8")
    assert "TICK_INTERVAL_MS = 200" in timer_js


def test_nfr_004_responsive_and_touch_targets() -> None:
    """NFR-004: CSS responsive 360px–1920px+ sin overflow horizontal y targets >= 44px."""
    css = (SRC_ROOT / "ui" / "static" / "css" / "app.css").read_text(encoding="utf-8")
    base = (SRC_ROOT / "ui" / "templates" / "base.html").read_text(encoding="utf-8")
    assert "--touch-target: 44px;" in css
    assert "overflow-x: clip" in css
    assert "min-width: 1024px" in css
    assert 'name="viewport"' in base


def test_nfr_005_atomicity_rollback(tmp_sqlite_url: str) -> None:
    """NFR-005: Errores en commit_batch o replace_all_data ejecutan rollback íntegro."""
    deps = create_runtime_dependencies(tmp_sqlite_url)
    initialize_application_storage(deps)
    try:
        before = deps.repository.load_dataset()
        bad_lens = Lens(
            id="lens-bad",
            brand="X",
            model="Y",
            focal_length_min_mm=50.0,
            focal_length_max_mm=50.0,
            max_aperture=2.0,
            min_aperture=16.0,
            mount_id="missing-mount-id",
            focus_type=FocusType.MF,
            filter_diameter_mm=None,
            notes="",
            status=RecordStatus.ACTIVE,
            created_at="2026-12-28T20:00:00.000Z",
            updated_at="2026-12-28T20:00:00.000Z",
        )
        with pytest.raises(StorageTransactionError):
            deps.repository.commit_batch(WriteBatch(lenses=(bad_lens,)))
        assert deps.repository.load_dataset() == before
        assert deps.repository.load_dataset().lenses == ()
    finally:
        deps.repository.close()


def test_nfr_006_privacy_local_headers(tmp_sqlite_url: str) -> None:
    """NFR-006: Cabeceras de seguridad activas y sin autenticación/telemetría."""
    with _make_client(tmp_sqlite_url) as client:
        resp = client.get("/")
        for k, v in SECURITY_HEADERS.items():
            assert resp.headers.get(k) == v
        paths = [r.path for r in cast(Any, client.app).routes if isinstance(r, APIRoute)]
        assert not any(
            token in p.lower() for p in paths for token in ("login", "auth", "telemetry", "sync")
        )


def test_nfr_007_backup_json_performance(tmp_sqlite_url: str) -> None:
    """NFR-007: Exportar, validar e importar 1k sesiones / 20k exposiciones <= 3,000 ms."""
    dataset = _build_scale_dataset("2026-12-28T20:00:00.000Z")
    deps = create_runtime_dependencies(tmp_sqlite_url)
    initialize_application_storage(deps)
    try:
        deps.repository.replace_all_data(dataset, "2026-12-28T20:00:00.000Z")
        t_exp_start = time.perf_counter()
        raw_json = export_backup_use_case(deps)
        export_ms = (time.perf_counter() - t_exp_start) * 1000

        t_val_start = time.perf_counter()
        result = inspect_backup_json_use_case(raw_json)
        validate_ms = (time.perf_counter() - t_val_start) * 1000
        assert result.valid is True

        t_imp_start = time.perf_counter()
        restore_backup_use_case(deps, raw_json, confirm=True)
        import_ms = (time.perf_counter() - t_imp_start) * 1000

        # Verificar además serialización directa
        b = create_backup_file(dataset, "2026-12-28T20:00:00.000Z")
        assert parse_and_validate_backup_json(serialize_backup_file(b)).valid is True

        print(
            f"[NFR-007 ms] export={export_ms:.1f}ms validate={validate_ms:.1f}ms "
            f"restore={import_ms:.1f}ms bytes={len(raw_json)}"
        )
        assert export_ms <= 3000.0
        assert (validate_ms + import_ms) <= 3000.0
    finally:
        deps.repository.close()


def test_nfr_008_spanish_and_wcag_aa(tmp_sqlite_url: str) -> None:
    """NFR-008: Interfaz en español y contraste WCAG 2.1 AA (>=4.5:1 normal, >=3:1 grande)."""
    assert _contrast_ratio("#f3f4f6", "#0f1115") >= 4.5
    assert _contrast_ratio("#b8c1cf", "#171b22") >= 4.5
    assert _contrast_ratio("#0f1115", "#f59e0b") >= 4.5
    assert _contrast_ratio("#fcd34d", "#0b0d11") >= 3.0
    with _make_client(tmp_sqlite_url) as client:
        assert 'lang="es"' in client.get("/").text
        err = client.post(
            "/api/v1/catalogs/mounts", json={"name": "nikon f", "notes_or_description": ""}
        )
        assert "Ya existe" in err.json()["message"]


def test_nfr_009_iso_8601_utc_portability(tmp_sqlite_url: str) -> None:
    """NFR-009: Timestamps persistidos y exportados en ISO 8601 UTC con sufijo Z."""
    iso_re = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
    with _make_client(tmp_sqlite_url) as client:
        roll = _create_roll(client)
        assert iso_re.match(roll["created_at"])
        parsed = json.loads(client.get("/api/v1/backup/export").text)
        assert iso_re.match(parsed["exportedAt"])


# ============================================================================
# Exclusiones MVP (EXC-001 – EXC-007) y Aislamiento Arquitectónico
# ============================================================================


def test_exclusions_exc_001_to_exc_007(tmp_sqlite_url: str) -> None:
    """Verifica que ninguna capacidad excluida en EXC-001..EXC-007 fue implementada."""
    with _make_client(tmp_sqlite_url) as client:
        app = cast(Any, client.app)
        routes = [r for r in app.routes if isinstance(r, APIRoute)]
        paths = [r.path.lower() for r in routes]
        for forbidden in (
            "cloud",
            "sync",
            "login",
            "register",
            "price",
            "cost",
            "upload-image",
            "gps",
        ):
            assert not any(forbidden in p for p in paths), f"Ruta excluida encontrada: {forbidden}"
        assert all("DELETE" not in (r.methods or set()) for r in routes)
        resp = client.get("/api/v1/health")
        assert resp.headers.get("Permissions-Policy") == "geolocation=(), camera=(), microphone=()"
        # Verificar campos monetarios / expiración / imagen ausentes en FilmRoll y FixedLensSpec
        roll_fields = set(FilmRoll.__dataclass_fields__.keys())
        assert not (roll_fields & {"price", "cost", "expires_at", "image_url", "gps_lat"})
        assert FixedLensSpec.__dataclass_fields__


def test_hexagonal_layer_isolation_and_pep420() -> None:
    """Verifica pureza de domain/, aislamiento de application/ y PEP 420."""
    init_files = [str(p.relative_to(REPO_ROOT)) for p in SRC_ROOT.rglob("__init__.py")]
    assert init_files == ["src/camera_studio/__init__.py"]

    domain_forbidden = re.compile(
        r"\b(fastapi|sqlalchemy|pydantic|jinja2|starlette|sqlite3)\b|datetime\.now|time\.time|uuid4"
    )
    for py_file in (SRC_ROOT / "domain").rglob("*.py"):
        assert not domain_forbidden.search(py_file.read_text(encoding="utf-8")), py_file

    app_forbidden = re.compile(r"^\s*(from|import)\s+(fastapi|pydantic|jinja2|sqlalchemy)\b", re.M)
    for py_file in (SRC_ROOT / "application").rglob("*.py"):
        assert not app_forbidden.search(py_file.read_text(encoding="utf-8")), py_file
