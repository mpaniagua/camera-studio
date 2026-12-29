"""Pruebas de integración HTTP para el router REST de equipo propio y Kits.

Valida CRUD, filtros de compatibilidad, validación estricta INV-04, bloqueos
estructurales (409) y prohibición de borrado físico DELETE (405, INV-07)
usando SQLite temporal inicializado y ``TestClient``.

See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.gear import router as gear_router
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.types import BodyTechnology, RecordStatus


@pytest.fixture()
def api_context(tmp_path: Path) -> Iterator[tuple[TestClient, AppDependencies]]:
    """Crea una app FastAPI de prueba respaldada por un SQLite temporal sembrado."""
    db_file = tmp_path / "gear_api_test.db"
    deps = create_runtime_dependencies(f"sqlite:///{db_file}", enable_cache=True)
    initialize_application_storage(deps)

    app = FastAPI()
    app.state.deps = deps
    register_domain_exception_handlers(app)
    app.include_router(gear_router)

    try:
        with TestClient(app) as client:
            yield client, deps
    finally:
        deps.repository.close()


def _seed_ids(deps: AppDependencies) -> dict[str, str]:
    dataset = deps.repository.load_dataset()
    fmt_35 = next(f.id for f in dataset.negative_formats if "35mm Full Frame" in f.name)
    fmt_digital = next(f.id for f in dataset.negative_formats if f.name == "Digital Full Frame")
    mount_nikon = next(m.id for m in dataset.lens_mounts if m.name == "Nikon F")
    mount_canon = next(m.id for m in dataset.lens_mounts if m.name == "Canon FD")
    acc_type = dataset.accessory_types[0].id
    return {
        "fmt_35": fmt_35,
        "fmt_digital": fmt_digital,
        "mount_nikon": mount_nikon,
        "mount_canon": mount_canon,
        "acc_type": acc_type,
    }


def _create_interchangeable_body(
    client: TestClient,
    ids: dict[str, str],
    *,
    brand: str = "Nikon",
    model: str = "FM2n",
    technology: str = BodyTechnology.ANALOG.value,
    format_key: str = "fmt_35",
    mount_key: str = "mount_nikon",
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/bodies",
        json={
            "brand": brand,
            "model": model,
            "nickname": "Titular",
            "serial_number": "SN-001",
            "camera_type": "SLR",
            "technology": technology,
            "compatible_format_ids": [ids[format_key]],
            "interchangeable_lens": True,
            "mount_id": ids[mount_key],
            "fixed_lens": None,
            "notes": "Cuerpo de prueba",
        },
    )
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


def _create_fixed_lens_body(client: TestClient, ids: dict[str, str]) -> dict[str, Any]:
    response = client.post(
        "/api/v1/bodies",
        json={
            "brand": "Ricoh",
            "model": "GR1v",
            "nickname": "Bolsillo",
            "serial_number": "GR-001",
            "camera_type": "Point & Shoot",
            "technology": BodyTechnology.ANALOG.value,
            "compatible_format_ids": [ids["fmt_35"]],
            "interchangeable_lens": False,
            "mount_id": None,
            "fixed_lens": {"focal_length_mm": 28.0, "max_aperture": 2.8},
            "notes": "Lente fijo 28mm",
        },
    )
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


def _create_lens(
    client: TestClient,
    mount_id: str,
    *,
    brand: str = "Nikkor",
    model: str = "50mm f/1.4 AI-S",
    focal_min: float = 50.0,
    focal_max: float = 50.0,
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/lenses",
        json={
            "brand": brand,
            "model": model,
            "focal_length_min_mm": focal_min,
            "focal_length_max_mm": focal_max,
            "max_aperture": 1.4,
            "min_aperture": 16.0,
            "mount_id": mount_id,
            "focus_type": "MF",
            "filter_diameter_mm": 52.0,
            "notes": "Lente luminoso",
        },
    )
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


def _create_accessory(
    client: TestClient,
    accessory_type_id: str,
    compatible_body_ids: list[str],
    *,
    name: str = "Motor MD-12",
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/accessories",
        json={
            "name": name,
            "accessory_type_id": accessory_type_id,
            "compatible_body_ids": compatible_body_ids,
            "notes": "Accesorio de prueba",
        },
    )
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


def test_bodies_crud_filters_archive_and_reactivate(
    api_context: tuple[TestClient, AppDependencies],
) -> None:
    """Valida alta, edición, filtros, archivo y reactivación de cuerpos."""
    client, deps = api_context
    ids = _seed_ids(deps)

    fm2 = _create_interchangeable_body(client, ids)
    _create_fixed_lens_body(client, ids)
    digital = _create_interchangeable_body(
        client,
        ids,
        brand="Sony",
        model="A7IV",
        technology=BodyTechnology.DIGITAL.value,
        format_key="fmt_digital",
    )

    assert len(client.get("/api/v1/bodies").json()) == 3
    analog_only = client.get("/api/v1/bodies", params={"technology": "Analógica"}).json()
    assert len(analog_only) == 2
    by_mount = client.get("/api/v1/bodies", params={"mount_id": ids["mount_nikon"]}).json()
    assert {b["id"] for b in by_mount} == {fm2["id"], digital["id"]}
    by_query = client.get("/api/v1/bodies", params={"query": "gr1v"}).json()
    assert len(by_query) == 1
    assert by_query[0]["interchangeable_lens"] is False

    updated = client.put(
        f"/api/v1/bodies/{fm2['id']}",
        json={
            "brand": "Nikon",
            "model": "FM2n",
            "nickname": "Clásica",
            "serial_number": "SN-001",
            "camera_type": "SLR",
            "technology": "Analógica",
            "compatible_format_ids": [ids["fmt_35"]],
            "interchangeable_lens": True,
            "mount_id": ids["mount_nikon"],
            "fixed_lens": None,
            "notes": "Actualizada",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["nickname"] == "Clásica"

    archived = client.patch(
        f"/api/v1/bodies/{fm2['id']}/status",
        json={"status": RecordStatus.ARCHIVED.value},
    )
    assert archived.status_code == 200
    assert archived.json()["status"] == RecordStatus.ARCHIVED.value
    assert len(client.get("/api/v1/bodies").json()) == 2
    assert len(client.get("/api/v1/bodies", params={"include_archived": True}).json()) == 3

    reactivated = client.patch(
        f"/api/v1/bodies/{fm2['id']}/status",
        json={"status": RecordStatus.ACTIVE.value},
    )
    assert reactivated.status_code == 200
    assert reactivated.json()["status"] == RecordStatus.ACTIVE.value
    assert len(client.get("/api/v1/bodies").json()) == 3


def test_lenses_crud_zoom_validation_and_compatibility_filter(
    api_context: tuple[TestClient, AppDependencies],
) -> None:
    """Valida lentes, rechazo de zoom min > max (422) y compatible_body_id."""
    client, deps = api_context
    ids = _seed_ids(deps)

    body = _create_interchangeable_body(client, ids)
    fixed_body = _create_fixed_lens_body(client, ids)
    nikkor = _create_lens(client, ids["mount_nikon"])
    _create_lens(client, ids["mount_canon"], brand="Canon", model="FD 50mm f/1.8")

    invalid_zoom = client.post(
        "/api/v1/lenses",
        json={
            "brand": "Nikkor",
            "model": "Zoom inválido",
            "focal_length_min_mm": 70.0,
            "focal_length_max_mm": 24.0,
            "max_aperture": 2.8,
            "min_aperture": 22.0,
            "mount_id": ids["mount_nikon"],
            "focus_type": "MF",
            "filter_diameter_mm": 77.0,
            "notes": "",
        },
    )
    assert invalid_zoom.status_code == 422
    assert invalid_zoom.json()["code"] == "VALIDATION_ERROR"

    compat = client.get("/api/v1/lenses", params={"compatible_body_id": body["id"]})
    assert compat.status_code == 200
    assert [lens["id"] for lens in compat.json()] == [nikkor["id"]]

    compat_fixed = client.get("/api/v1/lenses", params={"compatible_body_id": fixed_body["id"]})
    assert compat_fixed.status_code == 200
    assert compat_fixed.json() == []

    by_mount = client.get("/api/v1/lenses", params={"mount_id": ids["mount_canon"]})
    assert by_mount.status_code == 200
    assert len(by_mount.json()) == 1

    updated = client.put(
        f"/api/v1/lenses/{nikkor['id']}",
        json={
            "brand": "Nikkor",
            "model": "50mm f/1.4 AI-S",
            "focal_length_min_mm": 50.0,
            "focal_length_max_mm": 50.0,
            "max_aperture": 1.4,
            "min_aperture": 16.0,
            "mount_id": ids["mount_nikon"],
            "focus_type": "MF",
            "filter_diameter_mm": 52.0,
            "notes": "Limpio",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["notes"] == "Limpio"

    archived = client.patch(
        f"/api/v1/lenses/{nikkor['id']}/status",
        json={"status": RecordStatus.ARCHIVED.value},
    )
    assert archived.status_code == 200
    assert client.get("/api/v1/lenses", params={"compatible_body_id": body["id"]}).json() == []
    assert (
        len(
            client.get(
                "/api/v1/lenses",
                params={"compatible_body_id": body["id"], "include_archived": True},
            ).json()
        )
        == 1
    )


def test_accessories_crud_and_explicit_mn_compatibility(
    api_context: tuple[TestClient, AppDependencies],
) -> None:
    """Valida accesorios M:N explícitos, filtros y archivo/reactivación."""
    client, deps = api_context
    ids = _seed_ids(deps)

    fm2 = _create_interchangeable_body(client, ids)
    other = _create_interchangeable_body(
        client, ids, brand="Canon", model="AE-1", mount_key="mount_canon"
    )

    motor = _create_accessory(client, ids["acc_type"], [fm2["id"]], name="Motor MD-12")
    _create_accessory(client, ids["acc_type"], [], name="Accesorio sin cuerpo")

    compat_fm2 = client.get("/api/v1/accessories", params={"compatible_body_id": fm2["id"]})
    assert compat_fm2.status_code == 200
    assert [a["id"] for a in compat_fm2.json()] == [motor["id"]]

    compat_other = client.get("/api/v1/accessories", params={"compatible_body_id": other["id"]})
    assert compat_other.status_code == 200
    assert compat_other.json() == []

    by_type = client.get("/api/v1/accessories", params={"accessory_type_id": ids["acc_type"]})
    assert by_type.status_code == 200
    assert len(by_type.json()) == 2

    updated = client.put(
        f"/api/v1/accessories/{motor['id']}",
        json={
            "name": "Motor MD-12",
            "accessory_type_id": ids["acc_type"],
            "compatible_body_ids": [fm2["id"], other["id"]],
            "notes": "Ahora compartido",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["compatible_body_ids"] == [fm2["id"], other["id"]]

    archived = client.patch(
        f"/api/v1/accessories/{motor['id']}/status",
        json={"status": RecordStatus.ARCHIVED.value},
    )
    assert archived.status_code == 200
    assert len(client.get("/api/v1/accessories").json()) == 1


def test_kits_inv04_validation_and_crud(
    api_context: tuple[TestClient, AppDependencies],
) -> None:
    """Valida creación, edición, filtros, archivo y reglas estrictas INV-04."""
    client, deps = api_context
    ids = _seed_ids(deps)

    fm2 = _create_interchangeable_body(client, ids)
    fixed = _create_fixed_lens_body(client, ids)
    nikkor = _create_lens(client, ids["mount_nikon"])
    canon_lens = _create_lens(client, ids["mount_canon"], brand="Canon", model="FD 35mm f/2")
    motor = _create_accessory(client, ids["acc_type"], [fm2["id"]])
    incompatible_acc = _create_accessory(client, ids["acc_type"], [], name="No compatible")

    bad_mount = client.post(
        "/api/v1/kits",
        json={
            "name": "Kit montura mala",
            "body_id": fm2["id"],
            "default_lens_id": canon_lens["id"],
            "additional_lens_ids": [],
            "accessory_ids": [],
            "notes": "",
        },
    )
    assert bad_mount.status_code == 422
    assert bad_mount.json()["code"] == "KIT_COMPATIBILITY_ERROR"

    bad_fixed = client.post(
        "/api/v1/kits",
        json={
            "name": "Kit fijo con lente",
            "body_id": fixed["id"],
            "default_lens_id": nikkor["id"],
            "additional_lens_ids": [],
            "accessory_ids": [],
            "notes": "",
        },
    )
    assert bad_fixed.status_code == 422
    assert bad_fixed.json()["code"] == "KIT_COMPATIBILITY_ERROR"

    bad_acc = client.post(
        "/api/v1/kits",
        json={
            "name": "Kit accesorio malo",
            "body_id": fm2["id"],
            "default_lens_id": nikkor["id"],
            "additional_lens_ids": [],
            "accessory_ids": [incompatible_acc["id"]],
            "notes": "",
        },
    )
    assert bad_acc.status_code == 422
    assert bad_acc.json()["code"] == "KIT_COMPATIBILITY_ERROR"

    created = client.post(
        "/api/v1/kits",
        json={
            "name": "Kit Calle 35mm",
            "body_id": fm2["id"],
            "default_lens_id": nikkor["id"],
            "additional_lens_ids": [],
            "accessory_ids": [motor["id"]],
            "notes": "Favorito",
        },
    )
    assert created.status_code == 201
    kit = created.json()

    listed = client.get("/api/v1/kits", params={"body_id": fm2["id"], "query": "calle"})
    assert listed.status_code == 200
    assert [k["id"] for k in listed.json()] == [kit["id"]]

    updated = client.put(
        f"/api/v1/kits/{kit['id']}",
        json={
            "name": "Kit Calle 35mm Pro",
            "body_id": fm2["id"],
            "default_lens_id": nikkor["id"],
            "additional_lens_ids": [],
            "accessory_ids": [],
            "notes": "Sin motor",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Kit Calle 35mm Pro"

    archived = client.patch(
        f"/api/v1/kits/{kit['id']}/status",
        json={"status": RecordStatus.ARCHIVED.value},
    )
    assert archived.status_code == 200
    assert client.get("/api/v1/kits").json() == []
    assert len(client.get("/api/v1/kits", params={"include_archived": True}).json()) == 1


def test_structural_edit_locked_for_body_and_lens_in_kit(
    api_context: tuple[TestClient, AppDependencies],
) -> None:
    """Bloquea con 409 cambios de montura en cuerpo/lente usados en un Kit."""
    client, deps = api_context
    ids = _seed_ids(deps)

    fm2 = _create_interchangeable_body(client, ids)
    nikkor = _create_lens(client, ids["mount_nikon"])
    kit_resp = client.post(
        "/api/v1/kits",
        json={
            "name": "Kit Bloqueo",
            "body_id": fm2["id"],
            "default_lens_id": nikkor["id"],
            "additional_lens_ids": [],
            "accessory_ids": [],
            "notes": "",
        },
    )
    assert kit_resp.status_code == 201

    locked_body = client.put(
        f"/api/v1/bodies/{fm2['id']}",
        json={
            "brand": "Nikon",
            "model": "FM2n",
            "nickname": "Titular",
            "serial_number": "SN-001",
            "camera_type": "SLR",
            "technology": "Analógica",
            "compatible_format_ids": [ids["fmt_35"]],
            "interchangeable_lens": True,
            "mount_id": ids["mount_canon"],
            "fixed_lens": None,
            "notes": "",
        },
    )
    assert locked_body.status_code == 409
    assert locked_body.json()["code"] == "STRUCTURAL_EDIT_LOCKED"

    locked_lens = client.put(
        f"/api/v1/lenses/{nikkor['id']}",
        json={
            "brand": "Nikkor",
            "model": "50mm f/1.4 AI-S",
            "focal_length_min_mm": 50.0,
            "focal_length_max_mm": 50.0,
            "max_aperture": 1.4,
            "min_aperture": 16.0,
            "mount_id": ids["mount_canon"],
            "focus_type": "MF",
            "filter_diameter_mm": 52.0,
            "notes": "",
        },
    )
    assert locked_lens.status_code == 409
    assert locked_lens.json()["code"] == "STRUCTURAL_EDIT_LOCKED"


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/bodies/any-id",
        "/api/v1/lenses/any-id",
        "/api/v1/accessories/any-id",
        "/api/v1/kits/any-id",
    ],
)
def test_delete_methods_are_forbidden_inv07(
    api_context: tuple[TestClient, AppDependencies],
    path: str,
) -> None:
    """Verifica que las rutas DELETE responden 405 Method Not Allowed (INV-07)."""
    client, _ = api_context
    response = client.delete(path)
    assert response.status_code == 405
