"""Dependencias HTTP, manejo unificado de errores y almacén de restauración.

Centraliza la resolución de ``AppDependencies`` desde ``app.state``, el mapeo
determinista de ``DomainErrorCode`` a códigos de estado HTTP según
``specs/03-design.md §8.1`` y el almacén en memoria protegido por hilo para
respaldos JSON pendientes de confirmación explícita en vistas SSR.

See: REQ-007, REQ-036, REQ-043, REQ-044, NFR-008
"""

from __future__ import annotations

import secrets
import threading
from dataclasses import dataclass
from typing import Final

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import DomainError, DomainErrorCode
from camera_studio.domain.types import BackupValidationSummary

_DOMAIN_ERROR_HTTP_STATUS: Final[dict[DomainErrorCode, int]] = {
    DomainErrorCode.NOT_FOUND: 404,
    DomainErrorCode.PHYSICAL_DELETE_FORBIDDEN: 405,
    DomainErrorCode.DUPLICATE_NAME: 409,
    DomainErrorCode.STRUCTURAL_EDIT_LOCKED: 409,
    DomainErrorCode.INVALID_STATE_TRANSITION: 409,
    DomainErrorCode.ROLL_ALREADY_ASSIGNED: 409,
    DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION: 409,
    DomainErrorCode.DIGITAL_FILM_FORBIDDEN: 409,
    DomainErrorCode.CROSS_PROCESS_CONFIRMATION_REQUIRED: 409,
    DomainErrorCode.VALIDATION_ERROR: 422,
    DomainErrorCode.KIT_COMPATIBILITY_ERROR: 422,
    DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED: 422,
    DomainErrorCode.LENS_NOT_IN_KIT: 422,
    DomainErrorCode.INVALID_BACKUP_FILE: 422,
    DomainErrorCode.STORAGE_TRANSACTION_ERROR: 500,
}

_PENDING_STORE_INIT_LOCK: Final[threading.Lock] = threading.Lock()


def get_app_dependencies(request: Request) -> AppDependencies:
    """Obtiene el contenedor ``AppDependencies`` desde ``request.app.state``.

    Lanza ``RuntimeError`` si el estado de la aplicación no fue inicializado
    previamente con una instancia válida de ``AppDependencies``.

    See: REQ-007, REQ-036, REQ-043, REQ-044, NFR-008
    """
    deps: object = getattr(request.app.state, "deps", None)
    if not isinstance(deps, AppDependencies):
        raise RuntimeError(
            "Las dependencias de la aplicación no están inicializadas en 'app.state.deps'."
        )
    return deps


def map_domain_error_to_http_status(error: DomainError) -> int:
    """Mapea un ``DomainError`` al código de estado HTTP oficial de la API.

    See: REQ-007, REQ-036, REQ-043, REQ-044, NFR-008
    """
    return _DOMAIN_ERROR_HTTP_STATUS[error.code]


def register_domain_exception_handlers(app: FastAPI) -> None:
    """Registra el manejador unificado de ``DomainError`` en la app FastAPI.

    Devuelve siempre una respuesta JSON con estructura uniforme
    ``{"code": str, "message": str, "details": dict}``.

    See: REQ-007, REQ-036, REQ-043, REQ-044, NFR-008
    """

    @app.exception_handler(DomainError)
    async def handle_domain_error(request: Request, exc: DomainError) -> JSONResponse:
        del request
        return JSONResponse(
            status_code=map_domain_error_to_http_status(exc),
            content={
                "code": exc.code.value,
                "message": exc.message,
                "details": exc.details,
            },
        )


@dataclass(frozen=True, slots=True)
class PendingRestoreEntry:
    """Entrada inmutable de un respaldo JSON validado pendiente de confirmación.

    See: REQ-043, REQ-044
    """

    raw_json: str
    summary: BackupValidationSummary


class PendingRestoreStore:
    """Almacén en memoria seguro por hilo para respaldos pendientes de confirmar.

    Evita persistir datos no confirmados en SQLite hasta que el usuario confirme
    explícitamente la restauración en la vista ``/respaldo``.

    See: REQ-043, REQ-044
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._entries: dict[str, PendingRestoreEntry] = {}

    def put(self, raw_json: str, summary: BackupValidationSummary) -> str:
        """Almacena un respaldo validado y devuelve un token opaco único.

        See: REQ-043, REQ-044
        """
        token = secrets.token_urlsafe(24)
        entry = PendingRestoreEntry(raw_json=raw_json, summary=summary)
        with self._lock:
            self._entries[token] = entry
        return token

    def get(self, token: str) -> PendingRestoreEntry | None:
        """Recupera sin eliminar la entrada asociada al ``token`` si existe.

        See: REQ-043, REQ-044
        """
        with self._lock:
            return self._entries.get(token)

    def pop(self, token: str) -> PendingRestoreEntry | None:
        """Recupera y elimina atómicamente la entrada asociada al ``token``.

        See: REQ-043, REQ-044
        """
        with self._lock:
            return self._entries.pop(token, None)

    def discard(self, token: str) -> None:
        """Elimina la entrada asociada al ``token`` si existe.

        See: REQ-043, REQ-044
        """
        with self._lock:
            self._entries.pop(token, None)

    def clear(self) -> None:
        """Vacía por completo todas las entradas pendientes en memoria.

        See: REQ-043, REQ-044
        """
        with self._lock:
            self._entries.clear()


def get_pending_restore_store(request: Request) -> PendingRestoreStore:
    """Obtiene o inicializa de forma segura ``app.state.pending_restores``.

    See: REQ-043, REQ-044
    """
    store: object = getattr(request.app.state, "pending_restores", None)
    if isinstance(store, PendingRestoreStore):
        return store
    with _PENDING_STORE_INIT_LOCK:
        store = getattr(request.app.state, "pending_restores", None)
        if not isinstance(store, PendingRestoreStore):
            store = PendingRestoreStore()
            request.app.state.pending_restores = store
        return store
