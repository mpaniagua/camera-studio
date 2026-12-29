"""Pruebas de integración HTTP para el router REST de catálogos maestros.

Valida listado de semillas precargadas, altas, ediciones, filtros, errores de
dominio mapeados a HTTP, archivo/reactivación y prohibición absoluta de rutas
``DELETE``.

See: REQ-001..REQ-007 (AC-001.1..AC-007.1), INV-01, INV-07
"""

from __future__ import annotations

from collections.abc import Generator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.catalogs import router as catalogs_router
from camera_studio.application.services import (
    create_runtime_dependencies,
    initialize_application_storage,
)


@pytest.fixture
def client(tmp_sqlite_url: str) -> Generator[TestClient]:
    """Crea una aplicación FastAPI aislada con SQLite temporal sembrado.

    See: REQ-001 (AC-001.1)
    """
    app = FastAPI()
    register_domain_exception_handlers(app)
    deps = create_runtime_dependencies(tmp_sqlite_url)
    initialize_application_storage(deps)
    app.state.deps = deps
    app.include_router(catalogs_router)
    with TestClient(app) as test_client:
        yield test_client
    deps.repository.close()


def test_list_seeded_catalogs_returns_all_seven_collections(client: TestClient) -> None:
    """Verifica el listado inicial precargado de los 7 catálogos maestros.

    See: REQ-001 (AC-001.1)
    """
    expected_counts = {
        "/api/v1/catalogs/formats": 16,
        "/api/v1/catalogs/mounts": 12,
        "/api/v1/catalogs/accessory-types": 8,
        "/api/v1/catalogs/manufacturers": 10,
        "/api/v1/catalogs/film-stocks": 13,
        "/api/v1/catalogs/processes": 4,
        "/api/v1/catalogs/formulas": 5,
    }
    for path, expected_count in expected_counts.items():
        response = client.get(path)
        assert response.status_code == 200
        body = response.json()
        assert len(body) == expected_count
        assert all(item["status"] == "Activo" for item in body)


def test_format_create_update_and_category_filter(client: TestClient) -> None:
    """Valida alta, edición y filtrado por categoría en formatos.

    See: REQ-002 (AC-002.1, AC-002.2), INV-01
    """
    create_resp = client.post(
        "/api/v1/catalogs/formats",
        json={
            "name": "Gran Formato 11x14",
            "category": "Gran Formato",
            "code_prefix": "11x14",
            "dimensions": "279×356 mm",
            "standard_capacity": 1,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["code_prefix"] == "11X14"
    assert created["standard_capacity"] == 1
    format_id = created["id"]

    update_resp = client.put(
        f"/api/v1/catalogs/formats/{format_id}",
        json={
            "name": "Gran Formato 11x14 pulgadas",
            "category": "Gran Formato",
            "code_prefix": "11X14",
            "dimensions": "279×356 mm",
            "standard_capacity": 1,
        },
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["name"] == "Gran Formato 11x14 pulgadas"

    filtered = client.get(
        "/api/v1/catalogs/formats",
        params={"category": "Gran Formato", "query": "11x14"},
    )
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert filtered.json()[0]["id"] == format_id


def test_duplicate_name_case_insensitive_returns_409(client: TestClient) -> None:
    """Rechaza nombres duplicados sin importar mayúsculas con HTTP 409.

    See: REQ-003 (AC-003.1)
    """
    response = client.post(
        "/api/v1/catalogs/mounts",
        json={"name": "  nikon f  ", "notes_or_description": "Duplicada"},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "DUPLICATE_NAME"


def test_simple_catalogs_create_and_update(client: TestClient) -> None:
    """Valida alta y edición en monturas, tipos de accesorios, fabricantes y procesos.

    See: REQ-003 (AC-003.1)
    """
    for path in (
        "/api/v1/catalogs/mounts",
        "/api/v1/catalogs/accessory-types",
        "/api/v1/catalogs/manufacturers",
        "/api/v1/catalogs/processes",
    ):
        created_resp = client.post(
            path,
            json={"name": f"Entrada {path.rsplit('/', 1)[-1]}", "notes_or_description": "Nota"},
        )
        assert created_resp.status_code == 201
        record_id = created_resp.json()["id"]

        updated_resp = client.put(
            f"{path}/{record_id}",
            json={"name": f"Editada {path.rsplit('/', 1)[-1]}", "notes_or_description": "Ok"},
        )
        assert updated_resp.status_code == 200
        assert updated_resp.json()["id"] == record_id


def test_film_stock_rejects_invalid_iso_and_digital_category_with_422(
    client: TestClient,
) -> None:
    """Rechaza ISO no positivo y categoría Digital en película con HTTP 422.

    See: REQ-004 (AC-004.1, AC-004.2)
    """
    manufacturers = client.get("/api/v1/catalogs/manufacturers").json()
    processes = client.get("/api/v1/catalogs/processes").json()
    mfg_id = manufacturers[0]["id"]
    proc_id = processes[0]["id"]

    invalid_iso_resp = client.post(
        "/api/v1/catalogs/film-stocks",
        json={
            "name": "Película ISO Cero",
            "manufacturer_id": mfg_id,
            "nominal_iso": 0,
            "recommended_process_id": proc_id,
            "available_categories": ["35mm"],
            "notes": "",
        },
    )
    assert invalid_iso_resp.status_code == 422
    assert invalid_iso_resp.json()["code"] == "VALIDATION_ERROR"

    digital_resp = client.post(
        "/api/v1/catalogs/film-stocks",
        json={
            "name": "Película Digital",
            "manufacturer_id": mfg_id,
            "nominal_iso": 400,
            "recommended_process_id": proc_id,
            "available_categories": ["Digital"],
            "notes": "",
        },
    )
    assert digital_resp.status_code == 422


def test_film_stock_create_update_and_filter_by_process(client: TestClient) -> None:
    """Valida alta, edición y filtrado por proceso en tipos de película.

    See: REQ-004 (AC-004.1)
    """
    manufacturers = client.get("/api/v1/catalogs/manufacturers").json()
    processes = client.get("/api/v1/catalogs/processes").json()
    mfg_id = manufacturers[0]["id"]
    proc_id = processes[0]["id"]

    created_resp = client.post(
        "/api/v1/catalogs/film-stocks",
        json={
            "name": "Kentmere Pan 400 Prueba",
            "manufacturer_id": mfg_id,
            "nominal_iso": 400,
            "recommended_process_id": proc_id,
            "available_categories": ["35mm", "Formato Medio 120"],
            "notes": "Emulsión versátil",
        },
    )
    assert created_resp.status_code == 201
    stock_id = created_resp.json()["id"]

    updated_resp = client.put(
        f"/api/v1/catalogs/film-stocks/{stock_id}",
        json={
            "name": "Kentmere Pan 400 Editada",
            "manufacturer_id": mfg_id,
            "nominal_iso": 400,
            "recommended_process_id": proc_id,
            "available_categories": ["35mm"],
            "notes": "Actualizada",
        },
    )
    assert updated_resp.status_code == 200
    assert updated_resp.json()["available_categories"] == ["35mm"]

    filtered = client.get(
        "/api/v1/catalogs/film-stocks",
        params={"process_id": proc_id, "query": "kentmere"},
    )
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert filtered.json()[0]["id"] == stock_id


def test_formula_requires_at_least_one_step_and_supports_crud(
    client: TestClient,
) -> None:
    """Rechaza fórmula sin pasos (422) y valida alta, edición y filtro por proceso.

    See: REQ-005 (AC-005.1, AC-005.2)
    """
    processes = client.get("/api/v1/catalogs/processes").json()
    proc_id = processes[0]["id"]

    no_steps_resp = client.post(
        "/api/v1/catalogs/formulas",
        json={
            "name": "Fórmula Vacía",
            "process_id": proc_id,
            "preparation_notes": "",
            "base_dilution": "1+1",
            "target_temp_c": 20.0,
            "steps": [],
        },
    )
    assert no_steps_resp.status_code == 422
    assert no_steps_resp.json()["code"] == "VALIDATION_ERROR"

    created_resp = client.post(
        "/api/v1/catalogs/formulas",
        json={
            "name": "Xtol 1+1 Prueba",
            "process_id": proc_id,
            "preparation_notes": "Agua destilada",
            "base_dilution": "1+1",
            "target_temp_c": 20.0,
            "steps": [
                {
                    "name": "Revelador",
                    "duration_seconds": 480,
                    "agitation_notes": "10 s cada minuto",
                    "agitation_config": {
                        "initial_seconds": 30,
                        "interval_seconds": 60,
                        "duration_seconds": 10,
                    },
                }
            ],
        },
    )
    assert created_resp.status_code == 201
    created = created_resp.json()
    formula_id = created["id"]
    step_id = created["steps"][0]["id"]

    updated_resp = client.put(
        f"/api/v1/catalogs/formulas/{formula_id}",
        json={
            "name": "Xtol 1+1 Editada",
            "process_id": proc_id,
            "preparation_notes": "Temperatura controlada",
            "base_dilution": "1+1",
            "target_temp_c": 20.0,
            "steps": [
                {
                    "id": step_id,
                    "name": "Revelador",
                    "duration_seconds": 510,
                    "agitation_notes": "10 s cada minuto",
                    "agitation_config": {
                        "initial_seconds": 30,
                        "interval_seconds": 60,
                        "duration_seconds": 10,
                    },
                },
                {
                    "name": "Fijador",
                    "duration_seconds": 300,
                    "agitation_notes": "Continuo 30 s",
                    "agitation_config": None,
                },
            ],
        },
    )
    assert updated_resp.status_code == 200
    assert len(updated_resp.json()["steps"]) == 2

    filtered = client.get(
        "/api/v1/catalogs/formulas",
        params={"process_id": proc_id, "query": "xtol 1+1 editada"},
    )
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert filtered.json()[0]["id"] == formula_id


def test_archive_and_reactivate_catalog_record(client: TestClient) -> None:
    """Valida archivado (oculto por defecto) y reactivación vía PATCH /status.

    See: REQ-006 (AC-006.1, AC-006.2), INV-07
    """
    mounts = client.get("/api/v1/catalogs/mounts").json()
    target_id = mounts[0]["id"]

    archive_resp = client.patch(
        f"/api/v1/catalogs/mounts/{target_id}/status",
        json={"status": "Archivado"},
    )
    assert archive_resp.status_code == 200
    assert archive_resp.json()["status"] == "Archivado"

    active_ids = [item["id"] for item in client.get("/api/v1/catalogs/mounts").json()]
    assert target_id not in active_ids

    all_ids = [
        item["id"]
        for item in client.get(
            "/api/v1/catalogs/mounts",
            params={"include_archived": True},
        ).json()
    ]
    assert target_id in all_ids

    reactivate_resp = client.patch(
        f"/api/v1/catalogs/mounts/{target_id}/status",
        json={"status": "Activo"},
    )
    assert reactivate_resp.status_code == 200
    assert reactivate_resp.json()["status"] == "Activo"

    active_ids_after = [item["id"] for item in client.get("/api/v1/catalogs/mounts").json()]
    assert target_id in active_ids_after


def test_missing_id_returns_404_and_delete_returns_405(client: TestClient) -> None:
    """Valida 404 ante ID inexistente y 405 Method Not Allowed ante DELETE.

    See: REQ-007 (AC-007.1), INV-07
    """
    not_found_put = client.put(
        "/api/v1/catalogs/mounts/no-existe",
        json={"name": "Fantasma", "notes_or_description": ""},
    )
    assert not_found_put.status_code == 404
    assert not_found_put.json()["code"] == "NOT_FOUND"

    not_found_patch = client.patch(
        "/api/v1/catalogs/formulas/no-existe/status",
        json={"status": "Archivado"},
    )
    assert not_found_patch.status_code == 404
    assert not_found_patch.json()["code"] == "NOT_FOUND"

    for path in (
        "/api/v1/catalogs/formats/seed-fmt-1",
        "/api/v1/catalogs/mounts/seed-mnt-1",
        "/api/v1/catalogs/accessory-types/seed-acc-1",
        "/api/v1/catalogs/manufacturers/seed-mfg-1",
        "/api/v1/catalogs/film-stocks/seed-stk-1",
        "/api/v1/catalogs/processes/seed-prc-1",
        "/api/v1/catalogs/formulas/seed-frm-1",
    ):
        delete_resp = client.delete(path)
        assert delete_resp.status_code == 405
