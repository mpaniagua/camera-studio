"""Pruebas de integración HTTP para el router REST de respaldo y restauración.

Verifica la exportación descargable JSON v1, la validación previa sin efectos
secundarios sobre SQLite, la exigencia de confirmación explícita, el rechazo
atómico de respaldos corruptos o con referencias rotas, la restauración exitosa
y el rechazo ``405`` ante peticiones ``DELETE`` (``INV-07``).

See: REQ-042..REQ-044 (AC-042.1, AC-043.1, AC-043.2, AC-044.1), INV-09, NFR-007, NFR-009
"""

from __future__ import annotations

import json
from collections.abc import Generator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import register_domain_exception_handlers
from camera_studio.api.routers.backup import router as backup_router
from camera_studio.application.catalog_use_cases import save_lens_mount
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.catalog_rules import SimpleCatalogInput
from camera_studio.domain.errors import DomainErrorCode


def _build_test_app(db_path: Path) -> tuple[FastAPI, AppDependencies]:
    database_url = f"sqlite:///{db_path}"
    deps = create_runtime_dependencies(database_url, enable_cache=True)
    initialize_application_storage(deps)
    app = FastAPI()
    register_domain_exception_handlers(app)
    app.state.deps = deps
    app.include_router(backup_router)
    return app, deps


@pytest.fixture()
def backup_client(tmp_path: Path) -> Generator[tuple[TestClient, AppDependencies], None, None]:
    """Crea una app FastAPI aislada con SQLite temporal sembrado."""
    app, deps = _build_test_app(tmp_path / "camera_studio_backup_test.db")
    try:
        with TestClient(app) as client:
            yield client, deps
    finally:
        deps.repository.close()


def test_export_backup_returns_downloadable_canonical_json(
    backup_client: tuple[TestClient, AppDependencies],
) -> None:
    """Exporta JSON v1 válido con Content-Disposition y datos locales (AC-042.1)."""
    client, _deps = backup_client

    response = client.get("/api/v1/backup/export")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    disposition = response.headers.get("content-disposition", "")
    assert "attachment" in disposition
    assert ".json" in disposition

    payload = response.json()
    assert payload["schemaVersion"] == 1
    assert payload["appName"] == "Camera Studio"
    exported_at = payload["exportedAt"]
    assert isinstance(exported_at, str)
    # Verifica formato ISO 8601 UTC parseable
    parsed_dt = datetime.fromisoformat(exported_at.replace("Z", "+00:00"))
    assert parsed_dt.tzinfo is not None

    data = payload["data"]
    assert len(data["negativeFormats"]) == 16
    assert len(data["lensMounts"]) == 12
    assert len(data["devProcesses"]) == 4
    assert "codeSequences" in data


def test_validate_backup_accepts_valid_and_rejects_corrupt_without_touching_db(
    backup_client: tuple[TestClient, AppDependencies],
) -> None:
    """Valida respaldo válido e inválido sin alterar SQLite (AC-044.1)."""
    client, deps = backup_client

    export_resp = client.get("/api/v1/backup/export")
    assert export_resp.status_code == 200
    valid_raw_json = export_resp.text

    valid_resp = client.post("/api/v1/backup/validate", json={"raw_json": valid_raw_json})
    assert valid_resp.status_code == 200
    valid_body = valid_resp.json()
    assert valid_body["valid"] is True
    assert valid_body["errors"] == []
    assert valid_body["summary"] is not None
    assert valid_body["summary"]["schema_version"] == 1
    assert valid_body["summary"]["total_records"] > 0

    # Caso 1: JSON sintácticamente corrupto
    before_dataset = deps.repository.load_dataset()
    corrupt_resp = client.post("/api/v1/backup/validate", json={"raw_json": "{corrupto"})
    assert corrupt_resp.status_code == 200
    corrupt_body = corrupt_resp.json()
    assert corrupt_body["valid"] is False
    assert len(corrupt_body["errors"]) >= 1
    assert corrupt_body["summary"] is None

    # Caso 2: Referencia foránea rota en filmStocks -> manufacturerId inexistente
    parsed = json.loads(valid_raw_json)
    parsed["data"]["filmStocks"][0]["manufacturerId"] = "non-existent-manufacturer"
    broken_ref_raw = json.dumps(parsed)

    broken_resp = client.post("/api/v1/backup/validate", json={"raw_json": broken_ref_raw})
    assert broken_resp.status_code == 200
    broken_body = broken_resp.json()
    assert broken_body["valid"] is False
    assert len(broken_body["errors"]) >= 1
    assert broken_body["summary"] is None

    after_dataset = deps.repository.load_dataset()
    assert after_dataset == before_dataset


def test_restore_backup_requires_confirmation_flag(
    backup_client: tuple[TestClient, AppDependencies],
) -> None:
    """Rechaza con 422 si confirm=False preservando SQLite intacta (AC-043.2)."""
    client, deps = backup_client

    raw_backup = client.get("/api/v1/backup/export").text
    save_lens_mount(deps, SimpleCatalogInput(name="Montura Temporal", notes_or_description=""))
    before_names = {m.name for m in deps.repository.load_dataset().lens_mounts}
    assert "Montura Temporal" in before_names

    response = client.post(
        "/api/v1/backup/restore",
        json={"raw_json": raw_backup, "confirm": False},
    )

    assert response.status_code == 422
    assert response.json()["code"] == DomainErrorCode.VALIDATION_ERROR.value
    after_names = {m.name for m in deps.repository.load_dataset().lens_mounts}
    assert after_names == before_names


def test_restore_backup_rejects_corrupt_file_preserving_sqlite(
    backup_client: tuple[TestClient, AppDependencies],
) -> None:
    """Rechaza con 422 INVALID_BACKUP_FILE si el archivo es inválido (AC-044.1)."""
    client, deps = backup_client

    save_lens_mount(deps, SimpleCatalogInput(name="Montura Protegida", notes_or_description=""))
    before_dataset = deps.repository.load_dataset()

    response = client.post(
        "/api/v1/backup/restore",
        json={"raw_json": '{"schemaVersion": 999}', "confirm": True},
    )

    assert response.status_code == 422
    assert response.json()["code"] == DomainErrorCode.INVALID_BACKUP_FILE.value
    assert deps.repository.load_dataset() == before_dataset


def test_restore_backup_replaces_database_atomically_when_confirmed(
    backup_client: tuple[TestClient, AppDependencies],
) -> None:
    """Restaura atómicamente el estado previo cuando confirm=True (AC-043.1)."""
    client, deps = backup_client

    # 1. Tomar respaldo inicial
    initial_raw = client.get("/api/v1/backup/export").text
    initial_count = len(deps.repository.load_dataset().lens_mounts)

    # 2. Mutar base local agregando una montura nueva
    save_lens_mount(deps, SimpleCatalogInput(name="Montura Nueva", notes_or_description=""))
    mutated_names = {m.name for m in deps.repository.load_dataset().lens_mounts}
    assert "Montura Nueva" in mutated_names
    assert len(mutated_names) == initial_count + 1

    # 3. Restaurar el respaldo inicial confirmado
    response = client.post(
        "/api/v1/backup/restore",
        json={"raw_json": initial_raw, "confirm": True},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["restored"] is True
    assert body["summary"]["schema_version"] == 1
    assert body["summary"]["counts"]["lens_mounts"] == initial_count

    restored_names = {m.name for m in deps.repository.load_dataset().lens_mounts}
    assert "Montura Nueva" not in restored_names
    assert len(restored_names) == initial_count


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/backup/export",
        "/api/v1/backup/validate",
        "/api/v1/backup/restore",
    ],
)
def test_backup_router_forbids_delete_method(
    backup_client: tuple[TestClient, AppDependencies],
    path: str,
) -> None:
    """Prohíbe el método HTTP DELETE en todos los endpoints de respaldo (INV-07)."""
    client, _deps = backup_client
    response = client.delete(path)
    assert response.status_code == 405
