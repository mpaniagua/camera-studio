"""Pruebas unitarias para el motor SQLite con PRAGMAs ACID/WAL.

See: NFR-002, NFR-005, NFR-006
"""

from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.pool import StaticPool

from camera_studio.infrastructure.db.engine import create_sqlite_engine


def test_in_memory_engine_pragmas_and_static_pool() -> None:
    """Verifica PRAGMAs, uso de StaticPool y cierre limpio en base en memoria.

    See: NFR-002, NFR-005, NFR-006
    """
    engine = create_sqlite_engine("sqlite:///:memory:")
    try:
        assert isinstance(engine.pool, StaticPool)
        with engine.connect() as conn:
            foreign_keys = conn.execute(text("PRAGMA foreign_keys")).scalar_one()
            busy_timeout = conn.execute(text("PRAGMA busy_timeout")).scalar_one()
            assert foreign_keys == 1
            assert busy_timeout == 5000
            conn.execute(text("CREATE TABLE probe (id INTEGER PRIMARY KEY, label TEXT)"))
            conn.execute(text("INSERT INTO probe (id, label) VALUES (1, 'ok')"))
            conn.commit()

        # Con StaticPool, otra conexión debe ver la tabla y datos creados previamente.
        with engine.connect() as second_conn:
            value = second_conn.execute(text("SELECT label FROM probe WHERE id = 1")).scalar_one()
            assert value == "ok"
    finally:
        engine.dispose()


def test_file_engine_pragmas_wal_and_synchronous(tmp_sqlite_url: str) -> None:
    """Verifica PRAGMAs ACID/WAL y synchronous=NORMAL en base de archivo.

    See: NFR-002, NFR-005, NFR-006
    """
    engine = create_sqlite_engine(tmp_sqlite_url)
    try:
        with engine.connect() as conn:
            foreign_keys = conn.execute(text("PRAGMA foreign_keys")).scalar_one()
            busy_timeout = conn.execute(text("PRAGMA busy_timeout")).scalar_one()
            journal_mode = conn.execute(text("PRAGMA journal_mode")).scalar_one()
            synchronous = conn.execute(text("PRAGMA synchronous")).scalar_one()

            assert foreign_keys == 1
            assert busy_timeout == 5000
            assert str(journal_mode).lower() == "wal"
            assert synchronous == 1
    finally:
        engine.dispose()


def test_file_engine_creates_missing_parent_directory(tmp_path: Path) -> None:
    """Verifica que el motor cree automáticamente el directorio padre faltante.

    See: NFR-002, NFR-005, NFR-006
    """
    nested_db = tmp_path / "nested" / "subdir" / "camera_studio.db"
    assert not nested_db.parent.exists()

    engine = create_sqlite_engine(f"sqlite:///{nested_db}")
    try:
        assert nested_db.parent.exists()
        with engine.connect() as conn:
            journal_mode = conn.execute(text("PRAGMA journal_mode")).scalar_one()
            assert str(journal_mode).lower() == "wal"
        assert nested_db.exists()
    finally:
        engine.dispose()


@pytest.mark.parametrize(
    "invalid_url",
    [
        "",
        "   ",
        "not-a-valid-url",
        "postgresql://user:pass@localhost:5432/camera_studio",
        "mysql+pymysql://user:pass@localhost/camera_studio",
    ],
)
def test_create_sqlite_engine_rejects_invalid_or_non_sqlite_url(invalid_url: str) -> None:
    """Verifica que URLs vacías, inválidas o no SQLite lancen ValueError.

    See: NFR-002, NFR-005, NFR-006
    """
    with pytest.raises(ValueError):
        create_sqlite_engine(invalid_url)


def test_in_memory_mode_query_uses_static_pool() -> None:
    """Verifica que URLs SQLite con ``mode=memory`` usen StaticPool.

    See: NFR-002, NFR-005, NFR-006
    """
    engine = create_sqlite_engine("sqlite:///file:camera_studio_mem?mode=memory&cache=shared&uri=true")
    try:
        assert isinstance(engine.pool, StaticPool)
        with engine.connect() as conn:
            assert conn.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
            assert conn.execute(text("PRAGMA busy_timeout")).scalar_one() == 5000
    finally:
        engine.dispose()
