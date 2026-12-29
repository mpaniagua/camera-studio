"""Prueba de integración End-to-End completa sobre SQLite persistente.

Cubre arranque semilla idempotente, aterrizaje en Sesiones (/), alta de equipo y
kits validados, emisión de códigos de rollo y placa, sesiones analógicas y
digital, exposiciones/anulación sin renumeración, revelado multi-formato con
pausa/reinicio real del servidor/recuperación de temporizador y exportación/
restauración atómica JSON.

See: REQ-001, REQ-014, REQ-020, REQ-025, REQ-026, REQ-027, REQ-029, REQ-032,
    REQ-039, REQ-041, REQ-042, REQ-043, NFR-005
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import cast

from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.application.services import AppDependencies
from camera_studio.config import AppSettings
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.system_adapters import UuidGenerator
from camera_studio.main import create_app


class ControllableClock:
    """Reloj determinista inyectable para verificar persistencia temporal entre reinicios.

    See: REQ-020, REQ-039, NFR-003, NFR-009
    """

    def __init__(self, initial_ms: int, local_year: int = 2026) -> None:
        self._now_ms = initial_ms
        self._local_year = local_year

    def advance_seconds(self, seconds: int) -> None:
        """Avanza el reloj en segundos exactos.

        See: REQ-039, NFR-003
        """
        self._now_ms += seconds * 1000

    def now_ms(self) -> int:
        """Devuelve el tiempo actual en milisegundos epoch UTC.

        See: NFR-003
        """
        return self._now_ms

    def now_iso(self) -> str:
        """Devuelve el tiempo actual en formato ISO 8601 UTC con milisegundos.

        See: NFR-009
        """
        dt = datetime.fromtimestamp(self._now_ms / 1000.0, tz=UTC)
        return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def current_local_year(self) -> int:
        """Devuelve el año calendario configurado para emisión de códigos.

        See: REQ-020
        """
        return self._local_year


def _build_app_with_clock(db_url: str, clock: ControllableClock) -> FastAPI:
    """Crea una instancia limpia de FastAPI apuntando al archivo SQLite y reloj dados.

    See: REQ-001, REQ-039, NFR-005
    """
    app = create_app(AppSettings(database_url=db_url, enable_cache=True))
    engine = create_sqlite_engine(db_url)
    app.state.deps = AppDependencies(
        repository=SqlAlchemyRepository(engine, enable_cache=True),
        clock=clock,
        id_generator=UuidGenerator(),
    )
    return app


def test_full_end_to_end_lifecycle_with_restarts_and_backup(
    tmp_path: Path,
    fixed_now_ms: int,
) -> None:
    """Recorre de principio a fin el flujo MVP sobre SQLite persistente y reinicios.

    See: REQ-001 (AC-001.1, AC-001.2), REQ-014 (INV-04), REQ-020 (INV-01),
        REQ-025, REQ-026, REQ-027, REQ-029, REQ-032, REQ-039 (AC-039.1),
        REQ-041 (AC-041.1), REQ-042, REQ-043 (AC-043.1), NFR-005
    """
    primary_db_url = f"sqlite:///{tmp_path / 'primary.db'}"
    restored_db_url = f"sqlite:///{tmp_path / 'restored.db'}"
    clock = ControllableClock(initial_ms=fixed_now_ms, local_year=2026)

    # 1. Primer arranque con semilla idempotente, edición de fórmula y archivo de fabricante
    app_1 = _build_app_with_clock(primary_db_url, clock)
    with TestClient(app_1) as client:
        # 2. Aterrizaje en vista principal Sesiones (/)
        home = client.get("/")
        assert home.status_code == 200
        assert "Sesiones" in home.text

        formulas_resp = client.get("/api/v1/catalogs/formulas")
        assert formulas_resp.status_code == 200
        formulas = cast(list[dict[str, object]], formulas_resp.json())
        d76 = next(f for f in formulas if f["id"] == "seed-form-d76")
        assert d76["status"] == "Activo"

        d76_step_payloads = [
            {
                "id": s["id"],
                "name": s["name"],
                "duration_seconds": s["duration_seconds"],
                "agitation_notes": s["agitation_notes"],
                "agitation_config": s["agitation_config"],
            }
            for s in cast(list[dict[str, object]], d76["steps"])
        ]
        edit_resp = client.put(
            "/api/v1/catalogs/formulas/seed-form-d76",
            json={
                "name": "Kodak D-76 (Personalizada)",
                "process_id": d76["process_id"],
                "preparation_notes": d76["preparation_notes"],
                "base_dilution": d76["base_dilution"],
                "target_temp_c": d76["target_temp_c"],
                "steps": d76_step_payloads,
            },
        )
        assert edit_resp.status_code == 200

        archive_mfg = client.patch(
            "/api/v1/catalogs/manufacturers/seed-mfg-bergger/status",
            json={"status": "Archivado"},
        )
        assert archive_mfg.status_code == 200
        assert archive_mfg.json()["status"] == "Archivado"

    # Reinicio real de la app sobre el mismo archivo SQLite (AC-001.2)
    app_2 = _build_app_with_clock(primary_db_url, clock)
    with TestClient(app_2) as client:
        formulas_after = cast(
            list[dict[str, object]],
            client.get("/api/v1/catalogs/formulas").json(),
        )
        assert len(formulas_after) == 5
        d76_after = next(f for f in formulas_after if f["id"] == "seed-form-d76")
        assert d76_after["name"] == "Kodak D-76 (Personalizada)"

        mfgs_active = cast(
            list[dict[str, object]],
            client.get("/api/v1/catalogs/manufacturers").json(),
        )
        assert all(m["id"] != "seed-mfg-bergger" for m in mfgs_active)

        mfgs_all = cast(
            list[dict[str, object]],
            client.get("/api/v1/catalogs/manufacturers?include_archived=true").json(),
        )
        bergger = next(m for m in mfgs_all if m["id"] == "seed-mfg-bergger")
        assert bergger["status"] == "Archivado"

        # 3. Alta de equipo analógico 35mm, Gran Formato 4x5 y Digital + Kits (INV-04)
        body_35 = client.post(
            "/api/v1/bodies",
            json={
                "brand": "Nikon",
                "model": "FM2n",
                "nickname": "FM2 Negra",
                "camera_type": "SLR",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-35-ff"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-nikon-f",
            },
        )
        assert body_35.status_code == 201
        body_35_id = str(body_35.json()["id"])

        lens_50 = client.post(
            "/api/v1/lenses",
            json={
                "brand": "Nikon",
                "model": "Nikkor 50mm f/1.4",
                "focal_length_min_mm": 50.0,
                "focal_length_max_mm": 50.0,
                "max_aperture": 1.4,
                "mount_id": "seed-mnt-nikon-f",
                "focus_type": "MF",
            },
        )
        assert lens_50.status_code == 201
        lens_50_id = str(lens_50.json()["id"])

        kit_35 = client.post(
            "/api/v1/kits",
            json={
                "name": "Calle 35mm",
                "body_id": body_35_id,
                "default_lens_id": lens_50_id,
            },
        )
        assert kit_35.status_code == 201
        kit_35_id = str(kit_35.json()["id"])

        body_4x5 = client.post(
            "/api/v1/bodies",
            json={
                "brand": "Intrepid",
                "model": "4x5 Mk5",
                "camera_type": "Gran Formato",
                "technology": "Analógica",
                "compatible_format_ids": ["seed-fmt-lf-4x5"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-copal",
            },
        )
        assert body_4x5.status_code == 201
        body_4x5_id = str(body_4x5.json()["id"])

        lens_150 = client.post(
            "/api/v1/lenses",
            json={
                "brand": "Rodenstock",
                "model": "Sironar-N 150mm f/5.6",
                "focal_length_min_mm": 150.0,
                "focal_length_max_mm": 150.0,
                "max_aperture": 5.6,
                "mount_id": "seed-mnt-copal",
                "focus_type": "MF",
            },
        )
        assert lens_150.status_code == 201
        lens_150_id = str(lens_150.json()["id"])

        kit_4x5 = client.post(
            "/api/v1/kits",
            json={
                "name": "Paisaje 4x5",
                "body_id": body_4x5_id,
                "default_lens_id": lens_150_id,
            },
        )
        assert kit_4x5.status_code == 201
        kit_4x5_id = str(kit_4x5.json()["id"])

        body_dig = client.post(
            "/api/v1/bodies",
            json={
                "brand": "Fujifilm",
                "model": "X-T5",
                "camera_type": "Mirrorless",
                "technology": "Digital",
                "compatible_format_ids": ["seed-fmt-dig-apsc"],
                "interchangeable_lens": True,
                "mount_id": "seed-mnt-fujifilm-x",
            },
        )
        assert body_dig.status_code == 201
        body_dig_id = str(body_dig.json()["id"])

        lens_23 = client.post(
            "/api/v1/lenses",
            json={
                "brand": "Fujifilm",
                "model": "XF 23mm f/2",
                "focal_length_min_mm": 23.0,
                "focal_length_max_mm": 23.0,
                "max_aperture": 2.0,
                "mount_id": "seed-mnt-fujifilm-x",
                "focus_type": "AF",
            },
        )
        assert lens_23.status_code == 201
        lens_23_id = str(lens_23.json()["id"])

        kit_dig = client.post(
            "/api/v1/kits",
            json={
                "name": "Digital Diario",
                "body_id": body_dig_id,
                "default_lens_id": lens_23_id,
            },
        )
        assert kit_dig.status_code == 201
        kit_dig_id = str(kit_dig.json()["id"])

        # 4. Alta de rollo 35mm y placa 4x5 (INV-01, INV-03)
        roll_35 = client.post(
            "/api/v1/rolls",
            json={
                "film_stock_id": "seed-stock-trix-400",
                "format_id": "seed-fmt-35-ff",
                "expected_exposures": 36,
                "planned_effective_iso": 400,
            },
        )
        assert roll_35.status_code == 201
        assert roll_35.json()["code"] == "35-2026-001"
        roll_35_id = str(roll_35.json()["id"])

        plate_4x5 = client.post(
            "/api/v1/rolls",
            json={
                "film_stock_id": "seed-stock-fp4-125",
                "format_id": "seed-fmt-lf-4x5",
                "expected_exposures": 10,  # Debe forzarse a 1 en Gran Formato
                "planned_effective_iso": 125,
                "holder_label": "Chasis #1 - Lado A",
            },
        )
        assert plate_4x5.status_code == 201
        assert plate_4x5.json()["code"] == "4X5-2026-001"
        assert plate_4x5.json()["expected_exposures"] == 1
        plate_4x5_id = str(plate_4x5.json()["id"])

        # 5. Inicio simultáneo de sesiones analógica 35mm, 4x5 y digital
        sess_35 = client.post(
            "/api/v1/sessions",
            json={
                "title": "Centro Histórico",
                "kit_id": kit_35_id,
                "film_roll_id": roll_35_id,
                "frame_format_id": "seed-fmt-35-ff",
            },
        )
        assert sess_35.status_code == 201
        sess_35_id = str(sess_35.json()["id"])

        sess_4x5 = client.post(
            "/api/v1/sessions",
            json={
                "title": "Retrato Estudio 4x5",
                "kit_id": kit_4x5_id,
                "film_roll_id": plate_4x5_id,
                "frame_format_id": "seed-fmt-lf-4x5",
            },
        )
        assert sess_4x5.status_code == 201
        sess_4x5_id = str(sess_4x5.json()["id"])

        sess_dig = client.post(
            "/api/v1/sessions",
            json={
                "title": "Pruebas Digital",
                "kit_id": kit_dig_id,
            },
        )
        assert sess_dig.status_code == 201
        assert sess_dig.json()["type"] == "Digital"
        assert sess_dig.json()["film_roll_id"] is None
        sess_dig_id = str(sess_dig.json()["id"])

        # Verificar ambos rollos pasaron atómicamente a Cargado
        rolls_now = {r["id"]: r for r in client.get("/api/v1/rolls").json()}
        assert rolls_now[roll_35_id]["status"] == "Cargado"
        assert rolls_now[plate_4x5_id]["status"] == "Cargado"

        # 6. Exposiciones: herencia de lente 35mm, tope duro 4x5 + anulación sin renumerar, digital
        exp_35 = client.post(
            f"/api/v1/sessions/{sess_35_id}/exposures",
            json={
                "effective_iso": 400,
                "shutter_speed": "1/250",
                "aperture": "f/5.6",
            },
        )
        assert exp_35.status_code == 201
        assert exp_35.json()["exposure"]["lens_id"] == lens_50_id
        assert exp_35.json()["exposure"]["frame_number"] == 1

        exp_4x5_1 = client.post(
            f"/api/v1/sessions/{sess_4x5_id}/exposures",
            json={"effective_iso": 125, "shutter_speed": "1/15", "aperture": "f/16"},
        )
        assert exp_4x5_1.status_code == 201
        exp_4x5_1_id = str(exp_4x5_1.json()["exposure"]["id"])

        # Bloqueo 2ª exposición activa en placa 4x5 (AC-030.2)
        exp_4x5_blocked = client.post(
            f"/api/v1/sessions/{sess_4x5_id}/exposures",
            json={"effective_iso": 125},
        )
        assert exp_4x5_blocked.status_code == 422
        assert exp_4x5_blocked.json()["code"] == "EXPOSURE_LIMIT_EXCEEDED"

        # Anulación sin renumeración y reemplazo #2 (AC-031.1, AC-031.2)
        annul_resp = client.post(
            f"/api/v1/sessions/{sess_4x5_id}/exposures/{exp_4x5_1_id}/annul"
        )
        assert annul_resp.status_code == 200
        assert annul_resp.json()["status"] == "Anulada"

        exp_4x5_2 = client.post(
            f"/api/v1/sessions/{sess_4x5_id}/exposures",
            json={"effective_iso": 125, "shutter_speed": "1/30", "aperture": "f/11"},
        )
        assert exp_4x5_2.status_code == 201
        assert exp_4x5_2.json()["exposure"]["frame_number"] == 2

        detail_4x5 = client.get(f"/api/v1/sessions/{sess_4x5_id}").json()
        assert detail_4x5["active_exposure_count"] == 1
        assert detail_4x5["annulled_exposure_count"] == 1
        assert [e["frame_number"] for e in detail_4x5["exposures"]] == [1, 2]

        exp_dig = client.post(
            f"/api/v1/sessions/{sess_dig_id}/exposures",
            json={"effective_iso": 800, "notes": "Toma digital"},
        )
        assert exp_dig.status_code == 201

        # 7. Finalización de sesiones y cola de revelado (excluye digital, AC-034.1)
        assert client.post(f"/api/v1/sessions/{sess_35_id}/finish").status_code == 200
        assert client.post(f"/api/v1/sessions/{sess_4x5_id}/finish").status_code == 200
        assert client.post(f"/api/v1/sessions/{sess_dig_id}/finish").status_code == 200

        pending_rolls = client.get("/api/v1/developing/pending-rolls").json()
        pending_ids = {r["id"] for r in pending_rolls}
        assert pending_ids == {roll_35_id, plate_4x5_id}

        # 8. Tanda multi-formato en modo Temporizador con reinicio real del servidor (AC-039.1)
        d76_steps = d76_after["steps"]
        dev_resp = client.post(
            "/api/v1/developing/sessions",
            json={
                "mode": "Temporizador",
                "film_roll_ids": [roll_35_id, plate_4x5_id],
                "process_id": "seed-proc-bw",
                "formula_id": "seed-form-d76",
                "dilution": "1+1",
                "actual_temp_c": 20.0,
                "push_pull_stops": 0.0,
                "steps": [
                    {
                        "name": str(s["name"]),
                        "planned_duration_seconds": cast(int, s["duration_seconds"]),
                        "agitation_notes": str(s["agitation_notes"]),
                        "agitation_config": s["agitation_config"],
                    }
                    for s in cast(list[dict[str, object]], d76_steps)
                ],
            },
        )
        assert dev_resp.status_code == 201
        dev_session_id = str(dev_resp.json()["session"]["id"])

        start_resp = client.post(f"/api/v1/developing/sessions/{dev_session_id}/timer/start")
        assert start_resp.status_code == 200
        assert start_resp.json()["timer_snapshot"]["is_running"] is True

        # Avanzar 90 s con el servidor encendido
        clock.advance_seconds(90)
        mid_active = client.get("/api/v1/developing/active")
        assert mid_active.status_code == 200
        assert mid_active.json()["timer_snapshot"]["elapsed_ms"] == 90_000

    # Cerrar servidor y avanzar reloj 45 s antes de reiniciar (AC-039.1)
    clock.advance_seconds(45)
    app_3 = _build_app_with_clock(primary_db_url, clock)
    with TestClient(app_3) as client:
        recovered = client.get("/api/v1/developing/active")
        assert recovered.status_code == 200
        assert recovered.json()["session"]["id"] == dev_session_id
        assert recovered.json()["timer_snapshot"]["elapsed_ms"] == 135_000

        # Verificar banner persistente de recuperación en la vista principal /
        home_with_timer = client.get("/")
        assert home_with_timer.status_code == 200
        assert f"/revelado/{dev_session_id}/temporizador" in home_with_timer.text

        # 9. Completar revelado -> ambos rollos pasan atómicamente a Revelado (AC-041.1)
        complete_resp = client.post(
            f"/api/v1/developing/sessions/{dev_session_id}/complete",
            json={"result_notes": "Densidad y contraste óptimos"},
        )
        assert complete_resp.status_code == 200
        assert complete_resp.json()["status"] == "Completada"
        assert client.get("/api/v1/developing/pending-rolls").json() == []

        rolls_after_dev = {r["id"]: r for r in client.get("/api/v1/rolls").json()}
        assert rolls_after_dev[roll_35_id]["status"] == "Revelado"
        assert rolls_after_dev[plate_4x5_id]["status"] == "Revelado"

        # 10. Exportación JSON completa y rechazo seguro de respaldo corrupto (AC-044.1)
        export_resp = client.get("/api/v1/backup/export")
        assert export_resp.status_code == 200
        assert "camera-studio-backup.json" in export_resp.headers["content-disposition"]
        exported_json = export_resp.text
        parsed = json.loads(exported_json)
        assert parsed["schemaVersion"] == 1
        assert parsed["appName"] == "Camera Studio"

        bad_restore = client.post(
            "/api/v1/backup/restore",
            json={"raw_json": "{corrupt json", "confirm": True},
        )
        assert bad_restore.status_code == 422
        assert bad_restore.json()["code"] == "INVALID_BACKUP_FILE"
        # Datos primarios intactos
        assert len(client.get("/api/v1/sessions").json()) == 3

    # Restauración atómica en una base SQLite nueva preservando consecutivos (INV-01, AC-043.1)
    app_restored = _build_app_with_clock(restored_db_url, clock)
    with TestClient(app_restored) as client:
        validate_resp = client.post(
            "/api/v1/backup/validate",
            json={"raw_json": exported_json},
        )
        assert validate_resp.status_code == 200
        assert validate_resp.json()["valid"] is True

        restore_resp = client.post(
            "/api/v1/backup/restore",
            json={"raw_json": exported_json, "confirm": True},
        )
        assert restore_resp.status_code == 200
        assert restore_resp.json()["restored"] is True

        # Consecutivo preservado: el siguiente rollo 35mm debe ser 35-2026-002 (INV-01)
        next_roll = client.post(
            "/api/v1/rolls",
            json={
                "film_stock_id": "seed-stock-hp5-400",
                "format_id": "seed-fmt-35-ff",
                "expected_exposures": 36,
                "planned_effective_iso": 400,
            },
        )
        assert next_roll.status_code == 201
        assert next_roll.json()["code"] == "35-2026-002"
        assert len(client.get("/api/v1/sessions").json()) == 3
