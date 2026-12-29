"""Fixtures base puros de pytest para pruebas de Camera Studio.

See: NFR-001, NFR-006
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest


@pytest.fixture
def fixed_now_iso() -> str:
    """Retorna una marca temporal ISO 8601 UTC fija para pruebas deterministas.

    See: NFR-001, NFR-006
    """
    return "2026-12-28T20:10:22.000Z"


@pytest.fixture
def fixed_now_ms() -> int:
    """Retorna el epoch en milisegundos correspondiente a ``fixed_now_iso``.

    See: NFR-001, NFR-006
    """
    return int(datetime(2026, 12, 28, 20, 10, 22, tzinfo=UTC).timestamp() * 1000)


@pytest.fixture
def tmp_sqlite_url(tmp_path: Path) -> str:
    """Retorna una URL SQLite aislada en un directorio temporal para cada prueba.

    See: NFR-001, NFR-006
    """
    return f"sqlite:///{tmp_path / 'camera_studio_test.db'}"
