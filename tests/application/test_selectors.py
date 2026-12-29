"""Pruebas unitarias y benchmark NFR-002 para selectores derivados.

See: REQ-013, REQ-015, REQ-016, REQ-022, REQ-024, REQ-025 (AC-025.1),
    REQ-031, REQ-034 (AC-034.1), REQ-036 (AC-036.2), REQ-039, NFR-002
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from dataclasses import replace

from camera_studio.application.selectors import (
    select_active_dev_session,
    select_compatible_accessories_for_body,
    select_compatible_lenses_for_body,
    select_eligible_rolls_for_body,
    select_filtered_gear,
    select_filtered_rolls,
    select_pending_dev_rolls,
    select_session_exposures,
    select_sorted_sessions,
)
from camera_studio.domain.types import (
    Accessory,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    Lens,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

TS = "2026-12-01T10:00:00.000Z"


def _empty_dataset() -> CameraStudioDataset:
    return CameraStudioDataset(
        negative_formats=(),
        lens_mounts=(),
        accessory_types=(),
        film_manufacturers=(),
        film_stocks=(),
        dev_processes=(),
        dev_formulas=(),
        camera_bodies=(),
        lenses=(),
        accessories=(),
        kits=(),
        code_sequences=(),
        film_rolls=(),
        photo_sessions=(),
        exposures=(),
        dev_sessions=(),
    )


def _make_format(
    fmt_id: str,
    category: FormatCategory,
    code_prefix: str | None,
) -> NegativeFormat:
    return NegativeFormat(
        id=fmt_id,
        name=fmt_id,
        category=category,
        code_prefix=code_prefix,
        dimensions="",
        standard_capacity=1 if category is FormatCategory.LARGE_FORMAT else None,
        status=RecordStatus.ACTIVE,
        created_at=TS,
        updated_at=TS,
    )


def _make_body(
    body_id: str,
    *,
    brand: str = "Nikon",
    model: str = "FM2",
    nickname: str = "",
    serial_number: str = "",
    technology: BodyTechnology = BodyTechnology.ANALOG,
    compatible_format_ids: tuple[str, ...] = ("fmt-35",),
    interchangeable_lens: bool = True,
    mount_id: str | None = "mnt-f",
    fixed_lens: FixedLensSpec | None = None,
    notes: str = "",
    status: RecordStatus = RecordStatus.ACTIVE,
) -> CameraBody:
    return CameraBody(
        id=body_id,
        brand=brand,
        model=model,
        nickname=nickname,
        serial_number=serial_number,
        camera_type=(
            CameraType.SLR if technology is BodyTechnology.ANALOG else CameraType.MIRRORLESS
        ),
        technology=technology,
        compatible_format_ids=compatible_format_ids,
        interchangeable_lens=interchangeable_lens,
        mount_id=mount_id,
        fixed_lens=fixed_lens,
        notes=notes,
        status=status,
        created_at=TS,
        updated_at=TS,
    )


def _make_lens(
    lens_id: str,
    *,
    brand: str = "Nikon",
    model: str = "50mm f/1.4",
    mount_id: str = "mnt-f",
    notes: str = "",
    status: RecordStatus = RecordStatus.ACTIVE,
) -> Lens:
    return Lens(
        id=lens_id,
        brand=brand,
        model=model,
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id=mount_id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes=notes,
        status=status,
        created_at=TS,
        updated_at=TS,
    )


def _make_accessory(
    acc_id: str,
    *,
    name: str = "Flash",
    accessory_type_id: str = "type-flash",
    compatible_body_ids: tuple[str, ...] = ("body-1",),
    notes: str = "",
    status: RecordStatus = RecordStatus.ACTIVE,
) -> Accessory:
    return Accessory(
        id=acc_id,
        name=name,
        accessory_type_id=accessory_type_id,
        compatible_body_ids=compatible_body_ids,
        notes=notes,
        status=status,
        created_at=TS,
        updated_at=TS,
    )


def _make_roll(
    roll_id: str,
    *,
    code: str = "35-2026-001",
    film_stock_id: str = "stock-hp5",
    format_id: str = "fmt-35",
    category: AnalogFormatCategory = AnalogFormatCategory.MM35,
    modality: FilmModality = FilmModality.ROLL,
    status: FilmRollStatus = FilmRollStatus.IN_STOCK,
    session_id: str | None = None,
    dev_session_id: str | None = None,
    holder_label: str = "",
    notes: str = "",
) -> FilmRoll:
    return FilmRoll(
        id=roll_id,
        code=code,
        film_stock_id=film_stock_id,
        format_id=format_id,
        format_category=category,
        modality=modality,
        expected_exposures=1 if modality is FilmModality.SHEET_HOLDER else 36,
        planned_effective_iso=400,
        holder_label=holder_label,
        status=status,
        session_id=session_id,
        dev_session_id=dev_session_id,
        archive_reason="",
        notes=notes,
        created_at=TS,
        updated_at=TS,
    )


def _make_session(
    session_id: str,
    *,
    title: str = "Sesión",
    session_type: BodyTechnology = BodyTechnology.ANALOG,
    kit_id: str = "kit-1",
    body_id: str = "body-1",
    film_roll_id: str | None = None,
    location: str = "",
    notes: str = "",
    status: SessionStatus = SessionStatus.IN_PROGRESS,
    started_at: str = TS,
) -> PhotoSession:
    return PhotoSession(
        id=session_id,
        title=title,
        type=session_type,
        kit_id=kit_id,
        body_id=body_id,
        film_roll_id=film_roll_id,
        frame_format_id="fmt-35" if session_type is BodyTechnology.ANALOG else None,
        location=location,
        notes=notes,
        status=status,
        started_at=started_at,
        finished_at=None if status is SessionStatus.IN_PROGRESS else started_at,
        created_at=started_at,
        updated_at=started_at,
    )


def _make_exposure(
    exp_id: str,
    *,
    session_id: str = "sess-1",
    frame_number: int = 1,
    status: ExposureStatus = ExposureStatus.ACTIVE,
) -> Exposure:
    return Exposure(
        id=exp_id,
        session_id=session_id,
        frame_number=frame_number,
        taken_at=TS,
        lens_id="lens-1",
        effective_iso=400,
        shutter_speed="1/250",
        aperture="f/8",
        exposure_compensation="0",
        filter="",
        notes="",
        status=status,
        created_at=TS,
        updated_at=TS,
    )


def _make_dev_session(
    dev_id: str,
    *,
    status: DevSessionStatus = DevSessionStatus.IN_PROGRESS,
    film_roll_ids: tuple[str, ...] = ("roll-1",),
    updated_at: str = TS,
) -> DevSession:
    return DevSession(
        id=dev_id,
        mode=DevRecordMode.TIMER,
        status=status,
        film_roll_ids=film_roll_ids,
        process_id="proc-bw",
        formula_id="form-d76",
        dilution="1+1",
        actual_temp_c=20.0,
        push_pull_stops=0.0,
        chemistry_prep_notes="",
        cross_process_confirmed=False,
        steps=(),
        timer_state=None,
        result_notes="",
        started_at=TS,
        completed_at=TS if status is DevSessionStatus.COMPLETED else None,
        created_at=TS,
        updated_at=updated_at,
    )


def test_select_sorted_sessions_ordering_filtering_and_roll_code_search() -> None:
    """Verifica ordenamiento, exclusión de archivadas y búsqueda por código de rollo (AC-025.1)."""
    roll_a = _make_roll("roll-a", code="35-2026-007", status=FilmRollStatus.LOADED, session_id="s1")
    sessions = (
        _make_session(
            "s-fin-old",
            title="Finalizada vieja",
            status=SessionStatus.FINISHED,
            started_at="2026-01-01T10:00:00.000Z",
        ),
        _make_session(
            "s-arch",
            title="Archivada",
            status=SessionStatus.ARCHIVED,
            started_at="2026-12-20T10:00:00.000Z",
        ),
        _make_session(
            "s1",
            title="Callejón",
            kit_id="kit-a",
            film_roll_id="roll-a",
            location="Centro",
            status=SessionStatus.IN_PROGRESS,
            started_at="2026-05-01T10:00:00.000Z",
        ),
        _make_session(
            "s-dig",
            title="Retrato digital",
            session_type=BodyTechnology.DIGITAL,
            kit_id="kit-d",
            status=SessionStatus.IN_PROGRESS,
            started_at="2026-06-01T10:00:00.000Z",
        ),
        _make_session(
            "s-fin-new",
            title="Finalizada nueva",
            notes="Lluvia ligera",
            status=SessionStatus.FINISHED,
            started_at="2026-04-01T10:00:00.000Z",
        ),
    )
    dataset = replace(_empty_dataset(), film_rolls=(roll_a,), photo_sessions=sessions)

    default_sorted = select_sorted_sessions(dataset)
    assert [s.id for s in default_sorted] == ["s-dig", "s1", "s-fin-new", "s-fin-old"]

    with_archived = select_sorted_sessions(dataset, include_archived=True)
    assert [s.id for s in with_archived] == ["s-dig", "s1", "s-fin-new", "s-fin-old", "s-arch"]

    only_archived = select_sorted_sessions(dataset, status=SessionStatus.ARCHIVED)
    assert [s.id for s in only_archived] == ["s-arch"]

    by_code = select_sorted_sessions(dataset, query="2026-007")
    assert [s.id for s in by_code] == ["s1"]

    by_location = select_sorted_sessions(dataset, query="centro")
    assert [s.id for s in by_location] == ["s1"]

    by_notes = select_sorted_sessions(dataset, query="lluvia")
    assert [s.id for s in by_notes] == ["s-fin-new"]

    by_type_and_kit = select_sorted_sessions(
        dataset, session_type=BodyTechnology.DIGITAL, kit_id="kit-d"
    )
    assert [s.id for s in by_type_and_kit] == ["s-dig"]


def test_select_session_exposures_orders_and_counts() -> None:
    """Verifica orden ascendente por frame_number y conteo activa/anulada (REQ-031)."""
    exposures = (
        _make_exposure("e3", session_id="s1", frame_number=3, status=ExposureStatus.ACTIVE),
        _make_exposure("e1", session_id="s1", frame_number=1, status=ExposureStatus.ANNULLED),
        _make_exposure("e2", session_id="s1", frame_number=2, status=ExposureStatus.ACTIVE),
        _make_exposure("e-other", session_id="s2", frame_number=1, status=ExposureStatus.ACTIVE),
    )
    dataset = replace(_empty_dataset(), exposures=exposures)

    view = select_session_exposures(dataset, "s1")
    assert [e.frame_number for e in view.exposures] == [1, 2, 3]
    assert view.active_count == 2
    assert view.annulled_count == 1


def test_select_eligible_rolls_for_body() -> None:
    """Verifica elegibilidad de rollos/placas por formato, estado y tecnología (REQ-022/026)."""
    formats = (
        _make_format("fmt-35", FormatCategory.MM35, "35"),
        _make_format("fmt-120-6x6", FormatCategory.MEDIUM_120, "120"),
        _make_format("fmt-4x5", FormatCategory.LARGE_FORMAT, "4X5"),
        _make_format("fmt-8x10", FormatCategory.LARGE_FORMAT, "8X10"),
        _make_format("fmt-dig", FormatCategory.DIGITAL, None),
    )
    bodies = (
        _make_body("b-35", compatible_format_ids=("fmt-35",)),
        _make_body("b-4x5", compatible_format_ids=("fmt-4x5",)),
        _make_body(
            "b-dig",
            technology=BodyTechnology.DIGITAL,
            compatible_format_ids=("fmt-dig",),
        ),
    )
    rolls = (
        _make_roll("r-35-ok", format_id="fmt-35", category=AnalogFormatCategory.MM35),
        _make_roll(
            "r-35-assigned",
            format_id="fmt-35",
            category=AnalogFormatCategory.MM35,
            session_id="s-x",
        ),
        _make_roll(
            "r-35-loaded",
            format_id="fmt-35",
            category=AnalogFormatCategory.MM35,
            status=FilmRollStatus.LOADED,
        ),
        _make_roll(
            "r-120",
            format_id="fmt-120-6x6",
            category=AnalogFormatCategory.MEDIUM_120,
        ),
        _make_roll(
            "r-4x5",
            format_id="fmt-4x5",
            category=AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
        ),
        _make_roll(
            "r-8x10",
            format_id="fmt-8x10",
            category=AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
        ),
    )
    dataset = replace(
        _empty_dataset(),
        negative_formats=formats,
        camera_bodies=bodies,
        film_rolls=rolls,
    )

    assert [r.id for r in select_eligible_rolls_for_body(dataset, "b-35")] == ["r-35-ok"]
    assert [r.id for r in select_eligible_rolls_for_body(dataset, "b-4x5")] == ["r-4x5"]
    assert select_eligible_rolls_for_body(dataset, "b-dig") == ()
    assert select_eligible_rolls_for_body(dataset, "missing") == ()


def test_select_pending_dev_rolls_and_active_dev_session() -> None:
    """Excluye rollos en revelado activo/pausado y sesiones digitales (AC-034.1, REQ-039)."""
    rolls = (
        _make_roll("r-pending", status=FilmRollStatus.EXPOSED),
        _make_roll("r-in-prog", status=FilmRollStatus.EXPOSED),
        _make_roll("r-paused", status=FilmRollStatus.EXPOSED),
        _make_roll("r-done-retry", status=FilmRollStatus.EXPOSED),
        _make_roll("r-stock", status=FilmRollStatus.IN_STOCK),
        _make_roll("r-dev", status=FilmRollStatus.DEVELOPED),
        _make_roll("r-dig", status=FilmRollStatus.EXPOSED, session_id="s-dig"),
    )
    sessions = (_make_session("s-dig", session_type=BodyTechnology.DIGITAL),)
    dev_sessions = (
        _make_dev_session(
            "d-prog",
            status=DevSessionStatus.IN_PROGRESS,
            film_roll_ids=("r-in-prog",),
            updated_at="2026-12-01T10:00:00.000Z",
        ),
        _make_dev_session(
            "d-paused",
            status=DevSessionStatus.PAUSED,
            film_roll_ids=("r-paused",),
            updated_at="2026-12-01T12:00:00.000Z",
        ),
        _make_dev_session(
            "d-completed",
            status=DevSessionStatus.COMPLETED,
            film_roll_ids=("r-done-retry",),
            updated_at="2026-12-01T15:00:00.000Z",
        ),
    )
    dataset = replace(
        _empty_dataset(),
        film_rolls=rolls,
        photo_sessions=sessions,
        dev_sessions=dev_sessions,
    )

    assert [r.id for r in select_pending_dev_rolls(dataset)] == ["r-pending", "r-done-retry"]

    active = select_active_dev_session(dataset)
    assert active is not None
    assert active.id == "d-paused"
    assert select_active_dev_session(_empty_dataset()) is None


def test_select_filtered_rolls() -> None:
    """Filtra rollos y placas por código, etiqueta de chasis, notas y atributos (AC-024.1)."""
    rolls = (
        _make_roll(
            "r1",
            code="35-2026-001",
            film_stock_id="stock-hp5",
            category=AnalogFormatCategory.MM35,
            modality=FilmModality.ROLL,
            status=FilmRollStatus.IN_STOCK,
            notes="Retrato urbano",
        ),
        _make_roll(
            "r2",
            code="4X5-2026-001",
            film_stock_id="stock-fp4",
            format_id="fmt-4x5",
            category=AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
            status=FilmRollStatus.EXPOSED,
            holder_label="Chasis A-Lado 1",
        ),
    )
    dataset = replace(_empty_dataset(), film_rolls=rolls)

    assert [r.id for r in select_filtered_rolls(dataset, query="chasis a")] == ["r2"]
    assert [r.id for r in select_filtered_rolls(dataset, query="urbano")] == ["r1"]
    assert [r.id for r in select_filtered_rolls(dataset, query="4x5-2026")] == ["r2"]
    assert [
        r.id
        for r in select_filtered_rolls(
            dataset,
            status=FilmRollStatus.EXPOSED,
            film_stock_id="stock-fp4",
            category=AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
        )
    ] == ["r2"]


def test_gear_filtering_and_compatibility() -> None:
    """Verifica filtrado de equipo y compatibilidad de lentes/accesorios (REQ-013/015/016)."""
    bodies = (
        _make_body("b-f", brand="Nikon", model="FM2", mount_id="mnt-f"),
        _make_body(
            "b-fixed",
            brand="Rollei",
            model="35",
            interchangeable_lens=False,
            mount_id=None,
            fixed_lens=FixedLensSpec(focal_length_mm=40.0, max_aperture=3.5),
        ),
        _make_body(
            "b-arch",
            brand="Nikon",
            model="F3",
            mount_id="mnt-f",
            status=RecordStatus.ARCHIVED,
        ),
    )
    lenses = (
        _make_lens("l-f-ok", brand="Nikon", model="35mm", mount_id="mnt-f"),
        _make_lens(
            "l-f-arch",
            brand="Nikon",
            model="85mm",
            mount_id="mnt-f",
            status=RecordStatus.ARCHIVED,
        ),
        _make_lens("l-ef", brand="Canon", model="50mm", mount_id="mnt-ef"),
    )
    accessories = (
        _make_accessory("a-ok", name="Disparador", compatible_body_ids=("b-f",)),
        _make_accessory(
            "a-arch",
            name="Grip viejo",
            compatible_body_ids=("b-f",),
            status=RecordStatus.ARCHIVED,
        ),
        _make_accessory("a-empty", name="Universal sin asignar", compatible_body_ids=()),
    )
    dataset = replace(
        _empty_dataset(),
        camera_bodies=bodies,
        lenses=lenses,
        accessories=accessories,
    )

    assert [lens.id for lens in select_compatible_lenses_for_body(dataset, "b-f")] == ["l-f-ok"]
    assert [
        lens.id for lens in select_compatible_lenses_for_body(dataset, "b-f", include_archived=True)
    ] == ["l-f-ok", "l-f-arch"]
    assert select_compatible_lenses_for_body(dataset, "b-fixed") == ()
    assert select_compatible_lenses_for_body(dataset, "missing") == ()

    assert [acc.id for acc in select_compatible_accessories_for_body(dataset, "b-f")] == ["a-ok"]
    assert [
        acc.id
        for acc in select_compatible_accessories_for_body(dataset, "b-f", include_archived=True)
    ] == ["a-ok", "a-arch"]

    gear = select_filtered_gear(dataset, mount_id="mnt-f")
    assert [b.id for b in gear.bodies] == ["b-f"]
    assert [lens.id for lens in gear.lenses] == ["l-f-ok"]

    gear_compat = select_filtered_gear(dataset, compatible_body_id="b-fixed")
    assert gear_compat.lenses == ()
    assert gear_compat.accessories == ()

    gear_query = select_filtered_gear(dataset, query="disparador", accessory_type_id="type-flash")
    assert [a.id for a in gear_query.accessories] == ["a-ok"]


def test_selectors_nfr002_performance_benchmark() -> None:
    """Verifica p95 <= 150 ms sobre 1,000 sesiones, 20,000 exposiciones, 500 rollos y 200 equipo."""
    bodies = tuple(
        _make_body(
            f"body-{i}",
            brand="Nikon" if i % 2 == 0 else "Canon",
            model=f"Model {i}",
            technology=BodyTechnology.ANALOG if i % 3 != 0 else BodyTechnology.DIGITAL,
            mount_id="mnt-f" if i % 2 == 0 else "mnt-ef",
        )
        for i in range(80)
    )
    lenses = tuple(
        _make_lens(f"lens-{i}", mount_id="mnt-f" if i % 2 == 0 else "mnt-ef") for i in range(70)
    )
    accessories = tuple(
        _make_accessory(
            f"acc-{i}",
            name=f"Accessory {i}",
            compatible_body_ids=(f"body-{i % 80}",),
        )
        for i in range(50)
    )
    rolls = tuple(
        _make_roll(
            f"roll-{i}",
            code=f"35-2026-{i:03d}",
            status=(
                FilmRollStatus.EXPOSED
                if i % 3 == 0
                else (FilmRollStatus.LOADED if i % 3 == 1 else FilmRollStatus.IN_STOCK)
            ),
            session_id=f"sess-{i}" if i % 3 == 1 else None,
            notes=f"Nota de rollo {i}",
        )
        for i in range(500)
    )
    sessions = tuple(
        _make_session(
            f"sess-{i}",
            title=f"Sesión urbana {i}",
            session_type=BodyTechnology.ANALOG if i % 2 == 0 else BodyTechnology.DIGITAL,
            film_roll_id=f"roll-{i % 500}" if i % 2 == 0 else None,
            location=f"Zona {i % 10}",
            notes=f"Bitácora {i}",
            status=(
                SessionStatus.IN_PROGRESS
                if i % 10 == 0
                else (SessionStatus.ARCHIVED if i % 10 == 9 else SessionStatus.FINISHED)
            ),
            started_at=f"2026-{(i % 12) + 1:02d}-{(i % 28) + 1:02d}T10:00:00.000Z",
        )
        for i in range(1000)
    )
    exposures = tuple(
        _make_exposure(
            f"exp-{i}",
            session_id=f"sess-{i // 20}",
            frame_number=(i % 20) + 1,
            status=ExposureStatus.ANNULLED if i % 17 == 0 else ExposureStatus.ACTIVE,
        )
        for i in range(20_000)
    )
    dev_sessions = (
        _make_dev_session("dev-active", film_roll_ids=("roll-0", "roll-3")),
    )
    dataset = replace(
        _empty_dataset(),
        camera_bodies=bodies,
        lenses=lenses,
        accessories=accessories,
        film_rolls=rolls,
        photo_sessions=sessions,
        exposures=exposures,
        dev_sessions=dev_sessions,
    )

    iterations = 20
    benchmarks: dict[str, Callable[[], object]] = {
        "select_sorted_sessions": lambda: select_sorted_sessions(dataset, query="urbana"),
        "select_session_exposures": lambda: select_session_exposures(dataset, "sess-500"),
        "select_filtered_rolls": lambda: select_filtered_rolls(dataset, query="2026-0"),
        "select_filtered_gear": lambda: select_filtered_gear(
            dataset, query="model", mount_id="mnt-f"
        ),
        "select_pending_dev_rolls": lambda: select_pending_dev_rolls(dataset),
    }

    for name, fn in benchmarks.items():
        samples_ms: list[float] = []
        for _ in range(iterations):
            start = time.perf_counter()
            fn()
            samples_ms.append((time.perf_counter() - start) * 1000.0)
        samples_ms.sort()
        p95_index = max(0, math.ceil(0.95 * len(samples_ms)) - 1)
        p95_ms = samples_ms[p95_index]
        assert p95_ms <= 150.0, f"{name} excedió NFR-002: p95={p95_ms:.2f} ms"
        print(f"[NFR-002] {name}: p95={p95_ms:.2f} ms")
