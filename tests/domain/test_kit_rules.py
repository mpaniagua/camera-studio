"""Pruebas unitarias de reglas de dominio para Kits (INV-04).

See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
"""

from __future__ import annotations

import pytest

from camera_studio.domain.errors import (
    EntityNotFoundError,
    KitCompatibilityError,
    StructuralEditLockedError,
    ValidationError,
)
from camera_studio.domain.kit_rules import (
    KitInput,
    create_kit,
    get_kit_lens_ids,
    update_kit,
    validate_kit_composition,
)
from camera_studio.domain.types import (
    Accessory,
    BodyTechnology,
    CameraBody,
    CameraType,
    Exposure,
    ExposureStatus,
    FixedLensSpec,
    FocusType,
    Kit,
    Lens,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)

NOW = "2026-12-29T12:00:00.000Z"
LATER = "2026-12-29T13:00:00.000Z"


def _make_body(
    body_id: str,
    *,
    brand: str = "Nikon",
    model: str = "FM2n",
    interchangeable: bool = True,
    mount_id: str | None = "mount-nikon-f",
    fixed_lens: FixedLensSpec | None = None,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> CameraBody:
    return CameraBody(
        id=body_id,
        brand=brand,
        model=model,
        nickname="",
        serial_number="",
        camera_type=CameraType.SLR if interchangeable else CameraType.POINT_AND_SHOOT,
        technology=BodyTechnology.ANALOG,
        compatible_format_ids=("fmt-35-ff",),
        interchangeable_lens=interchangeable,
        mount_id=mount_id if interchangeable else None,
        fixed_lens=None if interchangeable else fixed_lens,
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_lens(
    lens_id: str,
    *,
    brand: str = "Nikon",
    model: str = "50mm f/1.4",
    mount_id: str = "mount-nikon-f",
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
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_accessory(
    acc_id: str,
    name: str,
    compatible_body_ids: tuple[str, ...],
    *,
    status: RecordStatus = RecordStatus.ACTIVE,
) -> Accessory:
    return Accessory(
        id=acc_id,
        name=name,
        accessory_type_id="acctype-flash",
        compatible_body_ids=compatible_body_ids,
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_session(
    session_id: str,
    kit_id: str,
    body_id: str,
    status: SessionStatus,
) -> PhotoSession:
    return PhotoSession(
        id=session_id,
        title="Sesión prueba",
        type=BodyTechnology.ANALOG,
        kit_id=kit_id,
        body_id=body_id,
        film_roll_id="roll-1",
        frame_format_id="fmt-35-ff",
        location="",
        notes="",
        status=status,
        started_at=NOW,
        finished_at=LATER if status == SessionStatus.FINISHED else None,
        created_at=NOW,
        updated_at=NOW,
    )


def _make_exposure(
    exposure_id: str,
    session_id: str,
    lens_id: str | None,
    status: ExposureStatus = ExposureStatus.ACTIVE,
) -> Exposure:
    return Exposure(
        id=exposure_id,
        session_id=session_id,
        frame_number=1,
        taken_at=NOW,
        lens_id=lens_id,
        effective_iso=400,
        shutter_speed="1/250",
        aperture="f/8",
        exposure_compensation="0",
        filter="",
        notes="",
        status=status,
        created_at=NOW,
        updated_at=NOW,
    )


def test_get_kit_lens_ids_interchangeable_and_fixed() -> None:
    """Devuelve default seguido de adicionales o tupla vacía en lente fijo."""
    interchangeable_kit = Kit(
        id="kit-1",
        name="Calle 35mm",
        body_id="body-fm2",
        default_lens_id="lens-50",
        additional_lens_ids=("lens-28", "lens-105"),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )
    fixed_kit = Kit(
        id="kit-2",
        name="Compacta",
        body_id="body-xa",
        default_lens_id=None,
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )

    assert get_kit_lens_ids(interchangeable_kit) == ("lens-50", "lens-28", "lens-105")
    assert get_kit_lens_ids(fixed_kit) == ()


def test_create_kit_ac014_1_happy_path_and_deduplicates_accessories() -> None:
    """AC-014.1: Crea un kit válido y deduplica accesorios preservando el orden."""
    body = _make_body("body-fm2")
    lens_50 = _make_lens("lens-50", model="50mm f/1.4")
    lens_28 = _make_lens("lens-28", model="28mm f/2.8")
    flash = _make_accessory("acc-flash", "Flash SB-15", ("body-fm2",))
    cable = _make_accessory("acc-cable", "Disparador", ("body-fm2",))

    kit = create_kit(
        "kit-1",
        KitInput(
            name="  Calle 35mm  ",
            body_id="body-fm2",
            default_lens_id="lens-50",
            additional_lens_ids=("lens-28",),
            accessory_ids=("acc-flash", "acc-cable", "acc-flash"),
            notes="  Para ciudad  ",
        ),
        (body,),
        (lens_50, lens_28),
        (flash, cable),
        NOW,
    )

    assert kit.id == "kit-1"
    assert kit.name == "Calle 35mm"
    assert kit.notes == "Para ciudad"
    assert kit.body_id == "body-fm2"
    assert kit.default_lens_id == "lens-50"
    assert kit.additional_lens_ids == ("lens-28",)
    assert kit.accessory_ids == ("acc-flash", "acc-cable")
    assert kit.status == RecordStatus.ACTIVE


def test_validate_kit_rejects_empty_name_and_missing_entities() -> None:
    """Rechaza nombre vacío o referencias inexistentes."""
    body = _make_body("body-fm2")
    lens_50 = _make_lens("lens-50")

    with pytest.raises(ValidationError):
        validate_kit_composition(
            KitInput("   ", "body-fm2", "lens-50", (), (), ""),
            (body,),
            (lens_50,),
            (),
            require_active_entities=True,
        )

    with pytest.raises(EntityNotFoundError):
        validate_kit_composition(
            KitInput("Kit", "body-missing", "lens-50", (), (), ""),
            (body,),
            (lens_50,),
            (),
            require_active_entities=True,
        )

    with pytest.raises(EntityNotFoundError):
        validate_kit_composition(
            KitInput("Kit", "body-fm2", "lens-missing", (), (), ""),
            (body,),
            (lens_50,),
            (),
            require_active_entities=True,
        )

    with pytest.raises(EntityNotFoundError):
        validate_kit_composition(
            KitInput("Kit", "body-fm2", "lens-50", (), ("acc-missing",), ""),
            (body,),
            (lens_50,),
            (),
            require_active_entities=True,
        )


def test_validate_kit_ac015_1_rejects_incompatible_mount() -> None:
    """AC-015.1: Rechaza lentes por defecto o adicionales con montura distinta."""
    body = _make_body("body-fm2", mount_id="mount-nikon-f")
    nikon_lens = _make_lens("lens-nikon", mount_id="mount-nikon-f")
    canon_lens = _make_lens("lens-canon", brand="Canon", mount_id="mount-canon-fd")

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-bad-default",
            KitInput("Inválido", "body-fm2", "lens-canon", (), (), ""),
            (body,),
            (nikon_lens, canon_lens),
            (),
            NOW,
        )

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-bad-additional",
            KitInput("Inválido", "body-fm2", "lens-nikon", ("lens-canon",), (), ""),
            (body,),
            (nikon_lens, canon_lens),
            (),
            NOW,
        )


def test_validate_kit_ac015_2_fixed_lens_forbids_external_lenses() -> None:
    """AC-015.2: Cuerpo de lente fijo prohíbe lentes externos y acepta accesorios compatibles."""
    body_xa = _make_body(
        "body-xa",
        brand="Olympus",
        model="XA",
        interchangeable=False,
        mount_id=None,
        fixed_lens=FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8),
    )
    lens_50 = _make_lens("lens-50")
    flash_a11 = _make_accessory("acc-a11", "Flash A11", ("body-xa",))

    kit = create_kit(
        "kit-xa",
        KitInput("Compacto", "body-xa", None, (), ("acc-a11",), ""),
        (body_xa,),
        (lens_50,),
        (flash_a11,),
        NOW,
    )
    assert kit.default_lens_id is None
    assert kit.additional_lens_ids == ()
    assert kit.accessory_ids == ("acc-a11",)

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-xa-bad",
            KitInput("Compacto", "body-xa", "lens-50", (), (), ""),
            (body_xa,),
            (lens_50,),
            (),
            NOW,
        )

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-xa-bad-add",
            KitInput("Compacto", "body-xa", None, ("lens-50",), (), ""),
            (body_xa,),
            (lens_50,),
            (),
            NOW,
        )


def test_validate_kit_ac015_3_requires_default_lens_and_forbids_duplicates() -> None:
    """AC-015.3: Exige lente por defecto y prohíbe duplicados en adicionales."""
    body = _make_body("body-fm2")
    lens_50 = _make_lens("lens-50")
    lens_28 = _make_lens("lens-28")

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-no-lens",
            KitInput("Sin lente", "body-fm2", None, (), (), ""),
            (body,),
            (lens_50,),
            (),
            NOW,
        )

    with pytest.raises(ValidationError):
        create_kit(
            "kit-dup-default",
            KitInput("Duplicado", "body-fm2", "lens-50", ("lens-50",), (), ""),
            (body,),
            (lens_50, lens_28),
            (),
            NOW,
        )

    with pytest.raises(ValidationError):
        create_kit(
            "kit-dup-add",
            KitInput("Duplicado", "body-fm2", "lens-50", ("lens-28", "lens-28"), (), ""),
            (body,),
            (lens_50, lens_28),
            (),
            NOW,
        )


def test_validate_kit_ac016_1_rejects_incompatible_and_empty_list_accessory() -> None:
    """AC-016.1: Lista compatible vacía o de otro cuerpo jamás implica compatibilidad."""
    body_fm2 = _make_body("body-fm2")
    lens_50 = _make_lens("lens-50")
    mag_a12 = _make_accessory("acc-a12", "Magazine A12", ("body-hasselblad",))
    unassigned = _make_accessory("acc-empty", "Sin asignar", ())

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-bad-acc",
            KitInput("Kit", "body-fm2", "lens-50", (), ("acc-a12",), ""),
            (body_fm2,),
            (lens_50,),
            (mag_a12,),
            NOW,
        )

    with pytest.raises(KitCompatibilityError):
        create_kit(
            "kit-empty-acc",
            KitInput("Kit", "body-fm2", "lens-50", (), ("acc-empty",), ""),
            (body_fm2,),
            (lens_50,),
            (unassigned,),
            NOW,
        )


def test_create_kit_requires_active_entities() -> None:
    """Al crear un kit nuevo, cuerpo, lentes y accesorios deben estar activos."""
    archived_body = _make_body("body-fm2", status=RecordStatus.ARCHIVED)
    active_body = _make_body("body-fm2", status=RecordStatus.ACTIVE)
    archived_lens = _make_lens("lens-50", status=RecordStatus.ARCHIVED)
    active_lens = _make_lens("lens-50", status=RecordStatus.ACTIVE)
    archived_acc = _make_accessory("acc-1", "Flash", ("body-fm2",), status=RecordStatus.ARCHIVED)

    with pytest.raises(ValidationError):
        create_kit(
            "k1",
            KitInput("K", "body-fm2", "lens-50", (), (), ""),
            (archived_body,),
            (active_lens,),
            (),
            NOW,
        )
    with pytest.raises(ValidationError):
        create_kit(
            "k2",
            KitInput("K", "body-fm2", "lens-50", (), (), ""),
            (active_body,),
            (archived_lens,),
            (),
            NOW,
        )
    with pytest.raises(ValidationError):
        create_kit(
            "k3",
            KitInput("K", "body-fm2", "lens-50", (), ("acc-1",), ""),
            (active_body,),
            (active_lens,),
            (archived_acc,),
            NOW,
        )


def test_update_kit_ac017_1_blocks_body_change_and_lens_removal_in_active_session() -> None:
    """AC-017.1: Bloquea cambiar cuerpo o retirar lente usado en exposición activa."""
    body_fm2 = _make_body("body-fm2")
    body_f3 = _make_body("body-f3", model="F3")
    lens_50 = _make_lens("lens-50")
    lens_28 = _make_lens("lens-28")
    current = create_kit(
        "kit-1",
        KitInput("Calle 35mm", "body-fm2", "lens-50", ("lens-28",), (), ""),
        (body_fm2, body_f3),
        (lens_50, lens_28),
        (),
        NOW,
    )
    active_session = _make_session("sess-1", "kit-1", "body-fm2", SessionStatus.IN_PROGRESS)
    active_exp = _make_exposure("exp-1", "sess-1", "lens-28", ExposureStatus.ACTIVE)

    with pytest.raises(StructuralEditLockedError):
        update_kit(
            current,
            KitInput("Calle 35mm", "body-f3", "lens-50", ("lens-28",), (), ""),
            (body_fm2, body_f3),
            (lens_50, lens_28),
            (),
            (active_session,),
            (active_exp,),
            LATER,
        )

    with pytest.raises(StructuralEditLockedError):
        update_kit(
            current,
            KitInput("Calle 35mm", "body-fm2", "lens-50", (), (), ""),
            (body_fm2, body_f3),
            (lens_50, lens_28),
            (),
            (active_session,),
            (active_exp,),
            LATER,
        )

    # Si la exposición del lente fue anulada, sí permite retirar el lente.
    annulled_exp = _make_exposure("exp-1", "sess-1", "lens-28", ExposureStatus.ANNULLED)
    updated = update_kit(
        current,
        KitInput("Calle 35mm", "body-fm2", "lens-50", (), (), ""),
        (body_fm2, body_f3),
        (lens_50, lens_28),
        (),
        (active_session,),
        (annulled_exp,),
        LATER,
    )
    assert updated.additional_lens_ids == ()
    assert updated.updated_at == LATER


def test_update_kit_ac017_2_allows_adding_lens_with_finished_session() -> None:
    """AC-017.2: Permite agregar lente compatible con sesiones previas finalizadas."""
    body_fm2 = _make_body("body-fm2")
    lens_50 = _make_lens("lens-50")
    lens_105 = _make_lens("lens-105", model="105mm f/2.5")
    current = create_kit(
        "kit-1",
        KitInput("Calle 35mm", "body-fm2", "lens-50", (), (), ""),
        (body_fm2,),
        (lens_50, lens_105),
        (),
        NOW,
    )
    finished_session = _make_session("sess-old", "kit-1", "body-fm2", SessionStatus.FINISHED)
    exp = _make_exposure("exp-old", "sess-old", "lens-50", ExposureStatus.ACTIVE)

    updated = update_kit(
        current,
        KitInput("Calle 35mm", "body-fm2", "lens-50", ("lens-105",), (), "Actualizado"),
        (body_fm2,),
        (lens_50, lens_105),
        (),
        (finished_session,),
        (exp,),
        LATER,
    )

    assert updated.additional_lens_ids == ("lens-105",)
    assert updated.created_at == NOW
    assert updated.updated_at == LATER
    assert updated.notes == "Actualizado"


def test_update_kit_allows_keeping_archived_existing_entity_but_rejects_new_archived() -> None:
    """Al editar, permite conservar un lente ya incluido archivado, no agregar uno nuevo."""
    body_fm2 = _make_body("body-fm2")
    lens_50_archived = _make_lens("lens-50", status=RecordStatus.ARCHIVED)
    lens_28_archived = _make_lens("lens-28", status=RecordStatus.ARCHIVED)
    current = Kit(
        id="kit-1",
        name="Calle 35mm",
        body_id="body-fm2",
        default_lens_id="lens-50",
        additional_lens_ids=(),
        accessory_ids=(),
        notes="",
        status=RecordStatus.ACTIVE,
        created_at=NOW,
        updated_at=NOW,
    )

    kept = update_kit(
        current,
        KitInput("Calle 35mm v2", "body-fm2", "lens-50", (), (), ""),
        (body_fm2,),
        (lens_50_archived, lens_28_archived),
        (),
        (),
        (),
        LATER,
    )
    assert kept.name == "Calle 35mm v2"

    with pytest.raises(ValidationError):
        update_kit(
            current,
            KitInput("Calle 35mm v2", "body-fm2", "lens-50", ("lens-28",), (), ""),
            (body_fm2,),
            (lens_50_archived, lens_28_archived),
            (),
            (),
            (),
            LATER,
        )
