"""Pruebas de integración HTTP para el router REST de rollos y placas (/api/v1/rolls).

Verifica alta con numeración determinista consecutiva (`INV-01`), placas de
Gran Formato con capacidad unitaria (`INV-03`), filtrado y elegibilidad por
cuerpo (`AC-024.1`), archivo irreversible sin borrado físico (`INV-02`, `INV-07`)
y traducción uniforme de errores de dominio.

See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.rolls import router as rolls_router
from camera_studio.application.gear_use_cases import save_camera_body
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.gear_rules import CameraBodyInput
from camera_studio.domain.types import BodyTechnology, CameraType, FormatCategory


@dataclass(frozen=True, slots=True)
class RollsApiEnv:
    """Entorno aislado con app FastAPI, cliente HTTP y referencias semilla."""

    client: TestClient
    deps: AppDependencies
    year: int
    fmt_35_id: str
    fmt_4x5_id: str
    stock_35_id: str
    stock_lf_id: str
    body_35_id: str
    body_4x5_id: str
    body_digital_id: str


@pytest.fixture
def rolls_env(tmp_path: Path) -> Iterator[RollsApiEnv]:
    """Crea una app FastAPI temporal con SQLite inicializado y sembrado."""
    db_url = f"sqlite:///{tmp_path / 'rolls_api.db'}"
    deps = create_runtime_dependencies(db_url, enable_cache=False)
    initialize_application_storage(deps)
    dataset = deps.repository.load_dataset()

    fmt_35 = next(
        item
        for item in dataset.negative_formats
        if item.category is FormatCategory.MM35 and item.code_prefix == "35"
    )
    fmt_4x5 = next(
        item
        for item in dataset.negative_formats
        if item.category is FormatCategory.LARGE_FORMAT and item.code_prefix == "4X5"
    )
    fmt_digital = next(
        item for item in dataset.negative_formats if item.category is FormatCategory.DIGITAL
    )
    mount = dataset.lens_mounts[0]

    stock_35 = next(
        item
        for item in dataset.film_stocks
        if any(cat.value == FormatCategory.MM35.value for cat in item.available_categories)
    )
    stock_lf = next(
        item
        for item in dataset.film_stocks
        if any(cat.value == FormatCategory.LARGE_FORMAT.value for cat in item.available_categories)
    )

    body_35 = save_camera_body(
        deps,
        CameraBodyInput(
            brand="Nikon",
            model="FM2",
            nickname="35mm principal",
            serial_number="SN-35",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=(fmt_35.id,),
            interchangeable_lens=True,
            mount_id=mount.id,
            fixed_lens=None,
            notes="",
        ),
    )
    body_4x5 = save_camera_body(
        deps,
        CameraBodyInput(
            brand="Chamonix",
            model="45F-2",
            nickname="Placas 4x5",
            serial_number="SN-45",
            camera_type=CameraType.LARGE_FORMAT,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=(fmt_4x5.id,),
            interchangeable_lens=True,
            mount_id=mount.id,
            fixed_lens=None,
            notes="",
        ),
    )
    body_digital = save_camera_body(
        deps,
        CameraBodyInput(
            brand="Sony",
            model="A7IV",
            nickname="Digital",
            serial_number="SN-DIG",
            camera_type=CameraType.MIRRORLESS,
            technology=BodyTechnology.DIGITAL,
            compatible_format_ids=(fmt_digital.id,),
            interchangeable_lens=True,
            mount_id=mount.id,
            fixed_lens=None,
            notes="",
        ),
    )

    app = FastAPI()
    app.state.deps = deps
    register_domain_exception_handlers(app)
    app.include_router(rolls_router)

    try:
        yield RollsApiEnv(
            client=TestClient(app),
            deps=deps,
            year=deps.clock.current_local_year(),
            fmt_35_id=fmt_35.id,
            fmt_4x5_id=fmt_4x5.id,
            stock_35_id=stock_35.id,
            stock_lf_id=stock_lf.id,
            body_35_id=body_35.id,
            body_4x5_id=body_4x5.id,
            body_digital_id=body_digital.id,
        )
    finally:
        deps.repository.close()


def test_create_35mm_rolls_and_4x5_sheet_generates_deterministic_codes(
    rolls_env: RollsApiEnv,
) -> None:
    """Valida AC-019.1, AC-019.2 y AC-020.1 para códigos consecutivos y placa 4×5."""
    resp_1 = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 36,
            "planned_effective_iso": 400,
            "holder_label": "Lote A",
            "notes": "Primer rollo 35mm",
        },
    )
    assert resp_1.status_code == 201
    roll_1 = resp_1.json()
    assert roll_1["code"] == f"35-{rolls_env.year}-001"
    assert roll_1["modality"] == "Rollo"
    assert roll_1["status"] == "En Stock"
    assert roll_1["expected_exposures"] == 36

    resp_2 = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 24,
            "planned_effective_iso": 800,
            "holder_label": "Lote B",
            "notes": "Segundo rollo 35mm",
        },
    )
    assert resp_2.status_code == 201
    roll_2 = resp_2.json()
    assert roll_2["code"] == f"35-{rolls_env.year}-002"
    assert roll_2["modality"] == "Rollo"

    resp_sheet = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_lf_id,
            "format_id": rolls_env.fmt_4x5_id,
            "expected_exposures": 1,
            "planned_effective_iso": 100,
            "holder_label": "Chasis #1",
            "notes": "Placa gran formato",
        },
    )
    assert resp_sheet.status_code == 201
    sheet = resp_sheet.json()
    assert sheet["code"] == f"4X5-{rolls_env.year}-001"
    assert sheet["modality"] == "Placa/Chasis"
    assert sheet["expected_exposures"] == 1


def test_list_rolls_filters_and_eligible_for_body(rolls_env: RollsApiEnv) -> None:
    """Valida AC-024.1: filtros por código, estado, modalidad y compatibilidad."""
    r1 = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 36,
            "planned_effective_iso": 400,
            "holder_label": "Bolsa calle",
            "notes": "Urbano",
        },
    ).json()
    r2 = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 36,
            "planned_effective_iso": 400,
            "holder_label": "Reservado",
            "notes": "Archivar luego",
        },
    ).json()
    sheet = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_lf_id,
            "format_id": rolls_env.fmt_4x5_id,
            "expected_exposures": 1,
            "planned_effective_iso": 100,
            "holder_label": "Chasis A",
            "notes": "Estudio",
        },
    ).json()

    archive_resp = rolls_env.client.post(
        f"/api/v1/rolls/{r2['id']}/archive",
        json={"reason": "Exposición accidental"},
    )
    assert archive_resp.status_code == 200

    all_rolls = rolls_env.client.get("/api/v1/rolls")
    assert all_rolls.status_code == 200
    assert len(all_rolls.json()) == 3

    by_code = rolls_env.client.get("/api/v1/rolls", params={"query": f"35-{rolls_env.year}-001"})
    assert by_code.status_code == 200
    assert [item["id"] for item in by_code.json()] == [r1["id"]]

    by_status = rolls_env.client.get("/api/v1/rolls", params={"status": "Archivado"})
    assert by_status.status_code == 200
    assert [item["id"] for item in by_status.json()] == [r2["id"]]

    by_modality = rolls_env.client.get("/api/v1/rolls", params={"modality": "Placa/Chasis"})
    assert by_modality.status_code == 200
    assert [item["id"] for item in by_modality.json()] == [sheet["id"]]

    eligible_35 = rolls_env.client.get(
        "/api/v1/rolls",
        params={"eligible_for_body_id": rolls_env.body_35_id},
    )
    assert eligible_35.status_code == 200
    assert [item["id"] for item in eligible_35.json()] == [r1["id"]]

    eligible_35_filtered = rolls_env.client.get(
        "/api/v1/rolls",
        params={
            "eligible_for_body_id": rolls_env.body_35_id,
            "query": "inexistente",
        },
    )
    assert eligible_35_filtered.status_code == 200
    assert eligible_35_filtered.json() == []

    eligible_4x5 = rolls_env.client.get(
        "/api/v1/rolls",
        params={"eligible_for_body_id": rolls_env.body_4x5_id},
    )
    assert eligible_4x5.status_code == 200
    assert [item["id"] for item in eligible_4x5.json()] == [sheet["id"]]

    eligible_digital = rolls_env.client.get(
        "/api/v1/rolls",
        params={"eligible_for_body_id": rolls_env.body_digital_id},
    )
    assert eligible_digital.status_code == 200
    assert eligible_digital.json() == []


def test_archive_roll_is_irreversible_and_returns_409_on_rearchive(
    rolls_env: RollsApiEnv,
) -> None:
    """Valida AC-023.1 y AC-021.1: archivo con motivo y rechazo 409 al re-archivar."""
    created = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 36,
            "planned_effective_iso": 400,
        },
    ).json()

    archived = rolls_env.client.post(
        f"/api/v1/rolls/{created['id']}/archive",
        json={"reason": "Dañado por humedad"},
    )
    assert archived.status_code == 200
    assert archived.json()["status"] == "Archivado"
    assert archived.json()["archive_reason"] == "Dañado por humedad"

    rearchive = rolls_env.client.post(
        f"/api/v1/rolls/{created['id']}/archive",
        json={"reason": "Segundo intento"},
    )
    assert rearchive.status_code == 409
    assert rearchive.json()["code"] == "INVALID_STATE_TRANSITION"


def test_archive_roll_accepts_empty_body(rolls_env: RollsApiEnv) -> None:
    """Permite archivar un rollo omitiendo el cuerpo JSON opcional."""
    created = rolls_env.client.post(
        "/api/v1/rolls",
        json={
            "film_stock_id": rolls_env.stock_35_id,
            "format_id": rolls_env.fmt_35_id,
            "expected_exposures": 36,
            "planned_effective_iso": 400,
        },
    ).json()

    archived = rolls_env.client.post(f"/api/v1/rolls/{created['id']}/archive")
    assert archived.status_code == 200
    assert archived.json()["status"] == "Archivado"
    assert archived.json()["archive_reason"] == ""


def test_archive_missing_roll_returns_404_and_delete_returns_405(
    rolls_env: RollsApiEnv,
) -> None:
    """Valida 404 para rollo inexistente y 405 ante DELETE (INV-07)."""
    missing = rolls_env.client.post(
        "/api/v1/rolls/no-existe/archive",
        json={"reason": "Prueba"},
    )
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"

    delete_collection = rolls_env.client.delete("/api/v1/rolls")
    assert delete_collection.status_code == 405

    delete_archive = rolls_env.client.delete("/api/v1/rolls/no-existe/archive")
    assert delete_archive.status_code == 405
