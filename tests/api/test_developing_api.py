"""Pruebas HTTP de integración para el router REST de revelado casero.

Verifica la cola de pendientes, tandas multi-formato, confirmación de proceso
cruzado, bloqueo contra doble revelado activo, ciclo completo del temporizador
determinista, registro manual y prohibición de borrado físico (``DELETE`` 405).

See: REQ-034..REQ-041 (AC-034.1..AC-041.1), INV-02, INV-06, INV-07, INV-08
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.developing import router as developing_router
from camera_studio.application.services import (
    AppDependencies,
    initialize_application_storage,
)
from camera_studio.domain.types import (
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraType,
    DevProcess,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FixedLensSpec,
    FormatCategory,
    Kit,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import WriteBatch
from camera_studio.infrastructure.system_adapters import UuidGenerator


class FakeClock:
    """Reloj determinista configurable en milisegundos para pruebas de temporizador."""

    def __init__(self, initial_ms: int = 1_798_545_600_000) -> None:
        self._now_ms = initial_ms

    def advance_ms(self, delta_ms: int) -> None:
        self._now_ms += delta_ms

    def now_ms(self) -> int:
        return self._now_ms

    def now_iso(self) -> str:
        dt = datetime.fromtimestamp(self._now_ms / 1000.0, tz=UTC)
        return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"

    def current_local_year(self) -> int:
        return datetime.fromtimestamp(self._now_ms / 1000.0, tz=UTC).year


@pytest.fixture
def test_env(tmp_path: Path) -> Iterator[tuple[TestClient, AppDependencies, FakeClock]]:
    """Crea app FastAPI con SQLite temporal sembrado y reloj controlable."""
    db_path = tmp_path / "developing_api.db"
    engine = create_sqlite_engine(f"sqlite:///{db_path}")
    repository = SqlAlchemyRepository(engine, enable_cache=True)
    clock = FakeClock()
    deps = AppDependencies(
        repository=repository,
        clock=clock,
        id_generator=UuidGenerator(),
    )
    initialize_application_storage(deps)

    app = FastAPI()
    register_domain_exception_handlers(app)
    app.state.deps = deps
    app.include_router(developing_router)

    client = TestClient(app)
    try:
        yield client, deps, clock
    finally:
        repository.close()


def _get_seed_refs(deps: AppDependencies) -> dict[str, Any]:
    """Obtiene referencias reales de los catálogos semilla para armar escenarios."""
    dataset = deps.repository.load_dataset()
    fmt_35 = next(
        f for f in dataset.negative_formats if f.category is FormatCategory.MM35
    )
    fmt_120 = next(
        f for f in dataset.negative_formats if f.category is FormatCategory.MEDIUM_120
    )
    fmt_digital = next(
        f for f in dataset.negative_formats if f.category is FormatCategory.DIGITAL
    )
    bn_process: DevProcess = next(
        p for p in dataset.dev_processes if "B&N" in p.name or "Blanco" in p.name
    )
    c41_process: DevProcess = next(
        p for p in dataset.dev_processes if "C-41" in p.name
    )
    bn_formula = next(f for f in dataset.dev_formulas if f.process_id == bn_process.id)
    bn_stock: FilmStock = next(
        s for s in dataset.film_stocks if s.recommended_process_id == bn_process.id
    )
    c41_stock: FilmStock = next(
        s for s in dataset.film_stocks if s.recommended_process_id == c41_process.id
    )
    return {
        "fmt_35": fmt_35,
        "fmt_120": fmt_120,
        "fmt_digital": fmt_digital,
        "bn_process": bn_process,
        "c41_process": c41_process,
        "bn_formula": bn_formula,
        "bn_stock": bn_stock,
        "c41_stock": c41_stock,
    }


def _seed_rolls_and_sessions(deps: AppDependencies, clock: FakeClock) -> dict[str, Any]:
    """Inserta rollos en distintos estados y una sesión digital de control."""
    refs = _get_seed_refs(deps)
    now_iso = clock.now_iso()

    digital_body = CameraBody(
        id="body-digital-1",
        brand="Fujifilm",
        model="X100V",
        nickname="",
        serial_number="",
        camera_type=CameraType.RANGEFINDER,
        technology=BodyTechnology.DIGITAL,
        compatible_format_ids=(refs["fmt_digital"].id,),
        interchangeable_lens=False,
        mount_id=None,
        fixed_lens=FixedLensSpec(focal_length_mm=23.0, max_aperture=2.0),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    digital_kit = Kit(
        id="kit-digital-1",
        name="Kit Digital",
        body_id=digital_body.id,
        default_lens_id=None,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    digital_session = PhotoSession(
        id="session-digital-1",
        title="Paseo Digital",
        type=BodyTechnology.DIGITAL,
        kit_id=digital_kit.id,
        body_id=digital_body.id,
        film_roll_id=None,
        frame_format_id=refs["fmt_digital"].id,
        location="Centro",
        notes="",
        status=SessionStatus.FINISHED,
        started_at=now_iso,
        finished_at=now_iso,
        created_at=now_iso,
        updated_at=now_iso,
    )

    roll_35_exposed = FilmRoll(
        id="roll-35-exp",
        code="35-2026-001",
        film_stock_id=refs["bn_stock"].id,
        format_id=refs["fmt_35"].id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=refs["bn_stock"].nominal_iso,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_120_exposed = FilmRoll(
        id="roll-120-exp",
        code="120-2026-001",
        film_stock_id=refs["bn_stock"].id,
        format_id=refs["fmt_120"].id,
        format_category=AnalogFormatCategory.MEDIUM_120,
        modality=FilmModality.ROLL,
        expected_exposures=12,
        planned_effective_iso=refs["bn_stock"].nominal_iso,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_c41_exposed = FilmRoll(
        id="roll-c41-exp",
        code="35-2026-002",
        film_stock_id=refs["c41_stock"].id,
        format_id=refs["fmt_35"].id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=refs["c41_stock"].nominal_iso,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_loaded = FilmRoll(
        id="roll-loaded",
        code="35-2026-003",
        film_stock_id=refs["bn_stock"].id,
        format_id=refs["fmt_35"].id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=refs["bn_stock"].nominal_iso,
        holder_label="",
        status=FilmRollStatus.LOADED,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_linked_digital = FilmRoll(
        id="roll-digital-linked",
        code="35-2026-004",
        film_stock_id=refs["bn_stock"].id,
        format_id=refs["fmt_35"].id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=refs["bn_stock"].nominal_iso,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id=digital_session.id,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=now_iso,
        updated_at=now_iso,
    )

    deps.repository.commit_batch(
        WriteBatch(
            camera_bodies=(digital_body,),
            kits=(digital_kit,),
            photo_sessions=(digital_session,),
            film_rolls=(
                roll_35_exposed,
                roll_120_exposed,
                roll_c41_exposed,
                roll_loaded,
                roll_linked_digital,
            ),
        )
    )
    return {
        **refs,
        "roll_35_exposed": roll_35_exposed,
        "roll_120_exposed": roll_120_exposed,
        "roll_c41_exposed": roll_c41_exposed,
        "roll_loaded": roll_loaded,
        "roll_linked_digital": roll_linked_digital,
    }


def test_pending_rolls_excludes_loaded_and_digital_sessions(
    test_env: tuple[TestClient, AppDependencies, FakeClock],
) -> None:
    """AC-034.1: GET /pending-rolls excluye rollos Cargado y sesiones Digital."""
    client, deps, clock = test_env
    _seed_rolls_and_sessions(deps, clock)

    response = client.get("/api/v1/developing/pending-rolls")
    assert response.status_code == 200
    roll_ids = {item["id"] for item in response.json()}
    assert roll_ids == {"roll-35-exp", "roll-120-exp", "roll-c41-exp"}
    assert "roll-loaded" not in roll_ids
    assert "roll-digital-linked" not in roll_ids

    active_response = client.get("/api/v1/developing/active")
    assert active_response.status_code == 200
    assert active_response.json() is None


def test_multiformat_batch_cross_process_warning_and_active_lock(
    test_env: tuple[TestClient, AppDependencies, FakeClock],
) -> None:
    """AC-035.1, AC-036.1, AC-036.2: tanda multi-formato, proceso cruzado y doble tanda."""
    client, deps, clock = test_env
    data = _seed_rolls_and_sessions(deps, clock)

    steps = [
        {
            "name": "Revelador",
            "planned_duration_seconds": 480,
            "agitation_notes": "Inicial 30s, luego 10s/min",
            "agitation_config": {
                "initial_seconds": 30,
                "interval_seconds": 60,
                "duration_seconds": 10,
            },
        },
        {
            "name": "Fijador",
            "planned_duration_seconds": 300,
            "agitation_notes": "Constante 30s",
        },
    ]

    # Proceso cruzado sin confirmar -> 409 CROSS_PROCESS_CONFIRMATION_REQUIRED
    cross_payload = {
        "mode": "Temporizador",
        "film_roll_ids": [data["roll_c41_exposed"].id],
        "process_id": data["bn_process"].id,
        "formula_id": data["bn_formula"].id,
        "dilution": "1+1",
        "actual_temp_c": 20.0,
        "cross_process_confirmed": False,
        "steps": steps,
    }
    res_cross = client.post("/api/v1/developing/sessions", json=cross_payload)
    assert res_cross.status_code == 409
    assert res_cross.json()["code"] == "CROSS_PROCESS_CONFIRMATION_REQUIRED"

    # Confirmando proceso cruzado con tanda multi-formato (35mm + 120) -> 201
    batch_payload = {
        **cross_payload,
        "film_roll_ids": [
            data["roll_35_exposed"].id,
            data["roll_120_exposed"].id,
            data["roll_c41_exposed"].id,
        ],
        "cross_process_confirmed": True,
    }
    res_created = client.post("/api/v1/developing/sessions", json=batch_payload)
    assert res_created.status_code == 201
    created = res_created.json()
    assert created["session"]["status"] == "Pausada"
    assert len(created["session"]["film_roll_ids"]) == 3
    assert created["timer_snapshot"] is not None
    assert created["timer_snapshot"]["step_name"] == "Revelador"

    # Intento de crear otra tanda usando un rollo ya en tanda activa -> 409
    duplicate_payload = {
        **cross_payload,
        "film_roll_ids": [data["roll_35_exposed"].id],
        "cross_process_confirmed": False,
    }
    res_dup = client.post("/api/v1/developing/sessions", json=duplicate_payload)
    assert res_dup.status_code == 409
    assert res_dup.json()["code"] == "ROLL_IN_ACTIVE_DEV_SESSION"


def test_timer_lifecycle_active_snapshot_and_complete(
    test_env: tuple[TestClient, AppDependencies, FakeClock],
) -> None:
    """AC-037.1, AC-039.1, AC-041.1: ciclo start/pause/resume/advance/skip/complete."""
    client, deps, clock = test_env
    data = _seed_rolls_and_sessions(deps, clock)

    payload = {
        "mode": "Temporizador",
        "film_roll_ids": [data["roll_35_exposed"].id, data["roll_120_exposed"].id],
        "process_id": data["bn_process"].id,
        "formula_id": data["bn_formula"].id,
        "dilution": "1+1",
        "actual_temp_c": 20.0,
        "push_pull_stops": 0.0,
        "chemistry_prep_notes": "Agua filtrada a 20°C",
        "steps": [
            {
                "name": "Revelador",
                "planned_duration_seconds": 300,
                "agitation_config": {
                    "initial_seconds": 30,
                    "interval_seconds": 60,
                    "duration_seconds": 10,
                },
            },
            {
                "name": "Paro",
                "planned_duration_seconds": 60,
            },
            {
                "name": "Fijador",
                "planned_duration_seconds": 240,
            },
        ],
    }

    created = client.post("/api/v1/developing/sessions", json=payload)
    assert created.status_code == 201
    session_id = created.json()["session"]["id"]

    # start
    res_start = client.post(f"/api/v1/developing/sessions/{session_id}/timer/start")
    assert res_start.status_code == 200
    assert res_start.json()["timer_snapshot"]["is_running"] is True

    # Avanza 15s y consulta GET /active
    clock.advance_ms(15_000)
    res_active = client.get("/api/v1/developing/active")
    assert res_active.status_code == 200
    active = res_active.json()
    assert active["session"]["id"] == session_id
    assert active["timer_snapshot"]["elapsed_ms"] == 15_000
    assert active["timer_snapshot"]["remaining_ms"] == 285_000
    assert active["timer_snapshot"]["agitation"]["is_agitating"] is True

    # pause
    res_pause = client.post(f"/api/v1/developing/sessions/{session_id}/timer/pause")
    assert res_pause.status_code == 200
    assert res_pause.json()["session"]["status"] == "Pausada"
    assert res_pause.json()["timer_snapshot"]["is_running"] is False

    # Tiempo en pausa no se acumula
    clock.advance_ms(60_000)
    res_detail = client.get(f"/api/v1/developing/sessions/{session_id}")
    assert res_detail.status_code == 200
    assert res_detail.json()["timer_snapshot"]["elapsed_ms"] == 15_000

    # resume
    res_resume = client.post(f"/api/v1/developing/sessions/{session_id}/timer/resume")
    assert res_resume.status_code == 200
    assert res_resume.json()["session"]["status"] == "En curso"
    assert res_resume.json()["timer_snapshot"]["is_running"] is True

    # advance -> pasa a paso "Paro"
    clock.advance_ms(5_000)
    res_adv = client.post(f"/api/v1/developing/sessions/{session_id}/timer/advance")
    assert res_adv.status_code == 200
    assert res_adv.json()["timer_snapshot"]["active_step_index"] == 1
    assert res_adv.json()["timer_snapshot"]["step_name"] == "Paro"

    # skip -> pasa a paso "Fijador"
    res_skip = client.post(f"/api/v1/developing/sessions/{session_id}/timer/skip")
    assert res_skip.status_code == 200
    assert res_skip.json()["timer_snapshot"]["active_step_index"] == 2
    assert res_skip.json()["timer_snapshot"]["step_name"] == "Fijador"

    # complete -> todos los rollos pasan a Revelado y salen de la cola
    res_complete = client.post(
        f"/api/v1/developing/sessions/{session_id}/complete",
        json={"result_notes": "Densidad excelente"},
    )
    assert res_complete.status_code == 200
    assert res_complete.json()["status"] == "Completada"
    assert res_complete.json()["result_notes"] == "Densidad excelente"

    dataset = deps.repository.load_dataset()
    rolls_by_id = {r.id: r for r in dataset.film_rolls}
    assert rolls_by_id["roll-35-exp"].status is FilmRollStatus.DEVELOPED
    assert rolls_by_id["roll-120-exp"].status is FilmRollStatus.DEVELOPED

    pending_after = client.get("/api/v1/developing/pending-rolls").json()
    pending_ids = {item["id"] for item in pending_after}
    assert "roll-35-exp" not in pending_ids
    assert "roll-120-exp" not in pending_ids
    assert client.get("/api/v1/developing/active").json() is None

    # GET /sessions devuelve la sesión creada
    sessions_list = client.get("/api/v1/developing/sessions")
    assert sessions_list.status_code == 200
    assert len(sessions_list.json()) == 1

    # Sesión inexistente -> 404
    res_missing = client.get("/api/v1/developing/sessions/does-not-exist")
    assert res_missing.status_code == 404
    assert res_missing.json()["code"] == "NOT_FOUND"


def test_manual_mode_and_delete_forbidden(
    test_env: tuple[TestClient, AppDependencies, FakeClock],
) -> None:
    """AC-040.1 y INV-07: modo Manual completa de inmediato y DELETE responde 405."""
    client, deps, clock = test_env
    data = _seed_rolls_and_sessions(deps, clock)

    payload = {
        "mode": "Manual",
        "film_roll_ids": [data["roll_35_exposed"].id],
        "process_id": data["bn_process"].id,
        "formula_id": data["bn_formula"].id,
        "dilution": "Stock",
        "actual_temp_c": 20.0,
        "result_notes": "Revelado en tanque Paterson",
        "steps": [
            {
                "name": "Revelador",
                "planned_duration_seconds": 390,
                "actual_duration_seconds": 395,
            }
        ],
    }

    res = client.post("/api/v1/developing/sessions", json=payload)
    assert res.status_code == 201
    body = res.json()
    session_id = body["session"]["id"]
    assert body["session"]["status"] == "Completada"
    assert body["timer_snapshot"] is None

    dataset = deps.repository.load_dataset()
    roll = next(r for r in dataset.film_rolls if r.id == "roll-35-exp")
    assert roll.status is FilmRollStatus.DEVELOPED

    # INV-07: ningún endpoint DELETE existe
    assert client.delete(f"/api/v1/developing/sessions/{session_id}").status_code == 405
    assert client.delete("/api/v1/developing/pending-rolls").status_code == 405
