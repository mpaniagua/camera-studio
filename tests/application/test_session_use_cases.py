"""Pruebas de integración de casos de uso de rollos, sesiones y exposiciones sobre SQLite real.

See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
"""

from __future__ import annotations

from dataclasses import dataclass

import pytest

from camera_studio.application.services import (
    AppDependencies,
    initialize_application_storage,
)
from camera_studio.application.session_use_cases import (
    add_exposure_use_case,
    annul_exposure_use_case,
    archive_film_roll_use_case,
    create_film_roll_use_case,
    finish_photo_session_use_case,
    set_photo_session_archive_use_case,
    start_photo_session_use_case,
    update_exposure_use_case,
)
from camera_studio.domain.errors import (
    DomainErrorCode,
    EntityNotFoundError,
    ExposureRuleError,
    InvalidStateTransitionError,
    RollAssignmentError,
)
from camera_studio.domain.film_roll_rules import FilmRollInput
from camera_studio.domain.session_rules import (
    CreateExposureInput,
    StartPhotoSessionInput,
    UpdateExposureInput,
)
from camera_studio.domain.types import (
    BodyTechnology,
    CameraBody,
    CameraType,
    ExposureStatus,
    FilmModality,
    FilmRollStatus,
    FocusType,
    Kit,
    Lens,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import WriteBatch


@dataclass
class _FakeClock:
    """Reloj determinista para pruebas de integración."""

    iso_value: str = "2026-12-29T18:00:00.000Z"
    ms_value: int = 1_798_567_200_000
    year_value: int = 2026

    def now_ms(self) -> int:
        return self.ms_value

    def now_iso(self) -> str:
        return self.iso_value

    def current_local_year(self) -> int:
        return self.year_value


class _SeqIdGenerator:
    """Generador determinista de identificadores únicos."""

    def __init__(self, prefix: str = "id") -> None:
        self._prefix = prefix
        self._counter = 0

    def generate_id(self) -> str:
        self._counter += 1
        return f"{self._prefix}-{self._counter:04d}"


def _build_deps_with_gear(
    sqlite_url: str,
    now_iso: str,
) -> tuple[AppDependencies, _FakeClock]:
    engine = create_sqlite_engine(sqlite_url)
    repo = SqlAlchemyRepository(engine, enable_cache=True)
    clock = _FakeClock(iso_value=now_iso, year_value=2026)
    deps = AppDependencies(
        repository=repo,
        clock=clock,
        id_generator=_SeqIdGenerator(),
    )
    initialize_application_storage(deps)

    # Equipo semilla de prueba para sesiones 35mm, 4x5 y digitales
    analog_body = CameraBody(
        id="body-f3",
        brand="Nikon",
        model="F3HP",
        nickname="F3",
        serial_number="SN-F3-01",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("seed-fmt-35-ff",),
        interchangeable_lens=True,
        mount_id="seed-mnt-nikon-f",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_50 = Lens(
        id="lens-50",
        brand="Nikon",
        model="50mm f/1.4 AI-S",
        focal_length_min_mm=50.0,
        focal_length_max_mm=50.0,
        max_aperture=1.4,
        min_aperture=16.0,
        mount_id="seed-mnt-nikon-f",
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_28 = Lens(
        id="lens-28",
        brand="Nikon",
        model="28mm f/2.8 AI-S",
        focal_length_min_mm=28.0,
        focal_length_max_mm=28.0,
        max_aperture=2.8,
        min_aperture=22.0,
        mount_id="seed-mnt-nikon-f",
        focus_type=FocusType.MF,
        filter_diameter_mm=52.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit_35 = Kit(
        id="kit-35",
        name="Callejero 35mm",
        body_id="body-f3",
        default_lens_id="lens-50",
        additional_lens_ids=("lens-28",),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    lf_body = CameraBody(
        id="body-4x5",
        brand="Linhof",
        model="Technika 4x5",
        nickname="Technika",
        serial_number="SN-LH-01",
        camera_type=CameraType.LARGE_FORMAT,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("seed-fmt-lf-4x5",),
        interchangeable_lens=True,
        mount_id="seed-mnt-copal",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_150 = Lens(
        id="lens-150",
        brand="Schneider",
        model="Symmar-S 150mm f/5.6",
        focal_length_min_mm=150.0,
        focal_length_max_mm=150.0,
        max_aperture=5.6,
        min_aperture=64.0,
        mount_id="seed-mnt-copal",
        focus_type=FocusType.MF,
        filter_diameter_mm=49.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit_4x5 = Kit(
        id="kit-4x5",
        name="Paisaje 4x5",
        body_id="body-4x5",
        default_lens_id="lens-150",
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    digital_body = CameraBody(
        id="body-dig",
        brand="Sony",
        model="A7 IV",
        nickname="A7IV",
        serial_number="SN-SN-01",
        camera_type=CameraType.MIRRORLESS,
        technology=BodyTechnology.DIGITAL,
        compatible_format_ids=("seed-fmt-dig-ff",),
        interchangeable_lens=True,
        mount_id="seed-mnt-sony-e",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    lens_35_e = Lens(
        id="lens-35-e",
        brand="Sony",
        model="FE 35mm f/1.8",
        focal_length_min_mm=35.0,
        focal_length_max_mm=35.0,
        max_aperture=1.8,
        min_aperture=22.0,
        mount_id="seed-mnt-sony-e",
        focus_type=FocusType.AF,
        filter_diameter_mm=55.0,
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    kit_dig = Kit(
        id="kit-dig",
        name="Digital FF",
        body_id="body-dig",
        default_lens_id="lens-35-e",
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )

    repo.commit_batch(
        WriteBatch(
            camera_bodies=(analog_body, lf_body, digital_body),
            lenses=(lens_50, lens_28, lens_150, lens_35_e),
            kits=(kit_35, kit_4x5, kit_dig),
        )
    )
    return deps, clock


def test_create_consecutive_rolls_and_sheets(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Verifica alta consecutiva persistida en SQLite para rollos 35mm y placas 4x5."""
    deps, _ = _build_deps_with_gear(tmp_sqlite_url, fixed_now_iso)
    try:
        roll_1 = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-trix-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=2,
                planned_effective_iso=400,
                holder_label="",
                notes="Prueba 1",
            ),
        )
        roll_2 = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-hp5-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=36,
                planned_effective_iso=800,
                holder_label="",
                notes="Push +1",
            ),
        )
        sheet_1 = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-fp4-125",
                format_id="seed-fmt-lf-4x5",
                expected_exposures=99,  # Forzado a 1 por INV-03
                planned_effective_iso=125,
                holder_label="Chasis 1A",
                notes="Placa A",
            ),
        )
        sheet_2 = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-fp4-125",
                format_id="seed-fmt-lf-4x5",
                expected_exposures=1,
                planned_effective_iso=125,
                holder_label="Chasis 1B",
                notes="Placa B",
            ),
        )

        assert roll_1.code == "35-2026-001"
        assert roll_2.code == "35-2026-002"
        assert sheet_1.code == "4X5-2026-001"
        assert sheet_2.code == "4X5-2026-002"
        assert sheet_1.modality is FilmModality.SHEET_HOLDER
        assert sheet_1.expected_exposures == 1

        persisted = deps.repository.load_dataset()
        seq_map = {(s.prefix, s.year): s.last_number for s in persisted.code_sequences}
        assert seq_map[("35", 2026)] == 2
        assert seq_map[("4X5", 2026)] == 2
    finally:
        deps.repository.close()


def test_analog_session_lifecycle_exposures_and_archive(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Cubre En Stock -> Cargado -> Expuesto, exposiciones, edición, anulación y archivo."""
    deps, clock = _build_deps_with_gear(tmp_sqlite_url, fixed_now_iso)
    try:
        roll = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-trix-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=2,
                planned_effective_iso=400,
                holder_label="",
                notes="",
            ),
        )

        clock.iso_value = "2026-12-29T18:05:00.000Z"
        session = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Centro histórico",
                kit_id="kit-35",
                film_roll_id=roll.id,
                frame_format_id="seed-fmt-35-ff",
                location="Centro",
                notes="Luz nublada",
            ),
        )
        assert session.status is SessionStatus.IN_PROGRESS

        after_start = deps.repository.load_dataset()
        loaded_roll = next(r for r in after_start.film_rolls if r.id == roll.id)
        assert loaded_roll.status is FilmRollStatus.LOADED
        assert loaded_roll.session_id == session.id

        # Exposición 1 hereda lente por defecto (lens-50)
        exp_1, warn_1 = add_exposure_use_case(
            deps,
            session.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=400,
                shutter_speed="1/250",
                aperture="f/8",
                exposure_compensation="0",
                filter="",
                notes="Toma 1",
            ),
        )
        assert exp_1.frame_number == 1
        assert exp_1.lens_id == "lens-50"
        assert warn_1 is False

        # Exposición 2 alcanza expected_exposures=2 -> advertencia suave sin bloquear
        exp_2, warn_2 = add_exposure_use_case(
            deps,
            session.id,
            CreateExposureInput(
                lens_id="lens-28",
                effective_iso=400,
                shutter_speed="1/125",
                aperture="f/5.6",
                exposure_compensation="+0.5",
                filter="Amarillo",
                notes="Toma 2",
            ),
        )
        assert exp_2.frame_number == 2
        assert exp_2.lens_id == "lens-28"
        assert warn_2 is True

        # Edición de exposición 1
        updated_exp_1 = update_exposure_use_case(
            deps,
            session.id,
            exp_1.id,
            UpdateExposureInput(
                lens_id="lens-28",
                effective_iso=800,
                shutter_speed="1/500",
                aperture="f/11",
                exposure_compensation="-1",
                filter="",
                notes="Toma 1 corregida",
            ),
        )
        assert updated_exp_1.effective_iso == 800
        assert updated_exp_1.lens_id == "lens-28"
        assert updated_exp_1.frame_number == 1

        # Anulación sin renumeración y siguiente toma sigue siendo frame_number=3
        annulled = annul_exposure_use_case(deps, session.id, exp_1.id)
        assert annulled.status is ExposureStatus.ANNULLED
        assert annulled.frame_number == 1

        exp_3, warn_3 = add_exposure_use_case(
            deps,
            session.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=400,
                shutter_speed="1/60",
                aperture="f/4",
                exposure_compensation="0",
                filter="",
                notes="Toma 3",
            ),
        )
        assert exp_3.frame_number == 3
        assert warn_3 is True

        # Finalización atómica: sesión Finalizada + rollo Expuesto (Por revelar)
        clock.iso_value = "2026-12-29T19:00:00.000Z"
        finished = finish_photo_session_use_case(deps, session.id)
        assert finished.status is SessionStatus.FINISHED
        assert finished.finished_at == "2026-12-29T19:00:00.000Z"

        after_finish = deps.repository.load_dataset()
        exposed_roll = next(r for r in after_finish.film_rolls if r.id == roll.id)
        assert exposed_roll.status is FilmRollStatus.EXPOSED

        # Archivo y restauración de sesión
        archived_session = set_photo_session_archive_use_case(deps, session.id, archived=True)
        assert archived_session.status is SessionStatus.ARCHIVED

        restored_session = set_photo_session_archive_use_case(deps, session.id, archived=False)
        assert restored_session.status is SessionStatus.FINISHED
    finally:
        deps.repository.close()


def test_digital_session_and_concurrent_sessions_same_body(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Valida sesión digital sin película y 2 sesiones analógicas concurrentes."""
    deps, _ = _build_deps_with_gear(tmp_sqlite_url, fixed_now_iso)
    try:
        # Sesión digital sin película
        dig_session = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Prueba digital",
                kit_id="kit-dig",
                film_roll_id=None,
                frame_format_id="seed-fmt-dig-ff",
                location="Estudio",
                notes="",
            ),
        )
        assert dig_session.film_roll_id is None
        dig_exp, warn = add_exposure_use_case(
            deps,
            dig_session.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=100,
                shutter_speed="1/200",
                aperture="f/4",
                exposure_compensation="0",
                filter="",
                notes="RAW",
            ),
        )
        assert dig_exp.lens_id == "lens-35-e"
        assert warn is False

        finished_dig = finish_photo_session_use_case(deps, dig_session.id)
        assert finished_dig.status is SessionStatus.FINISHED

        # Prohibición de vincular rollo a sesión digital
        roll_a = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-trix-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=36,
                planned_effective_iso=400,
                holder_label="",
                notes="",
            ),
        )
        roll_b = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-hp5-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=36,
                planned_effective_iso=400,
                holder_label="",
                notes="",
            ),
        )
        with pytest.raises(RollAssignmentError) as exc_info:
            start_photo_session_use_case(
                deps,
                StartPhotoSessionInput(
                    title="Digital inválida",
                    kit_id="kit-dig",
                    film_roll_id=roll_a.id,
                    frame_format_id=None,
                    location="",
                    notes="",
                ),
            )
        assert exc_info.value.code is DomainErrorCode.DIGITAL_FILM_FORBIDDEN

        # 2 sesiones En curso simultáneas con el mismo cuerpo (body-f3)
        s1 = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Rollo A en F3",
                kit_id="kit-35",
                film_roll_id=roll_a.id,
                frame_format_id="seed-fmt-35-ff",
                location="",
                notes="",
            ),
        )
        s2 = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Rollo B en F3",
                kit_id="kit-35",
                film_roll_id=roll_b.id,
                frame_format_id="seed-fmt-35-ff",
                location="",
                notes="",
            ),
        )
        assert s1.status is SessionStatus.IN_PROGRESS
        assert s2.status is SessionStatus.IN_PROGRESS
        assert s1.body_id == s2.body_id == "body-f3"
    finally:
        deps.repository.close()


def test_large_format_hard_cap_and_replace_after_annul(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """En placa 4x5 solo admite 1 exposición activa; permite otra tras anular la anterior."""
    deps, _ = _build_deps_with_gear(tmp_sqlite_url, fixed_now_iso)
    try:
        sheet = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-fp4-125",
                format_id="seed-fmt-lf-4x5",
                expected_exposures=1,
                planned_effective_iso=125,
                holder_label="Chasis 2A",
                notes="",
            ),
        )
        session = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Bodegón 4x5",
                kit_id="kit-4x5",
                film_roll_id=sheet.id,
                frame_format_id="seed-fmt-lf-4x5",
                location="Estudio",
                notes="",
            ),
        )
        exp_1, _ = add_exposure_use_case(
            deps,
            session.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=125,
                shutter_speed="1s",
                aperture="f/22",
                exposure_compensation="0",
                filter="",
                notes="Primera placa",
            ),
        )

        # Segunda exposición activa bloqueada (INV-03)
        with pytest.raises(ExposureRuleError) as exc_info:
            add_exposure_use_case(
                deps,
                session.id,
                CreateExposureInput(
                    lens_id=None,
                    effective_iso=125,
                    shutter_speed="2s",
                    aperture="f/32",
                    exposure_compensation="0",
                    filter="",
                    notes="No permitida",
                ),
            )
        assert exc_info.value.code is DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED

        # Anular la primera habilita la segunda (frame_number=2)
        annul_exposure_use_case(deps, session.id, exp_1.id)
        exp_2, _ = add_exposure_use_case(
            deps,
            session.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=125,
                shutter_speed="2s",
                aperture="f/32",
                exposure_compensation="0",
                filter="",
                notes="Reemplazo tras anular",
            ),
        )
        assert exp_2.frame_number == 2
        assert exp_2.status is ExposureStatus.ACTIVE
    finally:
        deps.repository.close()


def test_archive_film_roll_irreversible_and_cross_session_exposure_not_found(
    tmp_sqlite_url: str,
    fixed_now_iso: str,
) -> None:
    """Verifica archivo irreversible de rollo y aislamiento por session_id en exposiciones."""
    deps, _ = _build_deps_with_gear(tmp_sqlite_url, fixed_now_iso)
    try:
        stock_roll = create_film_roll_use_case(
            deps,
            FilmRollInput(
                film_stock_id="seed-stock-trix-400",
                format_id="seed-fmt-35-ff",
                expected_exposures=36,
                planned_effective_iso=400,
                holder_label="",
                notes="",
            ),
        )
        archived = archive_film_roll_use_case(deps, stock_roll.id, reason="Velo accidental")
        assert archived.status is FilmRollStatus.ARCHIVED
        assert archived.archive_reason == "Velo accidental"

        with pytest.raises(InvalidStateTransitionError):
            archive_film_roll_use_case(deps, stock_roll.id, reason="Otro motivo")

        # Verificar que update/annul validan pertenencia a session_id
        s1 = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Sesión 1",
                kit_id="kit-dig",
                film_roll_id=None,
                frame_format_id="seed-fmt-dig-ff",
                location="",
                notes="",
            ),
        )
        s2 = start_photo_session_use_case(
            deps,
            StartPhotoSessionInput(
                title="Sesión 2",
                kit_id="kit-dig",
                film_roll_id=None,
                frame_format_id="seed-fmt-dig-ff",
                location="",
                notes="",
            ),
        )
        exp_s1, _ = add_exposure_use_case(
            deps,
            s1.id,
            CreateExposureInput(
                lens_id=None,
                effective_iso=100,
                shutter_speed="1/125",
                aperture="f/4",
                exposure_compensation="0",
                filter="",
                notes="",
            ),
        )
        with pytest.raises(EntityNotFoundError):
            update_exposure_use_case(
                deps,
                s2.id,
                exp_s1.id,
                UpdateExposureInput(
                    lens_id="lens-35-e",
                    effective_iso=200,
                    shutter_speed="1/250",
                    aperture="f/5.6",
                    exposure_compensation="0",
                    filter="",
                    notes="",
                ),
            )
        with pytest.raises(EntityNotFoundError):
            annul_exposure_use_case(deps, s2.id, exp_s1.id)
    finally:
        deps.repository.close()
