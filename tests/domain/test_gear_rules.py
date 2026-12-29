"""Pruebas unitarias para reglas de dominio de equipo propio (TASK-10).

See: REQ-008, REQ-009, REQ-010, REQ-011, REQ-012, REQ-013,
    AC-008.1, AC-008.2, AC-009.1, AC-009.2, AC-010.1, AC-010.2, AC-010.3,
    AC-011.1, AC-011.2, AC-012.1, AC-013.1
"""

from __future__ import annotations

import pytest

from camera_studio.domain.errors import (
    EntityNotFoundError,
    StructuralEditLockedError,
    ValidationError,
)
from camera_studio.domain.gear_rules import (
    AccessoryInput,
    CameraBodyInput,
    LensInput,
    create_accessory,
    create_camera_body,
    create_lens,
    is_body_structurally_locked,
    is_lens_structurally_locked,
    update_accessory,
    update_camera_body,
    update_lens,
)
from camera_studio.domain.types import (
    AccessoryType,
    BodyTechnology,
    CameraBody,
    CameraType,
    Exposure,
    ExposureStatus,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    Kit,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

NOW = "2026-12-29T12:00:00.000Z"
LATER = "2026-12-29T13:00:00.000Z"


def _make_format(
    fmt_id: str,
    name: str,
    category: FormatCategory,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> NegativeFormat:
    prefix = None if category == FormatCategory.DIGITAL else "35"
    return NegativeFormat(
        id=fmt_id,
        name=name,
        category=category,
        code_prefix=prefix,
        dimensions="24x36 mm",
        standard_capacity=36 if category == FormatCategory.MM35 else None,
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_mount(
    mount_id: str,
    name: str,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> LensMount:
    return LensMount(
        id=mount_id,
        name=name,
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_acc_type(
    type_id: str,
    name: str,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> AccessoryType:
    return AccessoryType(
        id=type_id,
        name=name,
        description="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_kit(
    kit_id: str,
    body_id: str,
    default_lens_id: str | None = None,
    additional_lens_ids: tuple[str, ...] = (),
) -> Kit:
    return Kit(
        id=kit_id,
        name="Kit prueba",
        body_id=body_id,
        default_lens_id=default_lens_id,
        additional_lens_ids=additional_lens_ids,
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_session(session_id: str, body_id: str, kit_id: str) -> PhotoSession:
    return PhotoSession(
        id=session_id,
        title="Sesión",
        type=BodyTechnology.ANALOG,
        kit_id=kit_id,
        body_id=body_id,
        film_roll_id="roll-1",
        frame_format_id="fmt-35",
        location="",
        notes="",
        status=SessionStatus.IN_PROGRESS,
        started_at=NOW,
        finished_at=None,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_exposure(exp_id: str, session_id: str, lens_id: str | None) -> Exposure:
    return Exposure(
        id=exp_id,
        session_id=session_id,
        frame_number=1,
        taken_at=NOW,
        lens_id=lens_id,
        effective_iso=400,
        shutter_speed="1/250",
        aperture="f/5.6",
        exposure_compensation="",
        filter="",
        notes="",
        status=ExposureStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )


def _fixtures() -> tuple[
    tuple[NegativeFormat, ...],
    tuple[LensMount, ...],
    tuple[AccessoryType, ...],
]:
    formats = (
        _make_format("fmt-35", "35mm Full Frame", FormatCategory.MM35),
        _make_format("fmt-120", "120 6x6", FormatCategory.MEDIUM_120),
        _make_format("fmt-lf", "Gran Formato 4x5", FormatCategory.LARGE_FORMAT),
        _make_format("fmt-dig", "Digital APS-C", FormatCategory.DIGITAL),
        _make_format("fmt-35-arch", "35mm Archivado", FormatCategory.MM35, RecordStatus.ARCHIVED),
    )
    mounts = (
        _make_mount("mnt-nikon-f", "Nikon F"),
        _make_mount("mnt-canon-fd", "Canon FD"),
        _make_mount("mnt-canon-ef", "Canon EF"),
        _make_mount("mnt-arch", "M42", RecordStatus.ARCHIVED),
    )
    acc_types = (
        _make_acc_type("at-mag", "Respaldos/Magazines"),
        _make_acc_type("at-arch", "Archivado", RecordStatus.ARCHIVED),
    )
    return formats, mounts, acc_types


# ============================================================================
# CameraBody tests (AC-008.1, AC-008.2, AC-009.1, AC-009.2, AC-010.1, AC-010.2)
# ============================================================================


def test_ac_008_1_create_analog_interchangeable_body() -> None:
    formats, mounts, _ = _fixtures()
    body = create_camera_body(
        id="body-fm2n",
        data=CameraBodyInput(
            brand="  Nikon ",
            model=" FM2n ",
            nickname=" Negros ",
            serial_number=" 123456 ",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-35", "fmt-35"),
            interchangeable_lens=True,
            mount_id="mnt-nikon-f",
            fixed_lens=None,
            notes=" En buen estado ",
        ),
        formats=formats,
        mounts=mounts,
        now_iso=NOW,
    )
    assert body.id == "body-fm2n"
    assert body.brand == "Nikon"
    assert body.model == "FM2n"
    assert body.nickname == "Negros"
    assert body.serial_number == "123456"
    assert body.compatible_format_ids == ("fmt-35",)
    assert body.mount_id == "mnt-nikon-f"
    assert body.fixed_lens is None
    assert body.status == RecordStatus.ACTIVE
    assert body.created_at == NOW
    assert body.updated_at == NOW


def test_ac_008_2_reject_incompatible_format_technology() -> None:
    formats, mounts, _ = _fixtures()
    with pytest.raises(ValidationError, match="analógico"):
        create_camera_body(
            id="b1",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-dig",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="digital"):
        create_camera_body(
            id="b2",
            data=CameraBodyInput(
                brand="Sony",
                model="A7",
                nickname="",
                serial_number="",
                camera_type=CameraType.MIRRORLESS,
                technology=BodyTechnology.DIGITAL,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id="mnt-canon-ef",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )


def test_ac_009_1_create_fixed_lens_body() -> None:
    formats, mounts, _ = _fixtures()
    body = create_camera_body(
        id="body-xa",
        data=CameraBodyInput(
            brand="Olympus",
            model="XA",
            nickname="",
            serial_number="",
            camera_type=CameraType.POINT_AND_SHOOT,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-35",),
            interchangeable_lens=False,
            mount_id=None,
            fixed_lens=FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8),
            notes="",
        ),
        formats=formats,
        mounts=mounts,
        now_iso=NOW,
    )
    assert body.interchangeable_lens is False
    assert body.mount_id is None
    assert body.fixed_lens == FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8)


def test_ac_009_2_conditional_lens_validation() -> None:
    formats, mounts, _ = _fixtures()

    # Intercambiable sin montura
    with pytest.raises(ValidationError, match="montura"):
        create_camera_body(
            id="b1",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id=None,
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    # Intercambiable con lente fijo
    with pytest.raises(ValidationError, match="lente fijo"):
        create_camera_body(
            id="b2",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=FixedLensSpec(focal_length_mm=50.0, max_aperture=1.4),
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    # Lente fijo con montura
    with pytest.raises(ValidationError, match="no debe tener una montura"):
        create_camera_body(
            id="b3",
            data=CameraBodyInput(
                brand="Olympus",
                model="XA",
                nickname="",
                serial_number="",
                camera_type=CameraType.POINT_AND_SHOOT,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=False,
                mount_id="mnt-nikon-f",
                fixed_lens=FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8),
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    # Lente fijo sin spec o valores <= 0
    with pytest.raises(ValidationError, match="lente integrado"):
        create_camera_body(
            id="b4",
            data=CameraBodyInput(
                brand="Olympus",
                model="XA",
                nickname="",
                serial_number="",
                camera_type=CameraType.POINT_AND_SHOOT,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=False,
                mount_id=None,
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError):
        create_camera_body(
            id="b5",
            data=CameraBodyInput(
                brand="Olympus",
                model="XA",
                nickname="",
                serial_number="",
                camera_type=CameraType.POINT_AND_SHOOT,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=False,
                mount_id=None,
                fixed_lens=FixedLensSpec(focal_length_mm=0.0, max_aperture=2.8),
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )


def test_camera_body_rejects_empty_fields_missing_and_archived_refs() -> None:
    formats, mounts, _ = _fixtures()
    with pytest.raises(ValidationError):
        create_camera_body(
            id="b1",
            data=CameraBodyInput(
                brand="   ",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="al menos un formato"):
        create_camera_body(
            id="b2",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(EntityNotFoundError):
        create_camera_body(
            id="b3",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-missing",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="archivado"):
        create_camera_body(
            id="b4",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35-arch",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="archivada"):
        create_camera_body(
            id="b5",
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id="mnt-arch",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            now_iso=NOW,
        )


def test_ac_010_1_and_ac_010_2_body_structural_lock() -> None:
    formats, mounts, _ = _fixtures()
    body = create_camera_body(
        id="body-fm2n",
        data=CameraBodyInput(
            brand="Nikon",
            model="FM2n",
            nickname="",
            serial_number="",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-35",),
            interchangeable_lens=True,
            mount_id="mnt-nikon-f",
            fixed_lens=None,
            notes="",
        ),
        formats=formats,
        mounts=mounts,
        now_iso=NOW,
    )
    kit = _make_kit("kit-1", body.id, default_lens_id="lens-50")
    session = _make_session("sess-1", body.id, kit.id)

    assert is_body_structurally_locked(body.id, (), ()) is False
    assert is_body_structurally_locked(body.id, (kit,), ()) is True
    assert is_body_structurally_locked(body.id, (), (session,)) is True

    # Cambio de montura bloqueado (AC-010.1)
    with pytest.raises(StructuralEditLockedError, match="montura"):
        update_camera_body(
            current=body,
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=("fmt-35",),
                interchangeable_lens=True,
                mount_id="mnt-canon-fd",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            kits=(kit,),
            sessions=(),
            now_iso=LATER,
        )

    # Cambio de tecnología bloqueado (AC-010.1)
    with pytest.raises(StructuralEditLockedError, match="tecnología"):
        update_camera_body(
            current=body,
            data=CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="",
                serial_number="",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.DIGITAL,
                compatible_format_ids=("fmt-dig",),
                interchangeable_lens=True,
                mount_id="mnt-nikon-f",
                fixed_lens=None,
                notes="",
            ),
            formats=formats,
            mounts=mounts,
            kits=(),
            sessions=(session,),
            now_iso=LATER,
        )

    # Edición descriptiva permitida (AC-010.2)
    updated = update_camera_body(
        current=body,
        data=CameraBodyInput(
            brand="Nikon",
            model="FM2n",
            nickname="Favorita",
            serial_number="N-999",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-35", "fmt-120"),
            interchangeable_lens=True,
            mount_id="mnt-nikon-f",
            fixed_lens=None,
            notes="Revisada en 2026",
        ),
        formats=formats,
        mounts=mounts,
        kits=(kit,),
        sessions=(session,),
        now_iso=LATER,
    )
    assert updated.nickname == "Favorita"
    assert updated.serial_number == "N-999"
    assert updated.notes == "Revisada en 2026"
    assert updated.created_at == NOW
    assert updated.updated_at == LATER


def test_update_body_preserves_archived_existing_refs() -> None:
    formats, mounts, _ = _fixtures()
    existing = CameraBody(
        id="body-old",
        brand="Pentax",
        model="SP",
        nickname="",
        serial_number="",
        camera_type=CameraType.SLR,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("fmt-35-arch",),
        interchangeable_lens=True,
        mount_id="mnt-arch",
        fixed_lens=None,
        notes="",
        status=RecordStatus.ARCHIVED,
        created_at=NOW,
        updated_at=NOW,
    )
    updated = update_camera_body(
        current=existing,
        data=CameraBodyInput(
            brand="Pentax",
            model="Spotmatic SP",
            nickname="Vieja",
            serial_number="",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-35-arch",),
            interchangeable_lens=True,
            mount_id="mnt-arch",
            fixed_lens=None,
            notes="Actualizada",
        ),
        formats=formats,
        mounts=mounts,
        kits=(),
        sessions=(),
        now_iso=LATER,
    )
    assert updated.model == "Spotmatic SP"
    assert updated.status == RecordStatus.ARCHIVED
    assert updated.mount_id == "mnt-arch"
    assert updated.compatible_format_ids == ("fmt-35-arch",)


# ============================================================================
# Lens tests (AC-010.3, AC-011.1, AC-011.2)
# ============================================================================


def test_ac_011_1_create_zoom_lens() -> None:
    _, mounts, _ = _fixtures()
    lens = create_lens(
        id="lens-24-70",
        data=LensInput(
            brand=" Canon ",
            model=" 24-70mm f/2.8 ",
            focal_length_min_mm=24.0,
            focal_length_max_mm=70.0,
            max_aperture=2.8,
            min_aperture=22.0,
            mount_id="mnt-canon-ef",
            focus_type=FocusType.AF,
            filter_diameter_mm=82.0,
            notes=" Serie L ",
        ),
        mounts=mounts,
        now_iso=NOW,
    )
    assert lens.brand == "Canon"
    assert lens.focal_length_min_mm == 24.0
    assert lens.focal_length_max_mm == 70.0
    assert lens.max_aperture == 2.8
    assert lens.min_aperture == 22.0
    assert lens.focus_type == FocusType.AF
    assert lens.status == RecordStatus.ACTIVE


def test_ac_011_2_lens_optical_validations() -> None:
    _, mounts, _ = _fixtures()
    with pytest.raises(ValidationError, match="focal mínima"):
        create_lens(
            id="l1",
            data=LensInput(
                brand="Canon",
                model="Zoom",
                focal_length_min_mm=70.0,
                focal_length_max_mm=24.0,
                max_aperture=2.8,
                min_aperture=None,
                mount_id="mnt-canon-ef",
                focus_type=FocusType.AF,
                filter_diameter_mm=None,
                notes="",
            ),
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="apertura mínima"):
        create_lens(
            id="l2",
            data=LensInput(
                brand="Canon",
                model="50mm",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=2.8,
                min_aperture=1.4,
                mount_id="mnt-canon-ef",
                focus_type=FocusType.MF,
                filter_diameter_mm=None,
                notes="",
            ),
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="diámetro de filtro"):
        create_lens(
            id="l3",
            data=LensInput(
                brand="Canon",
                model="50mm",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.8,
                min_aperture=22.0,
                mount_id="mnt-canon-ef",
                focus_type=FocusType.AF,
                filter_diameter_mm=0.0,
                notes="",
            ),
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(EntityNotFoundError):
        create_lens(
            id="l4",
            data=LensInput(
                brand="Canon",
                model="50mm",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.8,
                min_aperture=None,
                mount_id="mnt-missing",
                focus_type=FocusType.AF,
                filter_diameter_mm=None,
                notes="",
            ),
            mounts=mounts,
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="archivada"):
        create_lens(
            id="l5",
            data=LensInput(
                brand="Takumar",
                model="50mm",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.4,
                min_aperture=None,
                mount_id="mnt-arch",
                focus_type=FocusType.MF,
                filter_diameter_mm=None,
                notes="",
            ),
            mounts=mounts,
            now_iso=NOW,
        )


def test_ac_010_3_lens_mount_locked_when_referenced() -> None:
    _, mounts, _ = _fixtures()
    lens = create_lens(
        id="lens-50",
        data=LensInput(
            brand="Nikkor",
            model="50mm f/1.4",
            focal_length_min_mm=50.0,
            focal_length_max_mm=50.0,
            max_aperture=1.4,
            min_aperture=16.0,
            mount_id="mnt-nikon-f",
            focus_type=FocusType.MF,
            filter_diameter_mm=52.0,
            notes="",
        ),
        mounts=mounts,
        now_iso=NOW,
    )
    kit = _make_kit("kit-1", "body-1", default_lens_id="lens-50")
    exposure = _make_exposure("exp-1", "sess-1", lens_id="lens-50")

    assert is_lens_structurally_locked(lens.id, (), ()) is False
    assert is_lens_structurally_locked(lens.id, (kit,), ()) is True
    assert is_lens_structurally_locked(lens.id, (), (exposure,)) is True

    with pytest.raises(StructuralEditLockedError, match="montura"):
        update_lens(
            current=lens,
            data=LensInput(
                brand="Nikkor",
                model="50mm f/1.4",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.4,
                min_aperture=16.0,
                mount_id="mnt-canon-fd",
                focus_type=FocusType.MF,
                filter_diameter_mm=52.0,
                notes="",
            ),
            mounts=mounts,
            kits=(kit,),
            exposures=(),
            now_iso=LATER,
        )

    # Edición de notas sin cambiar montura permitida
    updated = update_lens(
        current=lens,
        data=LensInput(
            brand="Nikkor",
            model="50mm f/1.4 AI-S",
            focal_length_min_mm=50.0,
            focal_length_max_mm=50.0,
            max_aperture=1.4,
            min_aperture=16.0,
            mount_id="mnt-nikon-f",
            focus_type=FocusType.MF,
            filter_diameter_mm=52.0,
            notes="Limpio",
        ),
        mounts=mounts,
        kits=(),
        exposures=(exposure,),
        now_iso=LATER,
    )
    assert updated.model == "50mm f/1.4 AI-S"
    assert updated.notes == "Limpio"
    assert updated.created_at == NOW
    assert updated.updated_at == LATER


# ============================================================================
# Accessory tests (AC-012.1)
# ============================================================================


def test_ac_012_1_create_and_update_accessory() -> None:
    formats, mounts, acc_types = _fixtures()
    body_hassy = create_camera_body(
        id="body-hassy",
        data=CameraBodyInput(
            brand="Hasselblad",
            model="500C/M",
            nickname="",
            serial_number="",
            camera_type=CameraType.SLR,
            technology=BodyTechnology.ANALOG,
            compatible_format_ids=("fmt-120",),
            interchangeable_lens=True,
            mount_id="mnt-nikon-f",
            fixed_lens=None,
            notes="",
        ),
        formats=formats,
        mounts=mounts,
        now_iso=NOW,
    )

    acc = create_accessory(
        id="acc-a12",
        data=AccessoryInput(
            name=" Magazine A12 ",
            accessory_type_id="at-mag",
            compatible_body_ids=(body_hassy.id, body_hassy.id),
            notes=" 12 exposiciones ",
        ),
        accessory_types=acc_types,
        bodies=(body_hassy,),
        now_iso=NOW,
    )
    assert acc.name == "Magazine A12"
    assert acc.compatible_body_ids == (body_hassy.id,)
    assert acc.status == RecordStatus.ACTIVE

    # Lista vacía permitida sin compatibilidad universal implícita
    empty_acc = create_accessory(
        id="acc-empty",
        data=AccessoryInput(
            name="Filtro rojo",
            accessory_type_id="at-mag",
            compatible_body_ids=(),
            notes="",
        ),
        accessory_types=acc_types,
        bodies=(body_hassy,),
        now_iso=NOW,
    )
    assert empty_acc.compatible_body_ids == ()

    # Edición conservando tipo archivado
    archived_type_acc = create_accessory(
        id="acc-tmp",
        data=AccessoryInput(
            name="Disparador",
            accessory_type_id="at-mag",
            compatible_body_ids=(body_hassy.id,),
            notes="",
        ),
        accessory_types=acc_types,
        bodies=(body_hassy,),
        now_iso=NOW,
    )
    archived_type_acc = type(archived_type_acc)(
        id=archived_type_acc.id,
        name=archived_type_acc.name,
        accessory_type_id="at-arch",
        compatible_body_ids=archived_type_acc.compatible_body_ids,
        notes=archived_type_acc.notes,
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )
    updated_acc = update_accessory(
        current=archived_type_acc,
        data=AccessoryInput(
            name="Disparador flexible",
            accessory_type_id="at-arch",
            compatible_body_ids=(body_hassy.id,),
            notes="Conserva tipo archivado",
        ),
        accessory_types=acc_types,
        bodies=(body_hassy,),
        now_iso=LATER,
    )
    assert updated_acc.name == "Disparador flexible"
    assert updated_acc.accessory_type_id == "at-arch"
    assert updated_acc.updated_at == LATER


def test_accessory_validations_missing_and_archived() -> None:
    _, _, acc_types = _fixtures()
    with pytest.raises(ValidationError):
        create_accessory(
            id="a1",
            data=AccessoryInput(
                name="  ",
                accessory_type_id="at-mag",
                compatible_body_ids=(),
                notes="",
            ),
            accessory_types=acc_types,
            bodies=(),
            now_iso=NOW,
        )

    with pytest.raises(EntityNotFoundError):
        create_accessory(
            id="a2",
            data=AccessoryInput(
                name="Flash",
                accessory_type_id="at-missing",
                compatible_body_ids=(),
                notes="",
            ),
            accessory_types=acc_types,
            bodies=(),
            now_iso=NOW,
        )

    with pytest.raises(ValidationError, match="archivado"):
        create_accessory(
            id="a3",
            data=AccessoryInput(
                name="Flash",
                accessory_type_id="at-arch",
                compatible_body_ids=(),
                notes="",
            ),
            accessory_types=acc_types,
            bodies=(),
            now_iso=NOW,
        )

    with pytest.raises(EntityNotFoundError):
        create_accessory(
            id="a4",
            data=AccessoryInput(
                name="Flash",
                accessory_type_id="at-mag",
                compatible_body_ids=("body-missing",),
                notes="",
            ),
            accessory_types=acc_types,
            bodies=(),
            now_iso=NOW,
        )
