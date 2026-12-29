"""Pruebas de integración HTTP para el router REST de sesiones y exposiciones.

Cubre ordenamiento prioritario, búsqueda por código de rollo, inicio analógico y
digital, validaciones de rollo/placa, advertencia suave en rollo, bloqueo 422 en
Gran Formato y desbloqueo tras anulación, lente fuera de kit, edición,
anulación sin renumeración, finalización, archivo/restauración y rechazo 405 en
peticiones DELETE.

See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.sessions import router as sessions_router
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.types import (
    BodyTechnology,
    CameraBody,
    CameraType,
    FilmRoll,
    FilmRollStatus,
    FocusType,
    Kit,
    Lens,
    RecordStatus,
)
from camera_studio.infrastructure.ports import WriteBatch


@dataclass(frozen=True, slots=True)
class SessionApiFixture:
    client: TestClient
    deps: AppDependencies
    analog_kit_id: str
    digital_kit_id: str
    lf_kit_id: str
    lens_50_id: str
    lens_28_id: str
    outsider_lens_id: str
    roll_35_id: str
    roll_35_code: str
    sheet_4x5_id: str


def _seed_test_equipment(deps: AppDependencies) -> dict[str, str]:
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    fmt_35 = next(f for f in dataset.negative_formats if f.id == "seed-fmt-35-ff")
    fmt_lf = next(f for f in dataset.negative_formats if f.id == "seed-fmt-lf-4x5")
    fmt_dig = next(f for f in dataset.negative_formats if f.id == "seed-fmt-dig-ff")
    mount_f = next(m for m in dataset.lens_mounts if "Nikon F" in m.name)
    mount_other = next(m for m in dataset.lens_mounts if m.id != mount_f.id)
    mount_lf = next(
        m for m in dataset.lens_mounts if m.id != mount_f.id and m.id != mount_other.id
    )
    stock_35 = next(
        s for s in dataset.film_stocks if any(c.value == "35mm" for c in s.available_categories)
    )
    stock_lf = next(
        s
        for s in dataset.film_stocks
        if any(c.value == "Gran Formato" for c in s.available_categories)
    )

    body_analog = CameraBody(
        id="body-analog-1",
        brand="Nikon",
        model="FM2n",
        nickname="FM2n Negra",
        serial_number="SN-001",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=(fmt_35.id,),
        interchangeable_lens=True,
        mount_id=mount_f.id,
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    body_digital = CameraBody(
        id="body-digital-1",
        brand="Nikon",
        model="Z6",
        nickname="Z6",
        serial_number="SN-002",
        camera_type=CameraType.MIRRORLESS,
        technology=BodyTechnology.DIGITAL,
        compatible_format_ids=(fmt_dig.id,),
        interchangeable_lens=True,
        mount_id=mount_f.id,
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    body_lf = CameraBody(
        id="body-lf-1",
        brand="Linhof",
        model="Technika",
        nickname="4x5",
        serial_number="SN-003",
        camera_type=CameraType.LARGE_FORMAT,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=(fmt_lf.id,),
        interchangeable_lens=True,
        mount_id=mount_lf.id,
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    lens_50 = Lens(
        id="lens-50",
        brand="Nikon",
        model="50mm f/1.4",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id=mount_f.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_28 = Lens(
        id="lens-28",
        brand="Nikon",
        model="28mm f/2.8",
        focal_length_min_mm=28.0,
        focal_length_max_mm=28.0,
        max_aperture=2.8,
        min_aperture=22.0,
        mount_id=mount_f.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_outsider = Lens(
        id="lens-outsider",
        brand="Canon",
        model="35mm f/2",
        focal_length_min_mm=35.0,
        focal_length_max_mm=35.0,
        max_aperture=2.0,
        min_aperture=22.0,
        mount_id=mount_other.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_lf = Lens(
        id="lens-lf-150",
        brand="Schneider",
        model="Symmar-S 150mm f/5.6",
        focal_length_min_mm=150.0,
        focal_length_max_mm=150.0,
        max_aperture=5.6,
        min_aperture=64.0,
        mount_id=mount_lf.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=58.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    kit_analog = Kit(
        id="kit-analog-1",
        name="Kit Calle 35mm",
        body_id=body_analog.id,
        default_lens_id=lens_50.id,
        additional_lens_ids=(lens_28.id,),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit_digital = Kit(
        id="kit-digital-1",
        name="Kit Digital Z6",
        body_id=body_digital.id,
        default_lens_id=lens_50.id,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit_lf = Kit(
        id="kit-lf-1",
        name="Kit Gran Formato 4x5",
        body_id=body_lf.id,
        default_lens_id=lens_lf.id,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    from camera_studio.application.session_use_cases import create_film_roll_use_case
    from camera_studio.domain.film_roll_rules import FilmRollInput

    deps.repository.commit_batch(
        WriteBatch(
            camera_bodies=(body_analog, body_digital, body_lf),
            lenses=(lens_50, lens_28, lens_outsider, lens_lf),
            kits=(kit_analog, kit_digital, kit_lf),
        )
    )

    roll_35 = create_film_roll_use_case(
        deps,
        FilmRollInput(
            film_stock_id=stock_35.id,
            format_id=fmt_35.id,
            expected_exposures=2,
            planned_effective_iso=400,
            holder_label="",
            notes="Rollo prueba",
        ),
    )
    sheet_4x5 = create_film_roll_use_case(
        deps,
        FilmRollInput(
            film_stock_id=stock_lf.id,
            format_id=fmt_lf.id,
            expected_exposures=1,
            planned_effective_iso=100,
            holder_label="Chasis A-1",
            notes="Placa prueba",
        ),
    )

    return {
        "analog_kit_id": kit_analog.id,
        "digital_kit_id": kit_digital.id,
        "lf_kit_id": kit_lf.id,
        "lens_50_id": lens_50.id,
        "lens_28_id": lens_28.id,
        "outsider_lens_id": lens_outsider.id,
        "roll_35_id": roll_35.id,
        "roll_35_code": roll_35.code,
        "sheet_4x5_id": sheet_4x5.id,
    }


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[SessionApiFixture]:
    db_file = tmp_path / "test_sessions.db"
    deps = create_runtime_dependencies(f"sqlite:///{db_file}")
    initialize_application_storage(deps)
    ids = _seed_test_equipment(deps)

    app = FastAPI()
    register_domain_exception_handlers(app)
    app.state.deps = deps
    app.include_router(sessions_router)

    try:
        yield SessionApiFixture(
            client=TestClient(app),
            deps=deps,
            **ids,
        )
    finally:
        deps.repository.close()


def _get_roll(deps: AppDependencies, roll_id: str) -> FilmRoll:
    dataset = deps.repository.load_dataset()
    return next(item for item in dataset.film_rolls if item.id == roll_id)


def test_start_analog_and_digital_sessions_and_roll_guards(api: SessionApiFixture) -> None:
    """Valida inicio analógico/digital, cambio a Cargado y rechazos 409 (AC-026.1..AC-027.2)."""
    res_analog = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Paseo Centro",
            "kit_id": api.analog_kit_id,
            "film_roll_id": api.roll_35_id,
            "location": "CDMX",
        },
    )
    assert res_analog.status_code == 201
    analog_data = res_analog.json()
    assert analog_data["type"] == "Analógica"
    assert analog_data["status"] == "En curso"
    assert analog_data["film_roll_id"] == api.roll_35_id
    assert _get_roll(api.deps, api.roll_35_id).status is FilmRollStatus.LOADED

    # Rollo ya cargado -> 409 (AC-022.1)
    res_reused = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Segunda con mismo rollo",
            "kit_id": api.analog_kit_id,
            "film_roll_id": api.roll_35_id,
        },
    )
    assert res_reused.status_code == 409
    assert res_reused.json()["code"] == "ROLL_ALREADY_ASSIGNED"

    # Digital sin rollo -> 201 (AC-027.1)
    res_digital = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Estudio Digital",
            "kit_id": api.digital_kit_id,
        },
    )
    assert res_digital.status_code == 201
    assert res_digital.json()["type"] == "Digital"
    assert res_digital.json()["film_roll_id"] is None

    # Digital con rollo -> 409 (AC-027.2)
    res_digital_with_roll = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Digital inválida",
            "kit_id": api.digital_kit_id,
            "film_roll_id": api.sheet_4x5_id,
        },
    )
    assert res_digital_with_roll.status_code == 409
    assert res_digital_with_roll.json()["code"] == "DIGITAL_FILM_FORBIDDEN"


def test_list_ordering_filters_and_archive_visibility(api: SessionApiFixture) -> None:
    """Valida orden prioritario, búsqueda por código de rollo y ocultación de archivadas."""
    first = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Sesión Finalizada Antigua",
            "kit_id": api.digital_kit_id,
        },
    ).json()
    api.client.post(f"/api/v1/sessions/{first['id']}/finish")

    archived = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Sesión Archivada",
            "kit_id": api.digital_kit_id,
        },
    ).json()
    api.client.post(f"/api/v1/sessions/{archived['id']}/finish")
    patch_arch = api.client.patch(
        f"/api/v1/sessions/{archived['id']}/archive",
        json={"archived": True},
    )
    assert patch_arch.status_code == 200
    assert patch_arch.json()["status"] == "Archivada"

    in_progress = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Sesión Activa con Rollo",
            "kit_id": api.analog_kit_id,
            "film_roll_id": api.roll_35_id,
        },
    ).json()

    # Por defecto: En curso primero, Finalizada después, Archivada oculta (AC-025.1)
    listed = api.client.get("/api/v1/sessions/")
    assert listed.status_code == 200
    listed_ids = [s["id"] for s in listed.json()]
    assert listed_ids == [in_progress["id"], first["id"]]

    # include_archived=true muestra también archivadas
    with_archived = api.client.get("/api/v1/sessions/?include_archived=true")
    assert with_archived.status_code == 200
    assert archived["id"] in [s["id"] for s in with_archived.json()]

    # Búsqueda por código de rollo
    by_roll_code = api.client.get(f"/api/v1/sessions/?query={api.roll_35_code}")
    assert by_roll_code.status_code == 200
    assert [s["id"] for s in by_roll_code.json()] == [in_progress["id"]]

    # Reactivar sesión archivada
    unarch = api.client.patch(
        f"/api/v1/sessions/{archived['id']}/archive",
        json={"archived": False},
    )
    assert unarch.status_code == 200
    assert unarch.json()["status"] == "Finalizada"


def test_exposure_lifecycle_roll_warning_update_annul_and_finish(
    api: SessionApiFixture,
) -> None:
    """Valida exposiciones en rollo, advertencia suave, lente ajeno, edición y cierre."""
    session = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Rollo 35mm Prueba",
            "kit_id": api.analog_kit_id,
            "film_roll_id": api.roll_35_id,
        },
    ).json()
    session_id = session["id"]

    # Detalle inexistente -> 404
    assert api.client.get("/api/v1/sessions/missing-id").status_code == 404

    # 1ª exposición hereda lente por defecto del kit
    exp1_res = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 400, "shutter_speed": "1/250", "aperture": "f/5.6"},
    )
    assert exp1_res.status_code == 201
    exp1_payload = exp1_res.json()
    assert exp1_payload["exposure"]["frame_number"] == 1
    assert exp1_payload["exposure"]["lens_id"] == api.lens_50_id
    assert exp1_payload["exceeded_expected_warning"] is False

    # Lente fuera del kit -> 422 (AC-030.1)
    bad_lens = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"lens_id": api.outsider_lens_id, "effective_iso": 400},
    )
    assert bad_lens.status_code == 422
    assert bad_lens.json()["code"] == "LENS_NOT_IN_KIT"

    # 2ª exposición alcanza capacidad esperada (2) -> exceeded_expected_warning=True (AC-030.3)
    exp2_res = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"lens_id": api.lens_28_id, "effective_iso": 400, "aperture": "f/8"},
    )
    assert exp2_res.status_code == 201
    assert exp2_res.json()["exposure"]["frame_number"] == 2
    assert exp2_res.json()["exceeded_expected_warning"] is True

    # Edición (PUT) conserva frame_number
    exp1_id = exp1_payload["exposure"]["id"]
    upd_res = api.client.put(
        f"/api/v1/sessions/{session_id}/exposures/{exp1_id}",
        json={
            "lens_id": api.lens_28_id,
            "effective_iso": 800,
            "shutter_speed": "1/500",
            "aperture": "f/4",
            "notes": "Forzado",
        },
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["frame_number"] == 1
    assert upd_res.json()["effective_iso"] == 800
    assert upd_res.json()["notes"] == "Forzado"

    # Anulación sin renumeración (AC-031.1)
    annul_res = api.client.post(f"/api/v1/sessions/{session_id}/exposures/{exp1_id}/annul")
    assert annul_res.status_code == 200
    assert annul_res.json()["status"] == "Anulada"

    detail = api.client.get(f"/api/v1/sessions/{session_id}")
    assert detail.status_code == 200
    detail_json = detail.json()
    assert detail_json["active_exposure_count"] == 1
    assert detail_json["annulled_exposure_count"] == 1
    assert [e["frame_number"] for e in detail_json["exposures"]] == [1, 2]

    list_exps = api.client.get(f"/api/v1/sessions/{session_id}/exposures")
    assert list_exps.status_code == 200
    assert [e["frame_number"] for e in list_exps.json()] == [1, 2]

    # Finalizar sesión -> rollo pasa a Expuesto (Por revelar) (AC-032.1)
    finish_res = api.client.post(f"/api/v1/sessions/{session_id}/finish")
    assert finish_res.status_code == 200
    assert finish_res.json()["status"] == "Finalizada"
    assert _get_roll(api.deps, api.roll_35_id).status is FilmRollStatus.EXPOSED

    # Bloquea nuevas exposiciones tras finalizar -> 409
    after_finish = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 400},
    )
    assert after_finish.status_code == 409
    assert after_finish.json()["code"] == "INVALID_STATE_TRANSITION"


def test_large_format_sheet_limit_and_annul_unlock(api: SessionApiFixture) -> None:
    """Bloquea 2ª exposición activa en placa 4×5 y desbloquea al anular la 1ª."""
    session = api.client.post(
        "/api/v1/sessions/",
        json={
            "title": "Retrato Placa 4x5",
            "kit_id": api.lf_kit_id,
            "film_roll_id": api.sheet_4x5_id,
        },
    ).json()
    session_id = session["id"]

    first = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 100, "shutter_speed": "1/15", "aperture": "f/16"},
    )
    assert first.status_code == 201
    first_id = first.json()["exposure"]["id"]

    # 2ª exposición activa en placa -> 422 (AC-030.2)
    second_blocked = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 100},
    )
    assert second_blocked.status_code == 422
    assert second_blocked.json()["code"] == "EXPOSURE_LIMIT_EXCEEDED"

    # Anular la 1ª desbloquea una nueva toma en frame_number 2 (AC-031.2)
    annul_res = api.client.post(f"/api/v1/sessions/{session_id}/exposures/{first_id}/annul")
    assert annul_res.status_code == 200

    second_ok = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 100, "shutter_speed": "1/8", "aperture": "f/22"},
    )
    assert second_ok.status_code == 201
    assert second_ok.json()["exposure"]["frame_number"] == 2


def test_delete_methods_are_rejected_with_405(api: SessionApiFixture) -> None:
    """Confirma que no existen rutas DELETE en sesiones ni exposiciones (INV-07)."""
    session = api.client.post(
        "/api/v1/sessions/",
        json={"title": "Digital DELETE check", "kit_id": api.digital_kit_id},
    ).json()
    session_id = session["id"]
    exp = api.client.post(
        f"/api/v1/sessions/{session_id}/exposures",
        json={"effective_iso": 200},
    ).json()["exposure"]

    assert api.client.delete(f"/api/v1/sessions/{session_id}").status_code == 405
    exp_delete = api.client.delete(f"/api/v1/sessions/{session_id}/exposures/{exp['id']}")
    assert exp_delete.status_code == 405
