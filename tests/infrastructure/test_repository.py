"""Pruebas de integración ACID, idempotencia y rendimiento de SqlAlchemyRepository.

See: REQ-001 (AC-001.1, AC-001.2), REQ-007 (AC-007.1), REQ-043 (AC-043.1),
    INV-07, INV-09, NFR-002, NFR-005, NFR-007
"""

from __future__ import annotations

import time
from dataclasses import replace

import pytest

from camera_studio.domain.errors import StorageTransactionError
from camera_studio.domain.seed_data import create_empty_dataset, create_seed_dataset
from camera_studio.domain.types import (
    Accessory,
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
    Exposure,
    ExposureStatus,
    FilmManufacturer,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    FormulaStep,
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import WriteBatch


def _build_full_roundtrip_dataset(now_iso: str, now_ms: int) -> CameraStudioDataset:
    """Construye un dataset con las 16 entidades y las 7 tablas hijas/M:N."""
    fmt_35 = NegativeFormat(
        id="fmt-35",
        name="35mm Full Frame",
        category=FormatCategory.MM35,
        code_prefix="35",
        dimensions="24×36 mm",
        standard_capacity=36,
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    fmt_120 = NegativeFormat(
        id="fmt-120",
        name="120 6×6",
        category=FormatCategory.MEDIUM_120,
        code_prefix="120",
        dimensions="56×56 mm",
        standard_capacity=12,
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    fmt_dig = NegativeFormat(
        id="fmt-dig",
        name="Digital Full Frame",
        category=FormatCategory.DIGITAL,
        code_prefix=None,
        dimensions="24×36 mm",
        standard_capacity=None,
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    mount_f = LensMount(
        id="mnt-f",
        name="Nikon F",
        notes="Bayoneta clásica",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    acc_type = AccessoryType(
        id="at-filter",
        name="Filtros",
        description="Filtros de contraste",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    manufacturer = FilmManufacturer(
        id="mfg-kodak",
        name="Kodak",
        country_or_notes="USA",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    process_bn = DevProcess(
        id="proc-bn",
        name="B&N",
        description="Blanco y negro tradicional",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    film_stock = FilmStock(
        id="stock-trix",
        name="Tri-X 400",
        manufacturer_id=manufacturer.id,
        nominal_iso=400,
        recommended_process_id=process_bn.id,
        available_categories=(AnalogFormatCategory.MM35, AnalogFormatCategory.MEDIUM_120),
        notes="Grano clásico",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    formula = DevFormula(
        id="form-d76",
        name="D-76 1+1",
        process_id=process_bn.id,
        preparation_notes="Mezclar a 52 °C",
        base_dilution="1+1",
        target_temp_c=20.0,
        steps=(
            FormulaStep(
                id="fs-1",
                order=1,
                name="Revelador",
                duration_seconds=585,
                agitation_notes="30s inicial + 10s/min",
                agitation_config=AgitationConfig(
                    initial_seconds=30,
                    interval_seconds=60,
                    duration_seconds=10,
                ),
            ),
            FormulaStep(
                id="fs-2",
                order=2,
                name="Baño de paro",
                duration_seconds=60,
                agitation_notes="Agitación continua",
                agitation_config=None,
            ),
        ),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    body_analog = CameraBody(
        id="body-fm2",
        brand="Nikon",
        model="FM2n",
        nickname="Negra",
        serial_number="SN-1001",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=(fmt_35.id, fmt_120.id),
        interchangeable_lens=True,
        mount_id=mount_f.id,
        fixed_lens=None,
        notes="Mecánica pura",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    body_fixed = CameraBody(
        id="body-q2",
        brand="Leica",
        model="Q2",
        nickname="Viaje",
        serial_number="SN-2002",
        camera_type=CameraType.RANGEFINDER,
        technology=BodyTechnology.DIGITAL,
        compatible_format_ids=(fmt_dig.id,),
        interchangeable_lens=False,
        mount_id=None,
        fixed_lens=FixedLensSpec(focal_length_mm=28.0, max_aperture=1.7),
        notes="Lente fijo 28mm",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_50 = Lens(
        id="lens-50",
        brand="Nikon",
        model="AI-S 50mm f/1.4",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id=mount_f.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="Nítido",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_35 = Lens(
        id="lens-35",
        brand="Nikon",
        model="AI-S 35mm f/2",
        focal_length_min_mm=35.0,
        focal_length_max_mm=35.0,
        max_aperture=2.0,
        min_aperture=22.0,
        mount_id=mount_f.id,
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="Callejero",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    accessory = Accessory(
        id="acc-yellow",
        name="Filtro Amarillo Y2",
        accessory_type_id=acc_type.id,
        compatible_body_ids=(body_analog.id, body_fixed.id),
        notes="Contraste para B&N",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit = Kit(
        id="kit-street",
        name="Calle B&N",
        body_id=body_analog.id,
        default_lens_id=lens_50.id,
        additional_lens_ids=(lens_35.id,),
        accessory_ids=(accessory.id,),
        notes="Equipo ligero",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    code_seq = CodeSequence(
        key="35:2026",
        prefix="35",
        year=2026,
        last_number=2,
    )
    roll_1 = FilmRoll(
        id="roll-1",
        code="35-2026-001",
        film_stock_id=film_stock.id,
        format_id=fmt_35.id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=400,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id="sess-1",
        dev_session_id="dev-1",
        archive_reason="",
        notes="Primer rollo",
        created_at=now_iso,
        updated_at=now_iso,
    )
    roll_2 = FilmRoll(
        id="roll-2",
        code="35-2026-002",
        film_stock_id=film_stock.id,
        format_id=fmt_35.id,
        format_category=AnalogFormatCategory.MM35,
        modality=FilmModality.ROLL,
        expected_exposures=36,
        planned_effective_iso=800,
        holder_label="",
        status=FilmRollStatus.EXPOSED,
        session_id=None,
        dev_session_id="dev-1",
        archive_reason="",
        notes="Segundo rollo",
        created_at=now_iso,
        updated_at=now_iso,
    )
    photo_session = PhotoSession(
        id="sess-1",
        title="Centro Histórico",
        type=BodyTechnology.ANALOG,
        kit_id=kit.id,
        body_id=body_analog.id,
        film_roll_id=roll_1.id,
        frame_format_id=fmt_35.id,
        location="Ciudad de México",
        notes="Luz dura de tarde",
        status=SessionStatus.FINISHED,
        started_at=now_iso,
        finished_at=now_iso,
        created_at=now_iso,
        updated_at=now_iso,
    )
    exposure = Exposure(
        id="exp-1",
        session_id=photo_session.id,
        frame_number=1,
        taken_at=now_iso,
        lens_id=lens_50.id,
        effective_iso=400,
        shutter_speed="1/500",
        aperture="f/8",
        exposure_compensation="+0",
        filter="Y2",
        notes="Fachada",
        status=ExposureStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    dev_session = DevSession(
        id="dev-1",
        mode=DevRecordMode.TIMER,
        status=DevSessionStatus.PAUSED,
        film_roll_ids=(roll_2.id, roll_1.id),  # Orden intencional no alfabético
        process_id=process_bn.id,
        formula_id=formula.id,
        dilution="1+1",
        actual_temp_c=20.2,
        push_pull_stops=0.0,
        chemistry_prep_notes="Preparado fresco",
        cross_process_confirmed=False,
        steps=(
            DevSessionStep(
                id="dss-1",
                order=1,
                name="Revelador",
                planned_duration_seconds=585,
                actual_duration_ms=120_000,
                agitation_notes="30s inicial + 10s/min",
                agitation_config=AgitationConfig(
                    initial_seconds=30,
                    interval_seconds=60,
                    duration_seconds=10,
                ),
                status=DevStepStatus.IN_PROGRESS,
            ),
            DevSessionStep(
                id="dss-2",
                order=2,
                name="Fijador",
                planned_duration_seconds=300,
                actual_duration_ms=0,
                agitation_notes="Agitación continua",
                agitation_config=None,
                status=DevStepStatus.PENDING,
            ),
        ),
        timer_state=DevTimerState(
            active_step_index=0,
            segment_started_at_ms=None,
            accumulated_before_segment_ms=120_000,
            last_updated_at_ms=now_ms,
        ),
        result_notes="En pausa",
        started_at=now_iso,
        completed_at=None,
        created_at=now_iso,
        updated_at=now_iso,
    )

    return CameraStudioDataset(
        negative_formats=(fmt_35, fmt_120, fmt_dig),
        lens_mounts=(mount_f,),
        accessory_types=(acc_type,),
        film_manufacturers=(manufacturer,),
        film_stocks=(film_stock,),
        dev_processes=(process_bn,),
        dev_formulas=(formula,),
        camera_bodies=(body_analog, body_fixed),
        lenses=(lens_50, lens_35),
        accessories=(accessory,),
        kits=(kit,),
        code_sequences=(code_seq,),
        film_rolls=(roll_1, roll_2),
        photo_sessions=(photo_session,),
        exposures=(exposure,),
        dev_sessions=(dev_session,),
    )


def test_repository_forbids_physical_delete_methods(tmp_sqlite_url: str) -> None:
    """INV-07 / AC-007.1: SqlAlchemyRepository no expone métodos de borrado físico."""
    engine = create_sqlite_engine(tmp_sqlite_url)
    repo = SqlAlchemyRepository(engine)
    try:
        assert not hasattr(repo, "delete_record")
        assert not hasattr(repo, "remove_by_id")
    finally:
        repo.close()


def test_ensure_seeded_is_idempotent_and_preserves_user_edits(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """REQ-001 (AC-001.1, AC-001.2): semilla única e idempotente tras reinicio."""
    seed = create_seed_dataset(fixed_now_iso)
    repo1 = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        assert repo1.ensure_seeded(seed, fixed_now_iso) is True
        loaded = repo1.load_dataset()
        assert len(loaded.negative_formats) == len(seed.negative_formats)
        assert len(loaded.dev_formulas) == len(seed.dev_formulas)

        modified_formula = replace(loaded.dev_formulas[0], name="D-76 Personalizada")
        archived_mfg = replace(loaded.film_manufacturers[0], status=RecordStatus.ARCHIVED)
        repo1.commit_batch(
            WriteBatch(
                dev_formulas=(modified_formula,),
                film_manufacturers=(archived_mfg,),
            )
        )
    finally:
        repo1.close()

    repo2 = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        assert repo2.ensure_seeded(seed, fixed_now_iso) is False
        reloaded = repo2.load_dataset()
        formula_by_id = {item.id: item for item in reloaded.dev_formulas}
        mfg_by_id = {item.id: item for item in reloaded.film_manufacturers}
        assert formula_by_id[modified_formula.id].name == "D-76 Personalizada"
        assert mfg_by_id[archived_mfg.id].status is RecordStatus.ARCHIVED
    finally:
        repo2.close()


def test_commit_batch_roundtrip_all_16_entities_and_cyclic_fks(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
    fixed_now_ms: int,
) -> None:
    """Round-trip completo de 16 entidades, 7 tablas hijas/M:N y FKs cíclicas."""
    ds = _build_full_roundtrip_dataset(fixed_now_iso, fixed_now_ms)
    repo1 = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        assert repo1.ensure_seeded(create_empty_dataset(), fixed_now_iso) is True
        repo1.commit_batch(
            WriteBatch(
                negative_formats=ds.negative_formats,
                lens_mounts=ds.lens_mounts,
                accessory_types=ds.accessory_types,
                film_manufacturers=ds.film_manufacturers,
                dev_processes=ds.dev_processes,
                film_stocks=ds.film_stocks,
                dev_formulas=ds.dev_formulas,
                camera_bodies=ds.camera_bodies,
                lenses=ds.lenses,
                accessories=ds.accessories,
                kits=ds.kits,
                code_sequences=ds.code_sequences,
                film_rolls=ds.film_rolls,
                photo_sessions=ds.photo_sessions,
                exposures=ds.exposures,
                dev_sessions=ds.dev_sessions,
            )
        )
    finally:
        repo1.close()

    repo2 = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        reloaded = repo2.load_dataset()
        assert reloaded == ds
        # Verificar orden explícito de film_roll_ids por position.
        assert reloaded.dev_sessions[0].film_roll_ids == ("roll-2", "roll-1")
        # Verificar timer_state pausado (segment_started_at_ms is None).
        assert reloaded.dev_sessions[0].timer_state is not None
        assert reloaded.dev_sessions[0].timer_state.segment_started_at_ms is None
        # Verificar fixed_lens reconstruido correctamente.
        body_map = {b.id: b for b in reloaded.camera_bodies}
        assert body_map["body-q2"].fixed_lens == FixedLensSpec(28.0, 1.7)
        assert body_map["body-fm2"].fixed_lens is None

        # Actualizar hijos de dev_formulas sin perder orden ni afectar otras tablas.
        updated_formula = replace(
            ds.dev_formulas[0],
            steps=(ds.dev_formulas[0].steps[0],),
        )
        repo2.commit_batch(WriteBatch(dev_formulas=(updated_formula,)))
        after_update = repo2.load_dataset()
        assert len(after_update.dev_formulas[0].steps) == 1
        assert after_update.kits == ds.kits
    finally:
        repo2.close()


def test_commit_batch_rollback_keeps_db_and_cache_intact(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """NFR-005: violación de FK en commit_batch revierte DB y caché sin contaminar."""
    seed = create_seed_dataset(fixed_now_iso)
    repo = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        repo.ensure_seeded(seed, fixed_now_iso)
        before = repo.load_dataset()

        valid_mount = LensMount(
            id="mnt-new",
            name="Leica R",
            notes="Prueba válida dentro del mismo lote fallido",
            status=RecordStatus.ACTIVE,
            created_at=fixed_now_iso,
            updated_at=fixed_now_iso,
        )
        broken_stock = FilmStock(
            id="stock-broken",
            name="Rollo FK inválida",
            manufacturer_id="no-existe-manufacturer",
            nominal_iso=100,
            recommended_process_id=before.dev_processes[0].id,
            available_categories=(AnalogFormatCategory.MM35,),
            notes="",
            status=RecordStatus.ACTIVE,
            created_at=fixed_now_iso,
            updated_at=fixed_now_iso,
        )

        with pytest.raises(StorageTransactionError):
            repo.commit_batch(
                WriteBatch(
                    lens_mounts=(valid_mount,),
                    film_stocks=(broken_stock,),
                )
            )

        # La caché permanece intacta.
        assert repo.load_dataset() == before
        # Invalidar y recargar desde SQLite confirma ROLLBACK real.
        repo.invalidate_cache()
        assert repo.load_dataset() == before
    finally:
        repo.close()


def test_replace_all_data_atomic_success_and_rollback(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
    fixed_now_ms: int,
) -> None:
    """REQ-043 / NFR-005: reemplazo total atómico y rollback intacto ante error FK."""
    seed = create_seed_dataset(fixed_now_iso)
    replacement = _build_full_roundtrip_dataset(fixed_now_iso, fixed_now_ms)
    repo = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        repo.ensure_seeded(seed, fixed_now_iso)
        repo.replace_all_data(replacement, fixed_now_iso)
        assert repo.load_dataset() == replacement

        # Intentar reemplazar con FK inválida -> rollback total, datos previos intactos.
        broken_stock = replace(
            replacement.film_stocks[0],
            id="stock-bad-fk",
            manufacturer_id="missing-mfg",
        )
        invalid_dataset = replace(replacement, film_stocks=(broken_stock,))
        with pytest.raises(StorageTransactionError):
            repo.replace_all_data(invalid_dataset, fixed_now_iso)

        assert repo.load_dataset() == replacement
        repo.invalidate_cache()
        assert repo.load_dataset() == replacement
    finally:
        repo.close()


def test_bulk_performance_1000_sessions_20000_exposures(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
    fixed_now_ms: int,
) -> None:
    """NFR-002 / NFR-007: 1,000 sesiones y 20,000 exposiciones en < 3.0 s."""
    base = _build_full_roundtrip_dataset(fixed_now_iso, fixed_now_ms)
    kit = base.kits[0]
    body = base.camera_bodies[0]
    fmt_dig = next(f for f in base.negative_formats if f.category is FormatCategory.DIGITAL)
    default_lens_id = kit.default_lens_id

    sessions = tuple(
        PhotoSession(
            id=f"bulk-sess-{i}",
            title=f"Sesión {i}",
            type=BodyTechnology.DIGITAL,
            kit_id=kit.id,
            body_id=body.id,
            film_roll_id=None,
            frame_format_id=fmt_dig.id,
            location="Estudio",
            notes="",
            status=SessionStatus.FINISHED,
            started_at=fixed_now_iso,
            finished_at=fixed_now_iso,
            created_at=fixed_now_iso,
            updated_at=fixed_now_iso,
        )
        for i in range(1000)
    )
    exposures = tuple(
        Exposure(
            id=f"bulk-exp-{s}-{f}",
            session_id=f"bulk-sess-{s}",
            frame_number=f + 1,
            taken_at=fixed_now_iso,
            lens_id=default_lens_id,
            effective_iso=400,
            shutter_speed="1/250",
            aperture="f/5.6",
            exposure_compensation="0",
            filter="",
            notes="",
            status=ExposureStatus.ACTIVE,
            created_at=fixed_now_iso,
            updated_at=fixed_now_iso,
        )
        for s in range(1000)
        for f in range(20)
    )
    bulk_dataset = replace(
        base,
        film_rolls=(),
        dev_sessions=(),
        photo_sessions=sessions,
        exposures=exposures,
    )

    repo = SqlAlchemyRepository(create_sqlite_engine(tmp_sqlite_url))
    try:
        t0 = time.perf_counter()
        repo.replace_all_data(bulk_dataset, fixed_now_iso)
        replace_elapsed = time.perf_counter() - t0

        repo.invalidate_cache()
        t1 = time.perf_counter()
        cold_loaded = repo.load_dataset()
        cold_load_elapsed = time.perf_counter() - t1

        t2 = time.perf_counter()
        warm_loaded = repo.load_dataset()
        warm_load_elapsed = time.perf_counter() - t2

        assert len(cold_loaded.photo_sessions) == 1000
        assert len(cold_loaded.exposures) == 20_000
        assert warm_loaded is cold_loaded
        assert replace_elapsed < 3.0, f"replace_all_data tardó {replace_elapsed:.3f}s"
        assert cold_load_elapsed < 3.0, f"load_dataset en frío tardó {cold_load_elapsed:.3f}s"
        assert warm_load_elapsed < 0.05, f"load_dataset en caché tardó {warm_load_elapsed:.3f}s"
        print(
            f"\n[BENCH] replace_all_data={replace_elapsed * 1000:.1f}ms, "
            f"cold_load={cold_load_elapsed * 1000:.1f}ms, "
            f"warm_cache={warm_load_elapsed * 1000:.3f}ms"
        )
    finally:
        repo.close()
