"""Configuración de entorno local para Camera Studio.

See: NFR-001, NFR-006
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Final

DEFAULT_DB_PATH: Final[str] = "data/camera_studio.db"
DEFAULT_HOST: Final[str] = "127.0.0.1"
DEFAULT_PORT: Final[int] = 8000
DEFAULT_ENABLE_CACHE: Final[bool] = True

ENV_DB_PATH: Final[str] = "CAMERA_STUDIO_DB_PATH"
ENV_HOST: Final[str] = "CAMERA_STUDIO_HOST"
ENV_PORT: Final[str] = "CAMERA_STUDIO_PORT"
ENV_ENABLE_CACHE: Final[str] = "CAMERA_STUDIO_ENABLE_CACHE"

_TRUTHY_VALUES: Final[frozenset[str]] = frozenset({"true", "1", "yes"})
_FALSY_VALUES: Final[frozenset[str]] = frozenset({"false", "0", "no"})


def _normalize_database_url(raw_path: str) -> str:
    """Convierte una ruta de archivo SQLite o ``:memory:`` en una URL SQLAlchemy.

    See: NFR-001, NFR-006
    """
    cleaned = raw_path.strip()
    if not cleaned:
        raise ValueError(
            f"La variable {ENV_DB_PATH} no puede estar vacía."
        )
    if cleaned.startswith("sqlite://"):
        return cleaned
    if cleaned == ":memory:":
        return "sqlite:///:memory:"
    return f"sqlite:///{cleaned}"


def _parse_port(raw_port: str) -> int:
    """Parsea y valida el puerto TCP en el rango ``1..65535``.

    See: NFR-001, NFR-006
    """
    cleaned = raw_port.strip()
    try:
        port = int(cleaned)
    except ValueError as exc:
        raise ValueError(
            f"La variable {ENV_PORT} debe ser un número entero válido; se recibió '{raw_port}'."
        ) from exc
    if not 1 <= port <= 65535:
        raise ValueError(
            f"La variable {ENV_PORT} debe estar entre 1 y 65535; se recibió {port}."
        )
    return port


def _parse_bool(raw_value: str, env_name: str) -> bool:
    """Parsea una bandera booleana desde una variable de entorno.

    See: NFR-001, NFR-006
    """
    normalized = raw_value.strip().lower()
    if normalized in _TRUTHY_VALUES:
        return True
    if normalized in _FALSY_VALUES:
        return False
    raise ValueError(
        f"La variable {env_name} debe ser true/1/yes o false/0/no; se recibió '{raw_value}'."
    )


@dataclass(frozen=True, slots=True)
class AppSettings:
    """Configuración inmutable del servidor local-first de Camera Studio.

    See: NFR-001, NFR-006
    """

    database_url: str = f"sqlite:///{DEFAULT_DB_PATH}"
    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    enable_cache: bool = DEFAULT_ENABLE_CACHE

    @classmethod
    def from_env(cls) -> AppSettings:
        """Construye ``AppSettings`` leyendo las variables de entorno del proceso.

        See: NFR-001, NFR-006
        """
        raw_db_path = os.environ.get(ENV_DB_PATH, DEFAULT_DB_PATH)
        raw_host = os.environ.get(ENV_HOST, DEFAULT_HOST).strip()
        if not raw_host:
            raise ValueError(f"La variable {ENV_HOST} no puede estar vacía.")
        raw_port = os.environ.get(ENV_PORT)
        port = DEFAULT_PORT if raw_port is None else _parse_port(raw_port)
        raw_enable_cache = os.environ.get(ENV_ENABLE_CACHE)
        enable_cache = (
            DEFAULT_ENABLE_CACHE
            if raw_enable_cache is None
            else _parse_bool(raw_enable_cache, ENV_ENABLE_CACHE)
        )
        return cls(
            database_url=_normalize_database_url(raw_db_path),
            host=raw_host,
            port=port,
            enable_cache=enable_cache,
        )


def load_settings() -> AppSettings:
    """Carga la configuración de entorno local de Camera Studio.

    See: NFR-001, NFR-006
    """
    return AppSettings.from_env()
