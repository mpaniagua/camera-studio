"""Pruebas unitarias para las reglas de sesiones fotográficas y exposiciones.

See: REQ-025..REQ-033 (AC-026.1..AC-033.1, AC-022.1), INV-02..INV-07
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from camera_studio.domain.errors import (
    DomainErrorCode,
    EntityNotFoundError,
    ExposureRuleError,
    InvalidStateTransitionError,
    RollAssignmentError,
    ValidationError,
)
from camera_studio.domain.session_rules import (
    CreateExposureInput,
    StartPhotoSessionInput,
    UpdateExposureInput,
    annul_exposure,
    create_exposure,
    finish_photo_session,
    set_photo_session_archive_state,
    start_photo_session,
    update_exposure,
)
from camera_studio.domain.types import (
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraType,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FixedLensSpec,
    FormatCategory,
    Kit,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

NOW = "2026-12-29T12:00:00.000Z"
LATER = "2026-12-29T15:30:00.000Z"
EVEN_LATER = "2026-12-30T10:00:00.000Z"


def _make_format(
    fmt_id: str,
    name: str,
    category: FormatCategory,
    code_prefix: str | None = None,
    standard_capacity: int | None = None,
) -> NegativeFormat:
    return NegativeFormat(
        id=fmt_id,
        name=name,
        category=category,
        code_prefix=code_prefix,
        dimensions="",
        standard_capacity=standard_capacity,
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_body(
    body_id: str,
    brand: str,
    model: str,
    technology: BodyTechnology,
    compatible_format_ids: tuple[str, ...],
    *,
    interchangeable_lens: bool = True,
    mount_id: str | None = "mnt-nikon-f",
    fixed_lens: FixedLensSpec | None = None,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> CameraBody:
    return CameraBody(
        id=body_id,
        brand=brand,
        model=model,
        nickname="",
        serial_number="",
        camera_type=(
            CameraType.SLR if technology is BodyTechnology.ANALOG else CameraType.MIRRORLESS
        ),
        technology=technology,
        compatible_format_ids=compatible_format_ids,
        interchangeable_lens=interchangeable_lens,
        mount_id=mount_id if interchangeable_lens else None,
        fixed_lens=None if interchangeable_lens else fixed_lens,
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_kit(
    kit_id: str,
    name: str,
    body_id: str,
    *,
    default_lens_id: str | None = "lens-50",
    additional_lens_ids: tuple[str, ...] = ("lens-28",),
    status: RecordStatus = RecordStatus.ACTIVE,
) -> Kit:
    return Kit(
        id=kit_id,
        name=name,
        body_id=body_id,
        default_lens_id=default_lens_id,
        additional_lens_ids=additional_lens_ids,
        accessory_ids=(),
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_roll(
    roll_id: str,
    code: str,
    format_id: str,
    category: AnalogFormatCategory,
    modality: FilmModality = FilmModality.ROLL,
    expected_exposures: int = 36,
    status: FilmRollStatus = FilmRollStatus.IN_STOCK,
    session_id: str | None = None,
) -> FilmRoll:
    return FilmRoll(
        id=roll_id,
        code=code,
        film_stock_id="stock-trix",
        format_id=format_id,
        format_category=category,
        modality=modality,
        expected_exposures=expected_exposures,
        planned_effective_iso=400,
        holder_label="",
        status=status,
        session_id=session_id,
        dev_session_id=None,
        archive_reason="",
        notes="",
        created_at=NOW,
        updated_at=NOW,
    )


def _make_exposure(
    exposure_id: str,
    session_id: str,
    frame_number: int,
    *,
    lens_id: str | None = "lens-50",
    status: ExposureStatus = ExposureStatus.ACTIVE,
) -> Exposure:
    return Exposure(
        id=exposure_id,
        session_id=session_id,
        frame_number=frame_number,
        taken_at=NOW,
        lens_id=lens_id,
        effective_iso=400,
        shutter_speed="1/250",
        aperture="f/5.6",
        exposure_compensation="",
        filter="",
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


FMT_35 = _make_format("fmt-35", "35mm Full Frame", FormatCategory.MM35, "35", 36)
FMT_35_HALF = _make_format("fmt-35-half", "35mm Half-Frame", FormatCategory.MM35, "35", 72)
FMT_120_6X6 = _make_format("fmt-120-66", "120 6×6", FormatCategory.MEDIUM_120, "120", 12)
FMT_4X5 = _make_format("fmt-4x5", 'Gran Formato 4×5"', FormatCategory.LARGE_FORMAT, "4X5", 1)
FMT_DIGI_APSC = _make_format("fmt-digi-apsc", "Digital APS-C", FormatCategory.DIGITAL)
ALL_FORMATS = (FMT_35, FMT_35_HALF, FMT_120_6X6, FMT_4X5, FMT_DIGI_APSC)

BODY_FM2N = _make_body("body-fm2n", "Nikon", "FM2n", BodyTechnology.ANALOG, ("fmt-35",))
BODY_MULTI_35 = _make_body(
    "body-multi",
    "Olympus",
    "Pen",
    BodyTechnology.ANALOG,
    ("fmt-35", "fmt-35-half"),
)
BODY_HASSEL = _make_body(
    "body-hassel",
    "Hasselblad",
    "500C/M",
    BodyTechnology.ANALOG,
    ("fmt-120-66",),
    mount_id="mnt-hassel",
)
BODY_4X5 = _make_body(
    "body-4x5",
    "Intrepid",
    "4x5",
    BodyTechnology.ANALOG,
    ("fmt-4x5",),
    mount_id="mnt-copal",
)
BODY_XA = _make_body(
    "body-xa",
    "Olympus",
    "XA",
    BodyTechnology.ANALOG,
    ("fmt-35",),
    interchangeable_lens=False,
    fixed_lens=FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8),
)
BODY_XT5 = _make_body(
    "body-xt5",
    "Fujifilm",
    "X-T5",
    BodyTechnology.DIGITAL,
    ("fmt-digi-apsc",),
    mount_id="mnt-fx",
)
ALL_BODIES = (BODY_FM2N, BODY_MULTI_35, BODY_HASSEL, BODY_4X5, BODY_XA, BODY_XT5)

KIT_STREET = _make_kit("kit-street", "Calle 35mm", BODY_FM2N.id)
KIT_MULTI = _make_kit("kit-multi", "Multi 35mm", BODY_MULTI_35.id, additional_lens_ids=())
KIT_HASSEL = _make_kit(
    "kit-hassel",
    "Hasselblad 6x6",
    BODY_HASSEL.id,
    default_lens_id="lens-80",
    additional_lens_ids=(),
)
KIT_4X5 = _make_kit(
    "kit-4x5",
    "Campo 4x5",
    BODY_4X5.id,
    default_lens_id="lens-150",
    additional_lens_ids=(),
)
KIT_XA = _make_kit(
    "kit-xa",
    "Bolsillo XA",
    BODY_XA.id,
    default_lens_id=None,
    additional_lens_ids=(),
)
KIT_DIGITAL = _make_kit(
    "kit-digi",
    "Digital Calle",
    BODY_XT5.id,
    default_lens_id="lens-23",
    additional_lens_ids=(),
)
ALL_KITS = (KIT_STREET, KIT_MULTI, KIT_HASSEL, KIT_4X5, KIT_XA, KIT_DIGITAL)


class TestStartPhotoSession:
    """Pruebas de inicio de sesión analógica y digital."""

    def test_analog_session_loads_roll_atomically_ac_026_1(self) -> None:
        """AC-026.1: Inicia sesión analógica 120 y pasa el rollo a Cargado."""
        roll = _make_roll(
            "roll-120",
            "120-2026-001",
            FMT_120_6X6.id,
            AnalogFormatCategory.MEDIUM_120,
            expected_exposures=12,
        )
        session, updated_roll = start_photo_session(
            "sess-1",
            StartPhotoSessionInput(
                title="  Retrato estudio  ",
                kit_id=KIT_HASSEL.id,
                film_roll_id=roll.id,
                frame_format_id=None,
                location="  Estudio  ",
                notes="  Luz ventana  ",
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (roll,),
            NOW,
        )

        assert session.title == "Retrato estudio"
        assert session.type is BodyTechnology.ANALOG
        assert session.status is SessionStatus.IN_PROGRESS
        assert session.film_roll_id == roll.id
        assert session.frame_format_id == FMT_120_6X6.id
        assert session.location == "Estudio"
        assert session.notes == "Luz ventana"
        assert session.started_at == NOW
        assert session.finished_at is None
        assert updated_roll is not None
        assert updated_roll.status is FilmRollStatus.LOADED
        assert updated_roll.session_id == session.id
        assert updated_roll.expected_exposures == 12
        assert updated_roll.updated_at == NOW

    def test_analog_session_rejects_incompatible_format_ac_026_2(self) -> None:
        """AC-026.2: Rechaza cargar rollo 120 en un kit de cuerpo 35mm."""
        roll_120 = _make_roll(
            "roll-120",
            "120-2026-001",
            FMT_120_6X6.id,
            AnalogFormatCategory.MEDIUM_120,
            expected_exposures=12,
        )
        with pytest.raises(ValidationError):
            start_photo_session(
                "sess-bad",
                StartPhotoSessionInput(
                    title="Incompatible",
                    kit_id=KIT_STREET.id,
                    film_roll_id=roll_120.id,
                    frame_format_id=None,
                    location="",
                    notes="",
                ),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (roll_120,),
                NOW,
            )

    def test_analog_session_rejects_already_loaded_roll_ac_022_1(self) -> None:
        """AC-022.1: Rechaza asignar un rollo ya Cargado en otra sesión."""
        loaded_roll = _make_roll(
            "roll-35",
            "35-2026-002",
            FMT_35.id,
            AnalogFormatCategory.MM35,
            status=FilmRollStatus.LOADED,
            session_id="sess-a",
        )
        with pytest.raises(RollAssignmentError) as exc_info:
            start_photo_session(
                "sess-b",
                StartPhotoSessionInput(
                    title="Sesión B",
                    kit_id=KIT_STREET.id,
                    film_roll_id=loaded_roll.id,
                    frame_format_id=FMT_35.id,
                    location="",
                    notes="",
                ),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (loaded_roll,),
                NOW,
            )
        assert exc_info.value.code is DomainErrorCode.ROLL_ALREADY_ASSIGNED

    def test_digital_session_creates_without_film_roll_ac_027_1(self) -> None:
        """AC-027.1: Sesión digital inicia sin rollo/placa (INV-06)."""
        session, updated_roll = start_photo_session(
            "sess-digi",
            StartPhotoSessionInput(
                title="Paseo digital",
                kit_id=KIT_DIGITAL.id,
                film_roll_id=None,
                frame_format_id=FMT_DIGI_APSC.id,
                location="Centro",
                notes="",
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (),
            NOW,
        )
        assert session.type is BodyTechnology.DIGITAL
        assert session.film_roll_id is None
        assert session.frame_format_id == FMT_DIGI_APSC.id
        assert session.status is SessionStatus.IN_PROGRESS
        assert updated_roll is None

    def test_digital_session_rejects_film_roll_ac_027_2(self) -> None:
        """AC-027.2: Sesión digital rechaza vincular película."""
        roll_35 = _make_roll(
            "roll-35",
            "35-2026-001",
            FMT_35.id,
            AnalogFormatCategory.MM35,
        )
        with pytest.raises(RollAssignmentError) as exc_info:
            start_photo_session(
                "sess-digi-bad",
                StartPhotoSessionInput(
                    title="No válido",
                    kit_id=KIT_DIGITAL.id,
                    film_roll_id=roll_35.id,
                    frame_format_id=None,
                    location="",
                    notes="",
                ),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (roll_35,),
                NOW,
            )
        assert exc_info.value.code is DomainErrorCode.DIGITAL_FILM_FORBIDDEN

    def test_multiple_concurrent_sessions_same_body_ac_028_1(self) -> None:
        """AC-028.1: Permite dos sesiones analógicas simultáneas con el mismo cuerpo/kit."""
        roll_1 = _make_roll(
            "roll-1",
            "120-2026-001",
            FMT_120_6X6.id,
            AnalogFormatCategory.MEDIUM_120,
            expected_exposures=12,
        )
        roll_2 = _make_roll(
            "roll-2",
            "120-2026-002",
            FMT_120_6X6.id,
            AnalogFormatCategory.MEDIUM_120,
            expected_exposures=12,
        )
        sess_1, loaded_1 = start_photo_session(
            "sess-1",
            StartPhotoSessionInput(
                title="Respaldo A12 #1",
                kit_id=KIT_HASSEL.id,
                film_roll_id=roll_1.id,
                frame_format_id=FMT_120_6X6.id,
                location="",
                notes="",
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (roll_1, roll_2),
            NOW,
        )
        assert loaded_1 is not None
        sess_2, loaded_2 = start_photo_session(
            "sess-2",
            StartPhotoSessionInput(
                title="Respaldo A12 #2",
                kit_id=KIT_HASSEL.id,
                film_roll_id=roll_2.id,
                frame_format_id=FMT_120_6X6.id,
                location="",
                notes="",
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (loaded_1, roll_2),
            LATER,
        )
        assert loaded_2 is not None
        assert sess_1.status is SessionStatus.IN_PROGRESS
        assert sess_2.status is SessionStatus.IN_PROGRESS
        assert loaded_1.session_id == sess_1.id
        assert loaded_2.session_id == sess_2.id

    def test_analog_session_requires_format_when_body_has_multiple_compatible(self) -> None:
        """Exige frame_format_id si el cuerpo tiene varios formatos compatibles."""
        roll_35 = _make_roll("roll-35", "35-2026-001", FMT_35.id, AnalogFormatCategory.MM35)
        with pytest.raises(ValidationError):
            start_photo_session(
                "sess-multi",
                StartPhotoSessionInput(
                    title="Multi",
                    kit_id=KIT_MULTI.id,
                    film_roll_id=roll_35.id,
                    frame_format_id=None,
                    location="",
                    notes="",
                ),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (roll_35,),
                NOW,
            )

    def test_analog_session_override_expected_exposures_and_sheet_forces_one(self) -> None:
        """Permite sobrescribir exposiciones en Rollo y fuerza 1 en Placa/Chasis."""
        roll_35 = _make_roll(
            "roll-35",
            "35-2026-001",
            FMT_35.id,
            AnalogFormatCategory.MM35,
            expected_exposures=36,
        )
        _, updated_roll = start_photo_session(
            "sess-r",
            StartPhotoSessionInput(
                title="Rollo 24",
                kit_id=KIT_STREET.id,
                film_roll_id=roll_35.id,
                frame_format_id=None,
                location="",
                notes="",
                override_expected_exposures=24,
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (roll_35,),
            NOW,
        )
        assert updated_roll is not None
        assert updated_roll.expected_exposures == 24

        sheet = _make_roll(
            "sheet-1",
            "4X5-2026-001",
            FMT_4X5.id,
            AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
            expected_exposures=1,
        )
        _, updated_sheet = start_photo_session(
            "sess-s",
            StartPhotoSessionInput(
                title="Placa 4x5",
                kit_id=KIT_4X5.id,
                film_roll_id=sheet.id,
                frame_format_id=FMT_4X5.id,
                location="",
                notes="",
                override_expected_exposures=10,
            ),
            ALL_KITS,
            ALL_BODIES,
            ALL_FORMATS,
            (sheet,),
            NOW,
        )
        assert updated_sheet is not None
        assert updated_sheet.expected_exposures == 1

    def test_start_session_validation_and_not_found_errors(self) -> None:
        """Valida título vacío, kit inexistente y kit archivado."""
        with pytest.raises(ValidationError):
            start_photo_session(
                "s1",
                StartPhotoSessionInput("   ", KIT_DIGITAL.id, None, None, "", ""),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (),
                NOW,
            )

        with pytest.raises(EntityNotFoundError):
            start_photo_session(
                "s2",
                StartPhotoSessionInput("T", "kit-missing", None, None, "", ""),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (),
                NOW,
            )

        archived_kit = replace(KIT_DIGITAL, status=RecordStatus.ARCHIVED)
        with pytest.raises(ValidationError):
            start_photo_session(
                "s3",
                StartPhotoSessionInput("T", archived_kit.id, None, None, "", ""),
                (archived_kit,),
                ALL_BODIES,
                ALL_FORMATS,
                (),
                NOW,
            )

        with pytest.raises(ValidationError):
            start_photo_session(
                "s4",
                StartPhotoSessionInput("Analógica sin rollo", KIT_STREET.id, None, None, "", ""),
                ALL_KITS,
                ALL_BODIES,
                ALL_FORMATS,
                (),
                NOW,
            )


class TestFinishAndArchivePhotoSession:
    """Pruebas de cierre y archivo/reactivación de sesiones."""

    def test_finish_analog_session_transitions_roll_to_exposed_ac_032_1_and_032_2(self) -> None:
        """AC-032.1 / AC-032.2: Finaliza sesión (incluso con 0 fotos) y expone el rollo."""
        roll = _make_roll(
            "roll-1",
            "35-2026-001",
            FMT_35.id,
            AnalogFormatCategory.MM35,
            status=FilmRollStatus.LOADED,
            session_id="sess-1",
        )
        session = PhotoSession(
            id="sess-1",
            title="Vacía",
            type=BodyTechnology.ANALOG,
            kit_id=KIT_STREET.id,
            body_id=BODY_FM2N.id,
            film_roll_id=roll.id,
            frame_format_id=FMT_35.id,
            location="",
            notes="",
            status=SessionStatus.IN_PROGRESS,
            started_at=NOW,
            finished_at=None,
            created_at=NOW,
            updated_at=NOW,
        )
        finished, exposed_roll = finish_photo_session(session, roll, LATER)
        assert finished.status is SessionStatus.FINISHED
        assert finished.finished_at == LATER
        assert finished.updated_at == LATER
        assert exposed_roll is not None
        assert exposed_roll.status is FilmRollStatus.EXPOSED
        assert exposed_roll.updated_at == LATER

    def test_finish_digital_session_returns_none_roll(self) -> None:
        """Finalizar sesión digital no afecta ningún rollo."""
        session = PhotoSession(
            id="sess-d",
            title="Digital",
            type=BodyTechnology.DIGITAL,
            kit_id=KIT_DIGITAL.id,
            body_id=BODY_XT5.id,
            film_roll_id=None,
            frame_format_id=FMT_DIGI_APSC.id,
            location="",
            notes="",
            status=SessionStatus.IN_PROGRESS,
            started_at=NOW,
            finished_at=None,
            created_at=NOW,
            updated_at=NOW,
        )
        finished, roll = finish_photo_session(session, None, LATER)
        assert finished.status is SessionStatus.FINISHED
        assert roll is None

    def test_finish_non_in_progress_session_rejected(self) -> None:
        """No permite finalizar una sesión que ya no está En curso."""
        finished = PhotoSession(
            id="sess-f",
            title="Ya cerrada",
            type=BodyTechnology.DIGITAL,
            kit_id=KIT_DIGITAL.id,
            body_id=BODY_XT5.id,
            film_roll_id=None,
            frame_format_id=FMT_DIGI_APSC.id,
            location="",
            notes="",
            status=SessionStatus.FINISHED,
            started_at=NOW,
            finished_at=LATER,
            created_at=NOW,
            updated_at=LATER,
        )
        with pytest.raises(InvalidStateTransitionError):
            finish_photo_session(finished, None, EVEN_LATER)

    def test_archive_and_unarchive_photo_session_ac_033_1(self) -> None:
        """AC-033.1: Archiva sesión Finalizada y permite reactivarla; rechaza En curso."""
        in_progress = PhotoSession(
            id="sess-1",
            title="Activa",
            type=BodyTechnology.DIGITAL,
            kit_id=KIT_DIGITAL.id,
            body_id=BODY_XT5.id,
            film_roll_id=None,
            frame_format_id=None,
            location="",
            notes="",
            status=SessionStatus.IN_PROGRESS,
            started_at=NOW,
            finished_at=None,
            created_at=NOW,
            updated_at=NOW,
        )
        with pytest.raises(InvalidStateTransitionError):
            set_photo_session_archive_state(in_progress, True, LATER)

        finished = replace(in_progress, status=SessionStatus.FINISHED, finished_at=LATER)
        archived = set_photo_session_archive_state(finished, True, EVEN_LATER)
        assert archived.status is SessionStatus.ARCHIVED
        assert archived.updated_at == EVEN_LATER

        with pytest.raises(InvalidStateTransitionError):
            set_photo_session_archive_state(archived, True, EVEN_LATER)

        restored = set_photo_session_archive_state(archived, False, EVEN_LATER)
        assert restored.status is SessionStatus.FINISHED

        with pytest.raises(InvalidStateTransitionError):
            set_photo_session_archive_state(restored, False, EVEN_LATER)


class TestExposureRules:
    """Pruebas de creación, edición y anulación de exposiciones."""

    def _active_session(
        self,
        session_id: str = "sess-1",
        kit: Kit = KIT_STREET,
        body: CameraBody = BODY_FM2N,
        roll_id: str | None = "roll-1",
        frame_format_id: str | None = FMT_35.id,
    ) -> PhotoSession:
        return PhotoSession(
            id=session_id,
            title="Calle",
            type=body.technology,
            kit_id=kit.id,
            body_id=body.id,
            film_roll_id=roll_id,
            frame_format_id=frame_format_id,
            location="",
            notes="",
            status=SessionStatus.IN_PROGRESS,
            started_at=NOW,
            finished_at=None,
            created_at=NOW,
            updated_at=NOW,
        )

    def test_create_exposure_inherits_default_lens_ac_029_1(self) -> None:
        """AC-029.1: Hereda automáticamente el lente por defecto del kit."""
        session = self._active_session()
        roll = _make_roll("roll-1", "35-2026-001", FMT_35.id, AnalogFormatCategory.MM35)
        exp, warning = create_exposure(
            "exp-1",
            session,
            CreateExposureInput(
                lens_id=None,
                effective_iso=400,
                shutter_speed="1/250",
                aperture="f/5.6",
                exposure_compensation="",
                filter="",
                notes="",
            ),
            KIT_STREET,
            BODY_FM2N,
            roll,
            (),
            LATER,
        )
        assert exp.frame_number == 1
        assert exp.lens_id == "lens-50"
        assert exp.effective_iso == 400
        assert exp.status is ExposureStatus.ACTIVE
        assert exp.taken_at == LATER
        assert warning is False

    def test_create_exposure_fixed_lens_body_ac_029_2(self) -> None:
        """AC-029.2: Cuerpo de lente fijo permite campos opcionales vacíos y lens_id=None."""
        session = self._active_session(kit=KIT_XA, body=BODY_XA)
        roll = _make_roll("roll-1", "35-2026-001", FMT_35.id, AnalogFormatCategory.MM35)
        exp, _ = create_exposure(
            "exp-1",
            session,
            CreateExposureInput(
                lens_id=None,
                effective_iso=400,
                shutter_speed="",
                aperture="",
                exposure_compensation="",
                filter="",
                notes="Retrato ventana",
            ),
            KIT_XA,
            BODY_XA,
            roll,
            (),
            LATER,
        )
        assert exp.lens_id is None
        assert exp.notes == "Retrato ventana"

        with pytest.raises(ExposureRuleError) as exc_info:
            create_exposure(
                "exp-2",
                session,
                CreateExposureInput(
                    lens_id="lens-50",
                    effective_iso=400,
                    shutter_speed="",
                    aperture="",
                    exposure_compensation="",
                    filter="",
                    notes="",
                ),
                KIT_XA,
                BODY_XA,
                roll,
                (exp,),
                LATER,
            )
        assert exc_info.value.code is DomainErrorCode.LENS_NOT_IN_KIT

    def test_create_exposure_rejects_lens_not_in_kit_ac_030_1(self) -> None:
        """AC-030.1: Rechaza lentes externos que no pertenecen al kit (INV-05)."""
        session = self._active_session()
        roll = _make_roll("roll-1", "35-2026-001", FMT_35.id, AnalogFormatCategory.MM35)
        with pytest.raises(ExposureRuleError) as exc_info:
            create_exposure(
                "exp-1",
                session,
                CreateExposureInput(
                    lens_id="lens-135",
                    effective_iso=400,
                    shutter_speed="1/125",
                    aperture="f/4",
                    exposure_compensation="",
                    filter="",
                    notes="",
                ),
                KIT_STREET,
                BODY_FM2N,
                roll,
                (),
                LATER,
            )
        assert exc_info.value.code is DomainErrorCode.LENS_NOT_IN_KIT

    def test_sheet_holder_limits_one_active_exposure_ac_030_2_and_031_2(self) -> None:
        """AC-030.2 / AC-031.2: Placa 4×5 bloquea 2ª activa, pero permite reemplazo tras anular."""
        session = self._active_session(
            kit=KIT_4X5,
            body=BODY_4X5,
            roll_id="sheet-1",
            frame_format_id=FMT_4X5.id,
        )
        sheet = _make_roll(
            "sheet-1",
            "4X5-2026-001",
            FMT_4X5.id,
            AnalogFormatCategory.LARGE_FORMAT,
            modality=FilmModality.SHEET_HOLDER,
            expected_exposures=1,
            status=FilmRollStatus.LOADED,
            session_id=session.id,
        )
        exp_1, warning_1 = create_exposure(
            "exp-1",
            session,
            CreateExposureInput("lens-150", 125, "1/15", "f/16", "", "", ""),
            KIT_4X5,
            BODY_4X5,
            sheet,
            (),
            NOW,
        )
        assert warning_1 is False

        with pytest.raises(ExposureRuleError) as exc_info:
            create_exposure(
                "exp-2",
                session,
                CreateExposureInput("lens-150", 125, "1/15", "f/16", "", "", ""),
                KIT_4X5,
                BODY_4X5,
                sheet,
                (exp_1,),
                LATER,
            )
        assert exc_info.value.code is DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED

        annulled_1 = annul_exposure(exp_1, LATER)
        assert annulled_1.status is ExposureStatus.ANNULLED

        exp_2, _ = create_exposure(
            "exp-2",
            session,
            CreateExposureInput("lens-150", 125, "1/8", "f/22", "", "", "Reemplazo"),
            KIT_4X5,
            BODY_4X5,
            sheet,
            (annulled_1,),
            EVEN_LATER,
        )
        assert exp_2.frame_number == 2
        assert exp_2.status is ExposureStatus.ACTIVE

    def test_roll_warns_at_or_above_expected_without_blocking_ac_030_3(self) -> None:
        """AC-030.3: Advierte al alcanzar/superar expected_exposures sin bloquear."""
        session = self._active_session()
        roll = _make_roll(
            "roll-1",
            "35-2026-001",
            FMT_35.id,
            AnalogFormatCategory.MM35,
            expected_exposures=36,
        )
        existing = tuple(
            _make_exposure(f"exp-{i}", session.id, i) for i in range(1, 36)
        )
        exp_36, warning_36 = create_exposure(
            "exp-36",
            session,
            CreateExposureInput(None, 400, "1/500", "f/8", "", "", ""),
            KIT_STREET,
            BODY_FM2N,
            roll,
            existing,
            LATER,
        )
        assert exp_36.frame_number == 36
        assert warning_36 is True

        exp_37, warning_37 = create_exposure(
            "exp-37",
            session,
            CreateExposureInput(None, 400, "1/500", "f/8", "", "", "Extra"),
            KIT_STREET,
            BODY_FM2N,
            roll,
            (*existing, exp_36),
            EVEN_LATER,
        )
        assert exp_37.frame_number == 37
        assert warning_37 is True

    def test_annul_exposure_preserves_frame_numbering_ac_031_1(self) -> None:
        """AC-031.1: Anular el fotograma #2 no renumera #3 ni el siguiente #4."""
        session = self._active_session()
        roll = _make_roll("roll-1", "35-2026-001", FMT_35.id, AnalogFormatCategory.MM35)
        e1 = _make_exposure("exp-1", session.id, 1)
        e2 = _make_exposure("exp-2", session.id, 2)
        e3 = _make_exposure("exp-3", session.id, 3)

        annulled_e2 = annul_exposure(e2, LATER)
        assert annulled_e2.frame_number == 2
        assert annulled_e2.status is ExposureStatus.ANNULLED

        with pytest.raises(InvalidStateTransitionError):
            annul_exposure(annulled_e2, EVEN_LATER)

        e4, _ = create_exposure(
            "exp-4",
            session,
            CreateExposureInput(None, 400, "1/125", "f/4", "", "", ""),
            KIT_STREET,
            BODY_FM2N,
            roll,
            (e1, annulled_e2, e3),
            EVEN_LATER,
        )
        assert e4.frame_number == 4

    def test_update_exposure_preserves_frame_number_and_status(self) -> None:
        """update_exposure valida lente/ISO y conserva frame_number y status."""
        e1 = _make_exposure("exp-1", "sess-1", 1, lens_id="lens-50")
        updated = update_exposure(
            e1,
            UpdateExposureInput(
                lens_id="lens-28",
                effective_iso=800,
                shutter_speed="  1/500  ",
                aperture="  f/8  ",
                exposure_compensation="+1",
                filter="Amarillo",
                notes="  Editada  ",
            ),
            KIT_STREET,
            BODY_FM2N,
            LATER,
        )
        assert updated.frame_number == 1
        assert updated.status is ExposureStatus.ACTIVE
        assert updated.lens_id == "lens-28"
        assert updated.effective_iso == 800
        assert updated.shutter_speed == "1/500"
        assert updated.aperture == "f/8"
        assert updated.notes == "Editada"
        assert updated.updated_at == LATER

        with pytest.raises(ExposureRuleError):
            update_exposure(
                e1,
                UpdateExposureInput("lens-999", 400, "", "", "", "", ""),
                KIT_STREET,
                BODY_FM2N,
                LATER,
            )

        with pytest.raises(ValidationError):
            update_exposure(
                e1,
                UpdateExposureInput("lens-50", 0, "", "", "", "", ""),
                KIT_STREET,
                BODY_FM2N,
                LATER,
            )

    def test_create_exposure_rejected_on_finished_session(self) -> None:
        """No permite crear exposiciones en sesiones finalizadas o archivadas."""
        finished = replace(self._active_session(), status=SessionStatus.FINISHED, finished_at=LATER)
        with pytest.raises(InvalidStateTransitionError):
            create_exposure(
                "exp-bad",
                finished,
                CreateExposureInput(None, 400, "", "", "", "", ""),
                KIT_STREET,
                BODY_FM2N,
                None,
                (),
                EVEN_LATER,
            )
