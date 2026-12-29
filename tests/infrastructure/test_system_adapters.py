"""Pruebas unitarias para los adaptadores ``SystemClock`` y ``UuidGenerator``.

See: REQ-020, NFR-003, NFR-009
"""

from __future__ import annotations

import re
import time
import uuid
from datetime import UTC, datetime

from camera_studio.infrastructure.ports import ClockPort, IdGeneratorPort
from camera_studio.infrastructure.system_adapters import SystemClock, UuidGenerator

ISO_UTC_MS_REGEX = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")


def _use_clock(clock: ClockPort) -> tuple[int, str, int]:
    return (clock.now_ms(), clock.now_iso(), clock.current_local_year())


def _use_id_generator(generator: IdGeneratorPort) -> str:
    return generator.generate_id()


def test_adapters_conform_to_ports() -> None:
    """Verifica conformidad estructural tipada con ClockPort e IdGeneratorPort."""
    clock: ClockPort = SystemClock()
    generator: IdGeneratorPort = UuidGenerator()

    now_ms, now_iso, year = _use_clock(clock)
    generated_id = _use_id_generator(generator)

    assert isinstance(now_ms, int)
    assert isinstance(now_iso, str)
    assert isinstance(year, int)
    assert isinstance(generated_id, str)


def test_system_clock_now_iso_is_valid_utc_with_milliseconds() -> None:
    """Verifica formato ISO 8601 UTC con milisegundos y sufijo Z (NFR-009)."""
    clock = SystemClock()

    iso_value = clock.now_iso()

    assert ISO_UTC_MS_REGEX.match(iso_value) is not None
    parsed = datetime.fromisoformat(iso_value)
    assert parsed.tzinfo == UTC


def test_system_clock_now_ms_is_positive_and_consistent() -> None:
    """Verifica que now_ms sea positivo y consistente con time.time() y now_iso()."""
    clock = SystemClock()

    before_ms = int(time.time() * 1000)
    now_ms = clock.now_ms()
    iso_value = clock.now_iso()
    after_ms = int(time.time() * 1000)

    assert now_ms > 0
    assert before_ms <= now_ms <= after_ms

    iso_ms = int(datetime.fromisoformat(iso_value).timestamp() * 1000)
    assert abs(iso_ms - now_ms) <= 1000


def test_system_clock_current_local_year_is_four_digits() -> None:
    """Verifica que current_local_year devuelva un entero de 4 dígitos (REQ-020)."""
    clock = SystemClock()

    year = clock.current_local_year()

    assert isinstance(year, int)
    assert 1000 <= year <= 9999
    assert year == datetime.now().year


def test_uuid_generator_produces_distinct_valid_uuid4() -> None:
    """Verifica que UuidGenerator genere UUID v4 válidos y distintos entre llamadas."""
    generator = UuidGenerator()

    ids = [generator.generate_id() for _ in range(25)]

    assert len(set(ids)) == len(ids)
    for raw_id in ids:
        parsed = uuid.UUID(raw_id)
        assert parsed.version == 4
        assert str(parsed) == raw_id
