"""Pruebas unitarias para el dataset semilla de catálogos maestros.

See: REQ-001 (AC-001.1, AC-001.2)
"""

from __future__ import annotations

from typing import Protocol

from camera_studio.domain.seed_data import create_empty_dataset, create_seed_dataset
from camera_studio.domain.types import (
    AnalogFormatCategory,
    FormatCategory,
    RecordStatus,
)


class _CatalogRecord(Protocol):
    @property
    def id(self) -> str: ...
    @property
    def status(self) -> RecordStatus: ...
    @property
    def created_at(self) -> str: ...
    @property
    def updated_at(self) -> str: ...

FIXED_NOW = "2026-12-28T20:10:22.000Z"


def test_create_empty_dataset_all_collections_empty() -> None:
    ds = create_empty_dataset()
    assert ds.negative_formats == ()
    assert ds.lens_mounts == ()
    assert ds.accessory_types == ()
    assert ds.film_manufacturers == ()
    assert ds.film_stocks == ()
    assert ds.dev_processes == ()
    assert ds.dev_formulas == ()
    assert ds.camera_bodies == ()
    assert ds.lenses == ()
    assert ds.accessories == ()
    assert ds.kits == ()
    assert ds.code_sequences == ()
    assert ds.film_rolls == ()
    assert ds.photo_sessions == ()
    assert ds.exposures == ()
    assert ds.dev_sessions == ()


def test_seed_dataset_exact_counts_and_empty_operational_collections() -> None:
    ds = create_seed_dataset(FIXED_NOW)

    assert len(ds.negative_formats) == 16
    assert len(ds.lens_mounts) == 12
    assert len(ds.accessory_types) == 8
    assert len(ds.film_manufacturers) == 10
    assert len(ds.dev_processes) == 4
    assert len(ds.film_stocks) == 13
    assert len(ds.dev_formulas) == 5

    assert ds.camera_bodies == ()
    assert ds.lenses == ()
    assert ds.accessories == ()
    assert ds.kits == ()
    assert ds.code_sequences == ()
    assert ds.film_rolls == ()
    assert ds.photo_sessions == ()
    assert ds.exposures == ()
    assert ds.dev_sessions == ()


def test_seed_dataset_unique_seed_ids_active_status_and_timestamps() -> None:
    ds = create_seed_dataset(FIXED_NOW)
    all_records: tuple[_CatalogRecord, ...] = (
        *ds.negative_formats,
        *ds.lens_mounts,
        *ds.accessory_types,
        *ds.film_manufacturers,
        *ds.film_stocks,
        *ds.dev_processes,
        *ds.dev_formulas,
    )
    ids = [record.id for record in all_records]
    assert len(ids) == len(set(ids))
    assert all(entity_id.startswith("seed-") for entity_id in ids)
    assert all(record.status == RecordStatus.ACTIVE for record in all_records)
    assert all(record.created_at == FIXED_NOW for record in all_records)
    assert all(record.updated_at == FIXED_NOW for record in all_records)

    step_ids = [step.id for formula in ds.dev_formulas for step in formula.steps]
    assert len(step_ids) == len(set(step_ids))
    assert all(step_id.startswith("seed-") for step_id in step_ids)


def test_seed_dataset_referential_integrity() -> None:
    ds = create_seed_dataset(FIXED_NOW)
    manufacturer_ids = {m.id for m in ds.film_manufacturers}
    process_ids = {p.id for p in ds.dev_processes}

    for stock in ds.film_stocks:
        assert stock.manufacturer_id in manufacturer_ids
        assert stock.recommended_process_id in process_ids
        assert stock.nominal_iso > 0
        assert len(stock.available_categories) >= 1
        assert len(stock.available_categories) == len(set(stock.available_categories))
        assert all(isinstance(cat, AnalogFormatCategory) for cat in stock.available_categories)

    for formula in ds.dev_formulas:
        assert formula.process_id in process_ids


def test_seed_dataset_negative_format_invariants() -> None:
    ds = create_seed_dataset(FIXED_NOW)

    for fmt in ds.negative_formats:
        if fmt.category == FormatCategory.LARGE_FORMAT:
            assert fmt.standard_capacity == 1
            assert fmt.code_prefix is not None
            assert fmt.code_prefix == fmt.code_prefix.upper()
        elif fmt.category == FormatCategory.DIGITAL:
            assert fmt.code_prefix is None
            assert fmt.standard_capacity is None
        else:
            assert fmt.code_prefix is not None
            assert fmt.code_prefix == fmt.code_prefix.upper()
            assert fmt.standard_capacity is not None
            assert fmt.standard_capacity > 0


def test_seed_dataset_formula_steps_and_agitation_invariants() -> None:
    ds = create_seed_dataset(FIXED_NOW)
    formulas_by_name = {f.name: f for f in ds.dev_formulas}

    d76 = formulas_by_name["Kodak D-76"]
    assert d76.base_dilution == "1+1"
    assert d76.target_temp_c == 20.0
    assert len(d76.steps) == 5
    assert any(step.agitation_config is not None for step in d76.steps)

    c41 = formulas_by_name["C-41 Estándar"]
    assert c41.target_temp_c == 38.0

    for formula in ds.dev_formulas:
        assert len(formula.steps) >= 1
        assert [step.order for step in formula.steps] == list(range(1, len(formula.steps) + 1))
        for step in formula.steps:
            assert step.duration_seconds > 0
            if step.agitation_config is not None:
                cfg = step.agitation_config
                assert cfg.initial_seconds >= 0
                assert cfg.interval_seconds >= 0
                if cfg.interval_seconds == 0:
                    assert cfg.duration_seconds == 0
                else:
                    assert 0 < cfg.duration_seconds <= cfg.interval_seconds


def test_seed_dataset_is_deterministic() -> None:
    first = create_seed_dataset(FIXED_NOW)
    second = create_seed_dataset(FIXED_NOW)
    assert first == second
