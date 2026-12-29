"""Motor SQLite con PRAGMAs ACID/WAL para Camera Studio.

See: NFR-002, NFR-005, NFR-006
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.pool import StaticPool


def _is_in_memory_sqlite(url: URL) -> bool:
    """Determina si la URL SQLite corresponde a una base de datos en memoria.

    See: NFR-002, NFR-005, NFR-006
    """
    if url.database in (None, "", ":memory:"):
        return True
    mode = url.query.get("mode")
    if isinstance(mode, str):
        return mode.lower() == "memory"
    if isinstance(mode, tuple):
        return any(item.lower() == "memory" for item in mode)
    return False


def _validate_sqlite_url(database_url: str) -> URL:
    """Valida que la cadena recibida sea una URL SQLite válida para SQLAlchemy.

    See: NFR-002, NFR-005, NFR-006
    """
    if not database_url or not database_url.strip():
        raise ValueError("La URL de base de datos SQLite no puede estar vacía.")
    try:
        url = make_url(database_url)
    except ArgumentError as exc:
        raise ValueError(
            f"La URL de base de datos no es válida: '{database_url}'."
        ) from exc
    if url.get_backend_name() != "sqlite":
        raise ValueError(
            "Solo se admite el motor SQLite; se recibió una URL con backend "
            f"'{url.get_backend_name()}'."
        )
    return url


def create_sqlite_engine(database_url: str) -> Engine:
    """Crea un motor SQLAlchemy para SQLite con PRAGMAs ACID y WAL configurados.

    En cada conexión DBAPI aplica:
    - ``PRAGMA foreign_keys = ON``
    - ``PRAGMA busy_timeout = 5000``
    - Solo en bases de archivo: ``PRAGMA journal_mode = WAL`` y ``PRAGMA synchronous = NORMAL``

    Para bases de datos en archivo crea automáticamente el directorio padre si no existe.
    Para bases en memoria utiliza ``StaticPool`` para compartir el esquema entre conexiones.

    See: NFR-002, NFR-005, NFR-006
    """
    url = _validate_sqlite_url(database_url)
    is_memory = _is_in_memory_sqlite(url)

    if not is_memory and url.database is not None:
        Path(url.database).parent.mkdir(parents=True, exist_ok=True)

    connect_args = {"check_same_thread": False}
    if is_memory:
        engine = create_engine(
            url,
            connect_args=connect_args,
            poolclass=StaticPool,
        )
    else:
        engine = create_engine(
            url,
            connect_args=connect_args,
        )

    @event.listens_for(engine, "connect")
    def _configure_sqlite_connection(
        dbapi_connection: sqlite3.Connection,
        _connection_record: object,
    ) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys = ON")
            cursor.execute("PRAGMA busy_timeout = 5000")
            if not is_memory:
                cursor.execute("PRAGMA journal_mode = WAL")
                cursor.execute("PRAGMA synchronous = NORMAL")
        finally:
            cursor.close()

    return engine
