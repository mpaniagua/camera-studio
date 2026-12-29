"""Pruebas de integración de los casos de uso de equipo propio y Kits.

Ejecuta sobre SQLite real en disco verificando invariantes INV-04, bloqueos
estructurales (REQ-010, REQ-017), archivo/reactivación y persistencia tras
recargar el repositorio.

See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
"""

from __future__ import annotations

from pathlib import Path

import pytest

from camera_studio.application.gear_use_cases import (
    GearEntityKind,
    save_accessory,
    save_camera_body,
    save_kit,
    save_lens,
    set_gear_or_kit_status,
)
from camera_studio.application.services import (
    AppDependencies,
    create_runtime_dependencies,
    initialize_application_storage,
)
from camera_studio.domain.errors import (
    EntityNotFoundError,
    KitCompatibilityError,
    StructuralEditLockedError,
)
from camera_studio.domain.gear_rules import (
    AccessoryInput,
    CameraBodyInput,
    LensInput,
)
from camera_studio.domain.kit_rules import KitInput
from camera_studio.domain.types import (
    BodyTechnology,
    CameraType,
    Exposure,
    ExposureStatus,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.ports import WriteBatch


def _bootstrap_deps(tmp_path: Path) -> tuple[str, AppDependencies]:
    db_path = tmp_path / "camera_studio_gear_test.db"
    database_url = f"sqlite:///{db_path}"
    deps = create_runtime_dependencies(database_url)
    initialize_application_storage(deps)
    return database_url, deps


def _pick_catalog_refs(deps: AppDependencies) -> tuple[str, str, str, str, str]:
    dataset = deps.repository.load_dataset()
    analog_fmt = next(
        fmt.id for fmt in dataset.negative_formats if fmt.category == FormatCategory.MM35
    )
    digital_fmt = next(
        fmt.id for fmt in dataset.negative_formats if fmt.category == FormatCategory.DIGITAL
    )
    mount_a = dataset.lens_mounts[0].id
    mount_b = dataset.lens_mounts[1].id
    acc_type = dataset.accessory_types[0].id
    return analog_fmt, digital_fmt, mount_a, mount_b, acc_type


def test_camera_body_lens_and_accessory_crud_and_persistence(tmp_path: Path) -> None:
    """Verifica creación, edición y persistencia en disco de cuerpos, lentes y accesorios."""
    db_url, deps = _bootstrap_deps(tmp_path)
    analog_fmt, digital_fmt, mount_a, _mount_b, acc_type = _pick_catalog_refs(deps)

    try:
        # Cuerpo analógico de lente intercambiable
        body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="FM2 plata",
                serial_number="N123456",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="Cuerpo principal 35mm",
            ),
        )
        assert body.status == RecordStatus.ACTIVE
        assert body.mount_id == mount_a

        # Edición no estructural
        updated_body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Nikon",
                model="FM2n",
                nickname="FM2 batalla",
                serial_number="N123456",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="Espumas recién cambiadas",
            ),
            record_id=body.id,
        )
        assert updated_body.id == body.id
        assert updated_body.nickname == "FM2 batalla"

        # Cuerpo digital de lente fijo
        fixed_body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Ricoh",
                model="GR III",
                nickname="Bolsillo",
                serial_number="R9988",
                camera_type=CameraType.POINT_AND_SHOOT,
                technology=BodyTechnology.DIGITAL,
                compatible_format_ids=(digital_fmt,),
                interchangeable_lens=False,
                mount_id=None,
                fixed_lens=FixedLensSpec(focal_length_mm=28.0, max_aperture=2.8),
                notes="Compacta callejera",
            ),
        )
        assert fixed_body.interchangeable_lens is False
        assert fixed_body.fixed_lens == FixedLensSpec(focal_length_mm=28.0, max_aperture=2.8)

        # Lente compatible
        lens = save_lens(
            deps,
            LensInput(
                brand="Nikon",
                model="Nikkor 50mm f/1.4",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.4,
                min_aperture=16.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=52.0,
                notes="Clásico luminoso",
            ),
        )
        updated_lens = save_lens(
            deps,
            LensInput(
                brand="Nikon",
                model="Nikkor 50mm f/1.4 AI-S",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.4,
                min_aperture=16.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=52.0,
                notes="Versión AI-S",
            ),
            record_id=lens.id,
        )
        assert updated_lens.model == "Nikkor 50mm f/1.4 AI-S"

        # Accesorio con compatibilidad explícita M:N
        accessory = save_accessory(
            deps,
            AccessoryInput(
                name="Cable disparador 30cm",
                accessory_type_id=acc_type,
                compatible_body_ids=(body.id, body.id),
                notes="Rosca cónica estándar",
            ),
        )
        assert accessory.compatible_body_ids == (body.id,)

        updated_accessory = save_accessory(
            deps,
            AccessoryInput(
                name="Cable disparador 50cm",
                accessory_type_id=acc_type,
                compatible_body_ids=(body.id, fixed_body.id),
                notes="Compatibilidad ampliada",
            ),
            record_id=accessory.id,
        )
        assert updated_accessory.compatible_body_ids == (body.id, fixed_body.id)
    finally:
        deps.repository.close()

    # Recargar repositorio desde el mismo archivo SQLite en disco
    reloaded = create_runtime_dependencies(db_url)
    try:
        dataset = reloaded.repository.load_dataset()
        assert len(dataset.camera_bodies) == 2
        assert any(
            b.id == updated_body.id and b.nickname == "FM2 batalla" for b in dataset.camera_bodies
        )
        assert any(
            lens_item.id == updated_lens.id and lens_item.model == "Nikkor 50mm f/1.4 AI-S"
            for lens_item in dataset.lenses
        )
        assert any(
            a.id == updated_accessory.id and a.compatible_body_ids == (body.id, fixed_body.id)
            for a in dataset.accessories
        )
    finally:
        reloaded.repository.close()


def test_kit_composition_enforces_inv04_compatibility(tmp_path: Path) -> None:
    """Verifica creación estricta de Kits (INV-04) y rechazo de montura/accesorio incompatible."""
    _db_url, deps = _bootstrap_deps(tmp_path)
    analog_fmt, _digital_fmt, mount_a, mount_b, acc_type = _pick_catalog_refs(deps)

    try:
        body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Nikon",
                model="F3",
                nickname="",
                serial_number="F3-100",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="",
            ),
        )
        fixed_body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Olympus",
                model="XA",
                nickname="",
                serial_number="XA-1",
                camera_type=CameraType.RANGEFINDER,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=False,
                mount_id=None,
                fixed_lens=FixedLensSpec(focal_length_mm=35.0, max_aperture=2.8),
                notes="",
            ),
        )
        lens_50 = save_lens(
            deps,
            LensInput(
                brand="Nikon",
                model="50mm f/1.8",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.8,
                min_aperture=22.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=52.0,
                notes="",
            ),
        )
        lens_28 = save_lens(
            deps,
            LensInput(
                brand="Nikon",
                model="28mm f/2.8",
                focal_length_min_mm=28.0,
                focal_length_max_mm=28.0,
                max_aperture=2.8,
                min_aperture=22.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=52.0,
                notes="",
            ),
        )
        wrong_mount_lens = save_lens(
            deps,
            LensInput(
                brand="Other",
                model="35mm f/2",
                focal_length_min_mm=35.0,
                focal_length_max_mm=35.0,
                max_aperture=2.0,
                min_aperture=16.0,
                mount_id=mount_b,
                focus_type=FocusType.MF,
                filter_diameter_mm=49.0,
                notes="",
            ),
        )
        compatible_acc = save_accessory(
            deps,
            AccessoryInput(
                name="Correa piel",
                accessory_type_id=acc_type,
                compatible_body_ids=(body.id,),
                notes="",
            ),
        )
        unlisted_acc = save_accessory(
            deps,
            AccessoryInput(
                name="Flash genérico sin asignar",
                accessory_type_id=acc_type,
                compatible_body_ids=(),
                notes="",
            ),
        )

        # Kit válido con lente por defecto, adicional y accesorio compatible
        kit = save_kit(
            deps,
            KitInput(
                name="Calle 35mm",
                body_id=body.id,
                default_lens_id=lens_50.id,
                additional_lens_ids=(lens_28.id,),
                accessory_ids=(compatible_acc.id,),
                notes="Kit rápido al vuelo",
            ),
        )
        assert kit.default_lens_id == lens_50.id
        assert kit.additional_lens_ids == (lens_28.id,)
        assert kit.accessory_ids == (compatible_acc.id,)

        # Kit válido para cuerpo de lente fijo
        fixed_kit = save_kit(
            deps,
            KitInput(
                name="Compacta nocturna",
                body_id=fixed_body.id,
                default_lens_id=None,
                additional_lens_ids=(),
                accessory_ids=(),
                notes="",
            ),
        )
        assert fixed_kit.default_lens_id is None

        # Bloqueo de montura incompatible
        with pytest.raises(KitCompatibilityError):
            save_kit(
                deps,
                KitInput(
                    name="Kit inválido montura",
                    body_id=body.id,
                    default_lens_id=wrong_mount_lens.id,
                    additional_lens_ids=(),
                    accessory_ids=(),
                    notes="",
                ),
            )

        # Bloqueo de lente externo en cuerpo de lente fijo
        with pytest.raises(KitCompatibilityError):
            save_kit(
                deps,
                KitInput(
                    name="Kit inválido fijo",
                    body_id=fixed_body.id,
                    default_lens_id=lens_50.id,
                    additional_lens_ids=(),
                    accessory_ids=(),
                    notes="",
                ),
            )

        # Bloqueo de accesorio sin compatibilidad explícita con el cuerpo
        with pytest.raises(KitCompatibilityError):
            save_kit(
                deps,
                KitInput(
                    name="Kit inválido accesorio",
                    body_id=body.id,
                    default_lens_id=lens_50.id,
                    additional_lens_ids=(),
                    accessory_ids=(unlisted_acc.id,),
                    notes="",
                ),
            )
    finally:
        deps.repository.close()


def test_structural_locks_on_referenced_gear_and_kits(tmp_path: Path) -> None:
    """Verifica bloqueos estructurales REQ-010 y REQ-017 sobre equipo y kits referenciados."""
    _db_url, deps = _bootstrap_deps(tmp_path)
    analog_fmt, _digital_fmt, mount_a, mount_b, _acc_type = _pick_catalog_refs(deps)

    try:
        body_1 = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Pentax",
                model="K1000",
                nickname="",
                serial_number="P1",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="",
            ),
        )
        body_2 = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Pentax",
                model="MX",
                nickname="",
                serial_number="P2",
                camera_type=CameraType.SLR,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="",
            ),
        )
        lens_1 = save_lens(
            deps,
            LensInput(
                brand="Pentax",
                model="50mm f/1.7",
                focal_length_min_mm=50.0,
                focal_length_max_mm=50.0,
                max_aperture=1.7,
                min_aperture=22.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=49.0,
                notes="",
            ),
        )
        lens_2 = save_lens(
            deps,
            LensInput(
                brand="Pentax",
                model="35mm f/2.8",
                focal_length_min_mm=35.0,
                focal_length_max_mm=35.0,
                max_aperture=2.8,
                min_aperture=22.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=49.0,
                notes="",
            ),
        )
        kit = save_kit(
            deps,
            KitInput(
                name="Kit bloqueo",
                body_id=body_1.id,
                default_lens_id=lens_1.id,
                additional_lens_ids=(lens_2.id,),
                accessory_ids=(),
                notes="",
            ),
        )

        # REQ-010: Cuerpo referenciado por kit bloquea cambio de montura
        with pytest.raises(StructuralEditLockedError):
            save_camera_body(
                deps,
                CameraBodyInput(
                    brand="Pentax",
                    model="K1000",
                    nickname="",
                    serial_number="P1",
                    camera_type=CameraType.SLR,
                    technology=BodyTechnology.ANALOG,
                    compatible_format_ids=(analog_fmt,),
                    interchangeable_lens=True,
                    mount_id=mount_b,
                    fixed_lens=None,
                    notes="",
                ),
                record_id=body_1.id,
            )

        # REQ-010: Lente referenciado por kit bloquea cambio de montura
        with pytest.raises(StructuralEditLockedError):
            save_lens(
                deps,
                LensInput(
                    brand="Pentax",
                    model="50mm f/1.7",
                    focal_length_min_mm=50.0,
                    focal_length_max_mm=50.0,
                    max_aperture=1.7,
                    min_aperture=22.0,
                    mount_id=mount_b,
                    focus_type=FocusType.MF,
                    filter_diameter_mm=49.0,
                    notes="",
                ),
                record_id=lens_1.id,
            )

        # Insertar una sesión en curso y una exposición activa usando lens_2
        now_iso = deps.clock.now_iso()
        session = PhotoSession(
            id="sess-lock-1",
            title="Sesión en curso",
            type=BodyTechnology.ANALOG,
            kit_id=kit.id,
            body_id=body_1.id,
            film_roll_id=None,
            frame_format_id=analog_fmt,
            location="Parque",
            notes="",
            status=SessionStatus.IN_PROGRESS,
            started_at=now_iso,
            finished_at=None,
            created_at=now_iso,
            updated_at=now_iso,
        )
        exposure = Exposure(
            id="exp-lock-1",
            session_id=session.id,
            frame_number=1,
            taken_at=now_iso,
            lens_id=lens_2.id,
            effective_iso=400,
            shutter_speed="1/250",
            aperture="f/5.6",
            exposure_compensation="",
            filter="",
            notes="",
            status=ExposureStatus.ACTIVE,
            created_at=now_iso,
            updated_at=now_iso,
        )
        deps.repository.commit_batch(
            WriteBatch(photo_sessions=(session,), exposures=(exposure,))
        )

        # REQ-017: Kit con sesiones bloquea cambio de cuerpo
        with pytest.raises(StructuralEditLockedError):
            save_kit(
                deps,
                KitInput(
                    name="Kit bloqueo",
                    body_id=body_2.id,
                    default_lens_id=lens_1.id,
                    additional_lens_ids=(lens_2.id,),
                    accessory_ids=(),
                    notes="",
                ),
                record_id=kit.id,
            )

        # REQ-017: Kit bloquea retirar un lente usado en una exposición activa de sesión en curso
        with pytest.raises(StructuralEditLockedError):
            save_kit(
                deps,
                KitInput(
                    name="Kit bloqueo",
                    body_id=body_1.id,
                    default_lens_id=lens_1.id,
                    additional_lens_ids=(),
                    accessory_ids=(),
                    notes="",
                ),
                record_id=kit.id,
            )
    finally:
        deps.repository.close()


def test_archive_reactivate_and_not_found_errors(tmp_path: Path) -> None:
    """Verifica archivo/reactivación para los 4 tipos de entidad y errores NOT_FOUND."""
    _db_url, deps = _bootstrap_deps(tmp_path)
    analog_fmt, _digital_fmt, mount_a, _mount_b, acc_type = _pick_catalog_refs(deps)

    try:
        body = save_camera_body(
            deps,
            CameraBodyInput(
                brand="Leica",
                model="M6",
                nickname="",
                serial_number="L6",
                camera_type=CameraType.RANGEFINDER,
                technology=BodyTechnology.ANALOG,
                compatible_format_ids=(analog_fmt,),
                interchangeable_lens=True,
                mount_id=mount_a,
                fixed_lens=None,
                notes="",
            ),
        )
        lens = save_lens(
            deps,
            LensInput(
                brand="Leica",
                model="Summicron 35mm f/2",
                focal_length_min_mm=35.0,
                focal_length_max_mm=35.0,
                max_aperture=2.0,
                min_aperture=16.0,
                mount_id=mount_a,
                focus_type=FocusType.MF,
                filter_diameter_mm=39.0,
                notes="",
            ),
        )
        accessory = save_accessory(
            deps,
            AccessoryInput(
                name="Parasol 39mm",
                accessory_type_id=acc_type,
                compatible_body_ids=(body.id,),
                notes="",
            ),
        )
        kit = save_kit(
            deps,
            KitInput(
                name="Kit M6",
                body_id=body.id,
                default_lens_id=lens.id,
                additional_lens_ids=(),
                accessory_ids=(accessory.id,),
                notes="",
            ),
        )

        targets: tuple[tuple[GearEntityKind, str], ...] = (
            ("camera_bodies", body.id),
            ("lenses", lens.id),
            ("accessories", accessory.id),
            ("kits", kit.id),
        )
        for entity, record_id in targets:
            archived = set_gear_or_kit_status(deps, entity, record_id, RecordStatus.ARCHIVED)
            assert archived.status == RecordStatus.ARCHIVED
            reactivated = set_gear_or_kit_status(deps, entity, record_id, RecordStatus.ACTIVE)
            assert reactivated.status == RecordStatus.ACTIVE

            with pytest.raises(EntityNotFoundError):
                set_gear_or_kit_status(deps, entity, "id-inexistente", RecordStatus.ARCHIVED)

        with pytest.raises(EntityNotFoundError):
            save_camera_body(
                deps,
                CameraBodyInput(
                    brand="X",
                    model="Y",
                    nickname="",
                    serial_number="",
                    camera_type=CameraType.SLR,
                    technology=BodyTechnology.ANALOG,
                    compatible_format_ids=(analog_fmt,),
                    interchangeable_lens=True,
                    mount_id=mount_a,
                    fixed_lens=None,
                    notes="",
                ),
                record_id="missing-body",
            )
    finally:
        deps.repository.close()
