"""Pruebas unitarias y HTTP para dependencias y manejo de errores FastAPI.

Verifica el mapeo completo de los 15 códigos de ``DomainErrorCode`` a códigos
de estado HTTP, la estructura uniforme de las respuestas JSON de error, la
resolución segura de ``AppDependencies`` y el ciclo completo de
``PendingRestoreStore``.

See: REQ-007, REQ-036, REQ-043, REQ-044, NFR-008
"""

from __future__ import annotations

import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient

from camera_studio.api.dependencies import (
    PendingRestoreStore,
    get_app_dependencies,
    get_pending_restore_store,
    map_domain_error_to_http_status,
    register_domain_exception_handlers,
)
from camera_studio.application.services import AppDependencies, create_runtime_dependencies
from camera_studio.domain.errors import DomainError, DomainErrorCode
from camera_studio.domain.types import BackupValidationSummary

EXPECTED_STATUS_BY_CODE: list[tuple[DomainErrorCode, int]] = [
    (DomainErrorCode.NOT_FOUND, 404),
    (DomainErrorCode.PHYSICAL_DELETE_FORBIDDEN, 405),
    (DomainErrorCode.DUPLICATE_NAME, 409),
    (DomainErrorCode.STRUCTURAL_EDIT_LOCKED, 409),
    (DomainErrorCode.INVALID_STATE_TRANSITION, 409),
    (DomainErrorCode.ROLL_ALREADY_ASSIGNED, 409),
    (DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION, 409),
    (DomainErrorCode.DIGITAL_FILM_FORBIDDEN, 409),
    (DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED, 409),
    (DomainErrorCode.VALIDATION_ERROR, 422),
    (DomainErrorCode.KIT_COMPATIBILITY_ERROR, 422),
    (DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED, 422),
    (DomainErrorCode.LENS_NOT_IN_KIT, 422),
    (DomainErrorCode.INVALID_BACKUP_FILE, 422),
    (DomainErrorCode.STORAGE_TRANSACTION_ERROR, 500),
]


def _make_summary() -> BackupValidationSummary:
    return BackupValidationSummary(
        schema_version=1,
        exported_at="2026-12-29T12:00:00.000Z",
        counts={
            "negative_formats": 16,
            "lens_mounts": 12,
            "accessory_types": 8,
            "film_manufacturers": 10,
            "film_stocks": 13,
            "dev_processes": 4,
            "dev_formulas": 5,
            "camera_bodies": 1,
            "lenses": 1,
            "accessories": 0,
            "kits": 1,
            "code_sequences": 1,
            "film_rolls": 1,
            "photo_sessions": 1,
            "exposures": 2,
            "dev_sessions": 0,
        },
        total_records=76,
    )


def test_all_domain_error_codes_are_covered() -> None:
    """Asegura que la tabla de pruebas cubre exactamente todos los códigos."""
    covered = {code for code, _ in EXPECTED_STATUS_BY_CODE}
    assert covered == set(DomainErrorCode)
    assert len(EXPECTED_STATUS_BY_CODE) == 15


@pytest.mark.parametrize(("code", "expected_status"), EXPECTED_STATUS_BY_CODE)
def test_domain_error_handler_returns_uniform_json_and_status(
    code: DomainErrorCode,
    expected_status: int,
) -> None:
    """Verifica el código HTTP y payload JSON uniforme para cada DomainErrorCode."""
    app = FastAPI()
    register_domain_exception_handlers(app)

    error = DomainError(
        code=code,
        message=f"Error de prueba para {code.value}",
        details={"source": "unit-test", "error_code": code.value},
    )

    assert map_domain_error_to_http_status(error) == expected_status

    @app.get("/boom")
    def boom() -> dict[str, str]:
        raise error

    client = TestClient(app)
    response = client.get("/boom")

    assert response.status_code == expected_status
    assert response.json() == {
        "code": code.value,
        "message": f"Error de prueba para {code.value}",
        "details": {"source": "unit-test", "error_code": code.value},
    }


def test_get_app_dependencies_returns_initialized_deps() -> None:
    """Devuelve AppDependencies cuando app.state.deps está correctamente configurado."""
    deps = create_runtime_dependencies("sqlite:///:memory:", enable_cache=False)
    app = FastAPI()
    app.state.deps = deps

    @app.get("/deps")
    def read_deps(resolved: AppDependencies = Depends(get_app_dependencies)) -> dict[str, bool]:  # noqa: B008
        return {"same_instance": resolved is deps}

    try:
        client = TestClient(app)
        response = client.get("/deps")
        assert response.status_code == 200
        assert response.json() == {"same_instance": True}
    finally:
        deps.repository.close()


def test_get_app_dependencies_raises_when_missing_or_invalid() -> None:
    """Lanza RuntimeError en español si app.state.deps falta o tiene tipo inválido."""
    app = FastAPI()

    @app.get("/deps")
    def read_deps(resolved: AppDependencies = Depends(get_app_dependencies)) -> dict[str, str]:  # noqa: B008
        return {"deps": type(resolved).__name__}

    client = TestClient(app, raise_server_exceptions=True)

    with pytest.raises(RuntimeError, match="app.state.deps"):
        client.get("/deps")

    app.state.deps = "invalid"
    with pytest.raises(RuntimeError, match="app.state.deps"):
        client.get("/deps")


def test_pending_restore_store_lifecycle() -> None:
    """Valida put, get, pop, discard y clear en PendingRestoreStore."""
    store = PendingRestoreStore()
    summary = _make_summary()

    token_a = store.put('{"schemaVersion": 1, "id": "a"}', summary)
    token_b = store.put('{"schemaVersion": 1, "id": "b"}', summary)

    assert token_a != token_b
    assert store.get("missing-token") is None
    assert store.pop("missing-token") is None

    entry_a = store.get(token_a)
    assert entry_a is not None
    assert entry_a.raw_json == '{"schemaVersion": 1, "id": "a"}'
    assert entry_a.summary == summary

    popped_a = store.pop(token_a)
    assert popped_a == entry_a
    assert store.get(token_a) is None

    store.discard(token_b)
    assert store.get(token_b) is None
    store.discard("missing-token")

    token_c = store.put('{"schemaVersion": 1, "id": "c"}', summary)
    token_d = store.put('{"schemaVersion": 1, "id": "d"}', summary)
    store.clear()
    assert store.get(token_c) is None
    assert store.get(token_d) is None


def test_get_pending_restore_store_initializes_and_reuses_instance() -> None:
    """Inicializa perezosamente app.state.pending_restores y reutiliza la instancia."""
    app = FastAPI()

    @app.get("/store")
    def read_store(request: Request) -> dict[str, int]:
        store = get_pending_restore_store(request)
        return {"store_id": id(store)}

    client = TestClient(app)
    first = client.get("/store")
    second = client.get("/store")

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["store_id"] == second.json()["store_id"]
    assert isinstance(app.state.pending_restores, PendingRestoreStore)

    custom_store = PendingRestoreStore()
    app.state.pending_restores = custom_store
    third = client.get("/store")
    assert third.status_code == 200
    assert third.json()["store_id"] == id(custom_store)
