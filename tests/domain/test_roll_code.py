"""Pruebas unitarias para el generador determinista de códigos de rollo/placa (INV-01).

See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
"""

from __future__ import annotations

import pytest

from camera_studio.domain.errors import DomainErrorCode, ValidationError
from camera_studio.domain.roll_code import (
    allocate_next_roll_code,
    build_sequence_key,
    format_roll_code,
    normalize_code_prefix,
)
from camera_studio.domain.types import CodeSequence


class TestNormalizeCodePrefix:
    """Pruebas de normalización y validación de prefijos."""

    @pytest.mark.parametrize(
        ("raw_prefix", "expected"),
        [
            ("35", "35"),
            ("120", "120"),
            (" 4x5 ", "4X5"),
            ("  5x7\t", "5X7"),
            ("8x10", "8X10"),
            ("pan6x17", "PAN6X17"),
        ],
    )
    def test_normalizes_valid_prefixes(self, raw_prefix: str, expected: str) -> None:
        assert normalize_code_prefix(raw_prefix) == expected

    @pytest.mark.parametrize(
        "invalid_prefix",
        [
            "",
            "   ",
            "4-5",
            "4_5",
            "4/5",
            "4×5",
            "35mm!",
            "4X5\n120",
            "ÑOÑO",
            "35 MM",
        ],
    )
    def test_rejects_empty_or_non_ascii_alphanumeric_prefixes(
        self, invalid_prefix: str
    ) -> None:
        with pytest.raises(ValidationError) as exc_info:
            normalize_code_prefix(invalid_prefix)
        assert exc_info.value.code is DomainErrorCode.VALIDATION_ERROR


class TestBuildSequenceKey:
    """Pruebas de construcción de clave de secuencia."""

    def test_builds_normalized_key(self) -> None:
        assert build_sequence_key(" 4x5 ", 2026) == "4X5:2026"
        assert build_sequence_key("35", 2026) == "35:2026"

    @pytest.mark.parametrize("invalid_year", [0, -2026, 99, 999, 10000, 99999])
    def test_rejects_non_four_digit_years(self, invalid_year: int) -> None:
        with pytest.raises(ValidationError) as exc_info:
            build_sequence_key("35", invalid_year)
        assert exc_info.value.code is DomainErrorCode.VALIDATION_ERROR

    def test_rejects_boolean_year(self) -> None:
        with pytest.raises(ValidationError):
            build_sequence_key("35", True)

    def test_rejects_invalid_prefix(self) -> None:
        with pytest.raises(ValidationError):
            build_sequence_key("4-5", 2026)


class TestFormatRollCode:
    """Pruebas de formateo de códigos de rollo/placa."""

    def test_formats_first_35mm_and_4x5_codes(self) -> None:
        # AC-019.1, AC-019.2
        assert format_roll_code("35", 2026, 1) == "35-2026-001"
        assert format_roll_code(" 4x5 ", 2026, 1) == "4X5-2026-001"

    def test_pads_numbers_under_1000_and_does_not_truncate_at_1000_plus(self) -> None:
        # AC-020.2
        assert format_roll_code("35", 2026, 9) == "35-2026-009"
        assert format_roll_code("35", 2026, 42) == "35-2026-042"
        assert format_roll_code("35", 2026, 999) == "35-2026-999"
        assert format_roll_code("35", 2026, 1000) == "35-2026-1000"
        assert format_roll_code("35", 2026, 12345) == "35-2026-12345"

    @pytest.mark.parametrize("invalid_seq", [0, -1, -999])
    def test_rejects_non_positive_sequence_number(self, invalid_seq: int) -> None:
        with pytest.raises(ValidationError) as exc_info:
            format_roll_code("35", 2026, invalid_seq)
        assert exc_info.value.code is DomainErrorCode.VALIDATION_ERROR

    def test_rejects_boolean_sequence_number(self) -> None:
        with pytest.raises(ValidationError):
            format_roll_code("35", 2026, False)

    @pytest.mark.parametrize("invalid_year", [999, 10000])
    def test_rejects_invalid_year(self, invalid_year: int) -> None:
        with pytest.raises(ValidationError):
            format_roll_code("35", invalid_year, 1)


class TestAllocateNextRollCode:
    """Pruebas de asignación secuencial por par (PREFIJO, AÑO)."""

    def test_initial_allocation_for_35mm_and_4x5(self) -> None:
        # AC-019.1, AC-019.2
        code_35, seq_35 = allocate_next_roll_code("35", 2026, ())
        assert code_35 == "35-2026-001"
        assert seq_35 == CodeSequence(key="35:2026", prefix="35", year=2026, last_number=1)

        code_4x5, seq_4x5 = allocate_next_roll_code(" 4x5 ", 2026, (seq_35,))
        assert code_4x5 == "4X5-2026-001"
        assert seq_4x5 == CodeSequence(key="4X5:2026", prefix="4X5", year=2026, last_number=1)

    def test_sequences_are_independent_per_prefix_and_year(self) -> None:
        # AC-020.1
        existing = (
            CodeSequence(key="35:2025", prefix="35", year=2025, last_number=14),
            CodeSequence(key="35:2026", prefix="35", year=2026, last_number=3),
            CodeSequence(key="120:2026", prefix="120", year=2026, last_number=7),
        )

        code_35_2026, seq_35_2026 = allocate_next_roll_code("35", 2026, existing)
        assert code_35_2026 == "35-2026-004"
        assert seq_35_2026.last_number == 4

        code_35_2027, seq_35_2027 = allocate_next_roll_code("35", 2027, existing)
        assert code_35_2027 == "35-2027-001"
        assert seq_35_2027 == CodeSequence(key="35:2027", prefix="35", year=2027, last_number=1)

        code_120_2026, seq_120_2026 = allocate_next_roll_code("120", 2026, existing)
        assert code_120_2026 == "120-2026-008"
        assert seq_120_2026.last_number == 8

        # No muta la secuencia de entrada
        assert existing[1].last_number == 3

    def test_transition_from_999_to_1000_without_truncation(self) -> None:
        # AC-020.2
        seq_999 = CodeSequence(key="35:2026", prefix="35", year=2026, last_number=999)
        code_1000, seq_1000 = allocate_next_roll_code("35", 2026, (seq_999,))
        assert code_1000 == "35-2026-1000"
        assert seq_1000 == CodeSequence(key="35:2026", prefix="35", year=2026, last_number=1000)

    def test_changing_prefix_starts_new_sequence_without_affecting_emitted_codes(self) -> None:
        # AC-002.2
        emitted_code, old_seq = allocate_next_roll_code("35", 2026, ())
        assert emitted_code == "35-2026-001"

        new_code, new_seq = allocate_next_roll_code("35FF", 2026, (old_seq,))
        assert emitted_code == "35-2026-001"
        assert old_seq == CodeSequence(key="35:2026", prefix="35", year=2026, last_number=1)
        assert new_code == "35FF-2026-001"
        assert new_seq == CodeSequence(key="35FF:2026", prefix="35FF", year=2026, last_number=1)

    def test_matches_existing_sequence_by_prefix_and_year_tuple(self) -> None:
        legacy_key_seq = CodeSequence(key="legacy-key", prefix="4X5", year=2026, last_number=5)
        code, updated = allocate_next_roll_code(" 4x5 ", 2026, (legacy_key_seq,))
        assert code == "4X5-2026-006"
        assert updated == CodeSequence(key="4X5:2026", prefix="4X5", year=2026, last_number=6)

    def test_zero_last_number_allocates_one(self) -> None:
        empty_seq = CodeSequence(key="35:2026", prefix="35", year=2026, last_number=0)
        code, updated = allocate_next_roll_code("35", 2026, (empty_seq,))
        assert code == "35-2026-001"
        assert updated.last_number == 1

    def test_rejects_negative_existing_last_number(self) -> None:
        corrupt_seq = CodeSequence(key="35:2026", prefix="35", year=2026, last_number=-1)
        with pytest.raises(ValidationError) as exc_info:
            allocate_next_roll_code("35", 2026, (corrupt_seq,))
        assert exc_info.value.code is DomainErrorCode.VALIDATION_ERROR
