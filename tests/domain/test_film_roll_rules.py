"""Pruebas unitarias para las reglas de ciclo de vida de rollos y placas/chasis.

See: REQ-019..REQ-024 (AC-019.1..AC-024.1), REQ-026 (AC-026.1, AC-026.2),
    INV-01, INV-02, INV-03, INV-07
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from camera_studio.domain.errors import (
    DomainErrorCode,
    EntityNotFoundError,
    InvalidStateTransitionError,
    ValidationError,
)
from camera_studio.domain.film_roll_rules import (
    FilmRollInput,
    archive_film_roll,
    assert_valid_film_roll_transition,
    create_film_roll,
    is_roll_compatible_with_frame_format,
    is_valid_film_roll_transition,
)
from camera_studio.domain.types import (
    AnalogFormatCategory,
    CodeSequence,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FormatCategory,
    NegativeFormat,
    RecordStatus,
)

NOW = "2026-12-29T12:00:00.000Z"
LATER = "2026-12-30T08:30:00.000Z"


def _make_format(
    fmt_id: str,
    name: str,
    category: FormatCategory,
    code_prefix: str | None,
    standard_capacity: int | None = None,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> NegativeFormat:
    return NegativeFormat(
        id=fmt_id,
        name=name,
        category=category,
        code_prefix=code_prefix,
        dimensions="",
        standard_capacity=standard_capacity,
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_stock(
    stock_id: str,
    name: str,
    nominal_iso: int,
    categories: tuple[AnalogFormatCategory, ...],
    status: RecordStatus = RecordStatus.ACTIVE,
) -> FilmStock:
    return FilmStock(
        id=stock_id,
        name=name,
        manufacturer_id="mfg-1",
        nominal_iso=nominal_iso,
        recommended_process_id="proc-bn",
        available_categories=categories,
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_roll(
    roll_id: str = "roll-1",
    code: str = "35-2026-001",
    format_id: str = "fmt-35",
    category: AnalogFormatCategory = AnalogFormatCategory.MM35,
    modality: FilmModality = FilmModality.ROLL,
    status: FilmRollStatus = FilmRollStatus.IN_STOCK,
    session_id: str | None = None,
    dev_session_id: str | None = None,
) -> FilmRoll:
    return FilmRoll(
        id=roll_id,
        code=code,
        film_stock_id="stock-trix",
        format_id=format_id,
        format_category=category,
        modality=modality,
        expected_exposures=1 if modality is FilmModality.SHEET_HOLDER else 36,
        planned_effective_iso=400,
        holder_label="",
        status=status,
        session_id=session_id,
        dev_session_id=dev_session_id,
        archive_reason="",
        notes="",
        created_at=NOW,
        updated_at=NOW,
    )


ALL_STATUSES: tuple[FilmRollStatus, ...] = (
    FilmRollStatus.IN_STOCK,
    FilmRollStatus.LOADED,
    FilmRollStatus.EXPOSED,
    FilmRollStatus.DEVELOPED,
    FilmRollStatus.ARCHIVED,
)

ALLOWED_EDGES: set[tuple[FilmRollStatus, FilmRollStatus]] = {
    (FilmRollStatus.IN_STOCK, FilmRollStatus.LOADED),
    (FilmRollStatus.IN_STOCK, FilmRollStatus.ARCHIVED),
    (FilmRollStatus.LOADED, FilmRollStatus.EXPOSED),
    (FilmRollStatus.EXPOSED, FilmRollStatus.DEVELOPED),
    (FilmRollStatus.DEVELOPED, FilmRollStatus.ARCHIVED),
}


class TestFilmRollTransitions:
    """Matriz completa 5×5 de transiciones del grafo acíclico INV-02."""

    @pytest.mark.parametrize("from_status", ALL_STATUSES)
    @pytest.mark.parametrize("to_status", ALL_STATUSES)
    def test_full_5x5_transition_matrix(
        self,
        from_status: FilmRollStatus,
        to_status: FilmRollStatus,
    ) -> None:
        expected = (from_status, to_status) in ALLOWED_EDGES
        assert is_valid_film_roll_transition(from_status, to_status) is expected

        if expected:
            assert_valid_film_roll_transition(from_status, to_status)
        else:
            with pytest.raises(InvalidStateTransitionError) as exc_info:
                assert_valid_film_roll_transition(from_status, to_status)
            err = exc_info.value
            assert err.code is DomainErrorCode.INVALID_STATE_TRANSITION
            assert err.details["from_state"] == from_status.value
            assert err.details["to_state"] == to_status.value

    def test_ac_021_1_exposed_rejects_reverse_and_skip_transitions(self) -> None:
        # AC-021.1
        for forbidden in (
            FilmRollStatus.IN_STOCK,
            FilmRollStatus.LOADED,
            FilmRollStatus.ARCHIVED,
        ):
            assert is_valid_film_roll_transition(FilmRollStatus.EXPOSED, forbidden) is False
            with pytest.raises(InvalidStateTransitionError):
                assert_valid_film_roll_transition(FilmRollStatus.EXPOSED, forbidden)


class TestRollFrameFormatCompatibility:
    """Pruebas de compatibilidad rollo/placa vs. formato de cuadro."""

    def test_35mm_roll_compatible_with_35mm_and_half_frame_only(self) -> None:
        roll_35 = _make_roll(
            format_id="fmt-35",
            category=AnalogFormatCategory.MM35,
            modality=FilmModality.ROLL,
        )
        fmt_35_full = _make_format("fmt-35", "35mm Full", FormatCategory.MM35, "35", 36)
        fmt_35_half = _make_format("fmt-35hf", "35mm Half-Frame", FormatCategory.MM35, "35HF", 72)
        fmt_120_6x6 = _make_format("fmt-120-66", "120 6×6", FormatCategory.MEDIUM_120, "120", 12)
        fmt_4x5 = _make_format("fmt-4x5", '4×5"', FormatCategory.LARGE_FORMAT, "4X5", 1)
        fmt_digital = _make_format("fmt-ff", "Full Frame Digital", FormatCategory.DIGITAL, None)

        assert is_roll_compatible_with_frame_format(roll_35, fmt_35_full) is True
        assert is_roll_compatible_with_frame_format(roll_35, fmt_35_half) is True
        assert is_roll_compatible_with_frame_format(roll_35, fmt_120_6x6) is False
        assert is_roll_compatible_with_frame_format(roll_35, fmt_4x5) is False
        assert is_roll_compatible_with_frame_format(roll_35, fmt_digital) is False

    def test_120_roll_compatible_with_all_120_frame_formats(self) -> None:
        # AC-026.1, AC-026.2
        roll_120 = _make_roll(
            format_id="fmt-120",
            code="120-2026-001",
            category=AnalogFormatCategory.MEDIUM_120,
            modality=FilmModality.ROLL,
        )
        fmt_6x6 = _make_format("fmt-120-66", "120 6×6", FormatCategory.MEDIUM_120, "120", 12)
        fmt_6x7 = _make_format("fmt-120-67", "120 6×7", FormatCategory.MEDIUM_120, "120", 10)
        fmt_35 = _make_format("fmt-35", "35mm", FormatCategory.MM35, "35", 36)

        assert is_roll_compatible_with_frame_format(roll_120, fmt_6x6) is True
        assert is_roll_compatible_with_frame_format(roll_120, fmt_6x7) is True
        assert is_roll_compatible_with_frame_format(roll_120, fmt_35) is False

    def test_large_format_requires_exact_format_id_match(self) -> None:
        sheet_4x5 = _make_roll(
            format_id="fmt-4x5",
            code="4X5-2026-001",
            category=AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
        )
        fmt_4x5 = _make_format("fmt-4x5", '4×5"', FormatCategory.LARGE_FORMAT, "4X5", 1)
        fmt_8x10 = _make_format("fmt-8x10", '8×10"', FormatCategory.LARGE_FORMAT, "8X10", 1)
        fmt_digital = _make_format("fmt-dig", "Digital", FormatCategory.DIGITAL, None)

        assert is_roll_compatible_with_frame_format(sheet_4x5, fmt_4x5) is True
        assert is_roll_compatible_with_frame_format(sheet_4x5, fmt_8x10) is False
        assert is_roll_compatible_with_frame_format(sheet_4x5, fmt_digital) is False


class TestCreateFilmRoll:
    """Pruebas de alta determinista de rollos y placas/chasis."""

    def setup_method(self) -> None:
        self.fmt_35 = _make_format("fmt-35", "35mm", FormatCategory.MM35, "35", 36)
        self.fmt_120 = _make_format("fmt-120", "120", FormatCategory.MEDIUM_120, "120", 12)
        self.fmt_4x5 = _make_format("fmt-4x5", '4×5"', FormatCategory.LARGE_FORMAT, "4X5", 1)
        self.fmt_digital = _make_format("fmt-dig", "Digital FF", FormatCategory.DIGITAL, None)
        self.formats = (self.fmt_35, self.fmt_120, self.fmt_4x5, self.fmt_digital)

        self.stock_trix = _make_stock(
            "stock-trix",
            "Kodak Tri-X 400",
            400,
            (AnalogFormatCategory.MM35, AnalogFormatCategory.MEDIUM_120),
        )
        self.stock_fp4 = _make_stock(
            "stock-fp4",
            "Ilford FP4 Plus 125",
            125,
            (
                AnalogFormatCategory.MM35,
                AnalogFormatCategory.MEDIUM_120,
                AnalogFormatCategory.LARGE_FORMAT,
            ),
        )
        self.stocks = (self.stock_trix, self.stock_fp4)

    def test_ac_019_1_creates_35mm_roll_in_stock(self) -> None:
        # AC-019.1
        roll, seq = create_film_roll(
            id="roll-1",
            data=FilmRollInput(
                film_stock_id="stock-trix",
                format_id="fmt-35",
                expected_exposures=36,
                planned_effective_iso=400,
                holder_label="  ",
                notes="  Rollo de prueba  ",
            ),
            film_stocks=self.stocks,
            formats=self.formats,
            sequences=(),
            year=2026,
            now_iso=NOW,
        )

        assert roll.code == "35-2026-001"
        assert roll.modality is FilmModality.ROLL
        assert roll.format_category is AnalogFormatCategory.MM35
        assert roll.expected_exposures == 36
        assert roll.planned_effective_iso == 400
        assert roll.status is FilmRollStatus.IN_STOCK
        assert roll.session_id is None
        assert roll.dev_session_id is None
        assert roll.archive_reason == ""
        assert roll.holder_label == ""
        assert roll.notes == "Rollo de prueba"
        assert roll.created_at == NOW
        assert roll.updated_at == NOW
        assert seq == CodeSequence(key="35:2026", prefix="35", year=2026, last_number=1)

    def test_ac_019_2_creates_sheet_holder_forcing_expected_exposures_to_1(self) -> None:
        # AC-019.2
        roll, seq = create_film_roll(
            id="sheet-1",
            data=FilmRollInput(
                film_stock_id="stock-fp4",
                format_id="fmt-4x5",
                expected_exposures=10,  # Debe forzarse a 1 en Gran Formato
                planned_effective_iso=125,
                holder_label="  Chasis #3 - Lado A  ",
                notes="",
            ),
            film_stocks=self.stocks,
            formats=self.formats,
            sequences=(),
            year=2026,
            now_iso=NOW,
        )

        assert roll.code == "4X5-2026-001"
        assert roll.modality is FilmModality.SHEET_HOLDER
        assert roll.format_category is AnalogFormatCategory.LARGE_FORMAT
        assert roll.expected_exposures == 1
        assert roll.holder_label == "Chasis #3 - Lado A"
        assert roll.status is FilmRollStatus.IN_STOCK
        assert seq == CodeSequence(key="4X5:2026", prefix="4X5", year=2026, last_number=1)

    def test_ac_020_1_and_ac_020_2_sequences_independent_and_no_truncation(self) -> None:
        # AC-020.1
        existing = (
            CodeSequence(key="35:2026", prefix="35", year=2026, last_number=2),
        )
        roll_35, seq_35 = create_film_roll(
            id="roll-3",
            data=FilmRollInput("stock-trix", "fmt-35", 36, 400, "", ""),
            film_stocks=self.stocks,
            formats=self.formats,
            sequences=existing,
            year=2026,
            now_iso=NOW,
        )
        roll_120, seq_120 = create_film_roll(
            id="roll-120",
            data=FilmRollInput("stock-trix", "fmt-120", 12, 400, "", ""),
            film_stocks=self.stocks,
            formats=self.formats,
            sequences=(seq_35,),
            year=2026,
            now_iso=NOW,
        )
        assert roll_35.code == "35-2026-003"
        assert roll_120.code == "120-2026-001"
        assert seq_120 == CodeSequence(key="120:2026", prefix="120", year=2026, last_number=1)

        # AC-020.2
        seq_999 = (CodeSequence(key="35:2026", prefix="35", year=2026, last_number=999),)
        roll_1000, seq_1000 = create_film_roll(
            id="roll-1000",
            data=FilmRollInput("stock-trix", "fmt-35", 36, 400, "", ""),
            film_stocks=self.stocks,
            formats=self.formats,
            sequences=seq_999,
            year=2026,
            now_iso=NOW,
        )
        assert roll_1000.code == "35-2026-1000"
        assert seq_1000.last_number == 1000

    def test_rejects_missing_film_stock(self) -> None:
        with pytest.raises(EntityNotFoundError) as exc_info:
            create_film_roll(
                id="r",
                data=FilmRollInput("missing", "fmt-35", 36, 400, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )
        assert exc_info.value.code is DomainErrorCode.NOT_FOUND

    def test_rejects_archived_film_stock(self) -> None:
        archived_stock = replace(self.stock_trix, status=RecordStatus.ARCHIVED)
        with pytest.raises(ValidationError) as exc_info:
            create_film_roll(
                id="r",
                data=FilmRollInput(archived_stock.id, "fmt-35", 36, 400, "", ""),
                film_stocks=(archived_stock,),
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )
        assert exc_info.value.code is DomainErrorCode.VALIDATION_ERROR

    def test_rejects_missing_format(self) -> None:
        with pytest.raises(EntityNotFoundError) as exc_info:
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", "missing-fmt", 36, 400, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )
        assert exc_info.value.code is DomainErrorCode.NOT_FOUND

    def test_rejects_archived_format(self) -> None:
        archived_fmt = replace(self.fmt_35, status=RecordStatus.ARCHIVED)
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", archived_fmt.id, 36, 400, "", ""),
                film_stocks=self.stocks,
                formats=(archived_fmt,),
                sequences=(),
                year=2026,
                now_iso=NOW,
            )

    def test_rejects_digital_format(self) -> None:
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", "fmt-dig", 36, 400, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )

    def test_rejects_format_without_code_prefix(self) -> None:
        fmt_no_prefix = replace(self.fmt_35, code_prefix=None)
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", fmt_no_prefix.id, 36, 400, "", ""),
                film_stocks=self.stocks,
                formats=(fmt_no_prefix,),
                sequences=(),
                year=2026,
                now_iso=NOW,
            )

    def test_rejects_incompatible_stock_category(self) -> None:
        # Tri-X no está disponible en Gran Formato en esta configuración
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", "fmt-4x5", 1, 400, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )

    @pytest.mark.parametrize("bad_iso", [0, -100, False])
    def test_rejects_non_positive_or_boolean_iso(self, bad_iso: int) -> None:
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", "fmt-35", 36, bad_iso, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )

    @pytest.mark.parametrize("bad_exp", [0, -1, True])
    def test_rejects_non_positive_or_boolean_expected_exposures_for_roll(
        self,
        bad_exp: int,
    ) -> None:
        with pytest.raises(ValidationError):
            create_film_roll(
                id="r",
                data=FilmRollInput("stock-trix", "fmt-35", bad_exp, 400, "", ""),
                film_stocks=self.stocks,
                formats=self.formats,
                sequences=(),
                year=2026,
                now_iso=NOW,
            )


class TestArchiveFilmRoll:
    """Pruebas de archivo manual irreversible (INV-07, REQ-023)."""

    def test_ac_023_1_archives_in_stock_roll_with_reason_preserving_code(self) -> None:
        # AC-023.1
        roll = _make_roll(code="35-2026-004", status=FilmRollStatus.IN_STOCK)
        archived = archive_film_roll(roll, "  Velado al abrir empaque  ", LATER)

        assert archived.status is FilmRollStatus.ARCHIVED
        assert archived.code == "35-2026-004"
        assert archived.archive_reason == "Velado al abrir empaque"
        assert archived.updated_at == LATER
        assert roll.status is FilmRollStatus.IN_STOCK  # Inmutabilidad

    def test_ac_023_2_archives_developed_roll_preserving_history_links(self) -> None:
        # AC-023.2
        roll = _make_roll(
            code="35-2026-001",
            status=FilmRollStatus.DEVELOPED,
            session_id="sess-1",
            dev_session_id="dev-1",
        )
        archived = archive_film_roll(roll, "", LATER)

        assert archived.status is FilmRollStatus.ARCHIVED
        assert archived.code == "35-2026-001"
        assert archived.session_id == "sess-1"
        assert archived.dev_session_id == "dev-1"
        assert archived.archive_reason == ""
        assert archived.updated_at == LATER

    @pytest.mark.parametrize(
        "forbidden_status",
        [
            FilmRollStatus.LOADED,
            FilmRollStatus.EXPOSED,
            FilmRollStatus.ARCHIVED,
        ],
    )
    def test_rejects_archiving_from_invalid_states(
        self,
        forbidden_status: FilmRollStatus,
    ) -> None:
        roll = _make_roll(status=forbidden_status)
        with pytest.raises(InvalidStateTransitionError) as exc_info:
            archive_film_roll(roll, "Motivo", LATER)
        assert exc_info.value.code is DomainErrorCode.INVALID_STATE_TRANSITION
