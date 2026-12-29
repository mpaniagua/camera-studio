"""Casos de uso de inventario de equipo propio y composición de Kits.

Orquesta la carga de la instantánea del repositorio, la validación pura en
``domain/gear_rules.py`` y ``domain/kit_rules.py`` y la persistencia atómica
mediante ``StorageRepositoryPort.commit_batch``.

See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
"""

from __future__ import annotations

from dataclasses import replace
from typing import Literal

from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.gear_rules import (
    AccessoryInput,
    CameraBodyInput,
    LensInput,
    create_accessory,
    create_camera_body,
    create_lens,
    update_accessory,
    update_camera_body,
    update_lens,
)
from camera_studio.domain.kit_rules import (
    KitInput,
    create_kit,
    update_kit,
)
from camera_studio.domain.types import (
    Accessory,
    CameraBody,
    EntityId,
    Kit,
    Lens,
    RecordStatus,
)
from camera_studio.infrastructure.ports import WriteBatch

GearEntityKind = Literal["camera_bodies", "lenses", "accessories", "kits"]
GearOrKitRecord = CameraBody | Lens | Accessory | Kit


def save_camera_body(
    deps: AppDependencies,
    data: CameraBodyInput,
    record_id: EntityId | None = None,
) -> CameraBody:
    """Crea o actualiza un cuerpo de cámara validando tecnología y estructura.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
    """
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    if record_id is None:
        record = create_camera_body(
            id=deps.id_generator.generate_id(),
            data=data,
            formats=dataset.negative_formats,
            mounts=dataset.lens_mounts,
            now_iso=now_iso,
        )
    else:
        current = next((item for item in dataset.camera_bodies if item.id == record_id), None)
        if current is None:
            raise EntityNotFoundError("el cuerpo de cámara", record_id)
        record = update_camera_body(
            current=current,
            data=data,
            formats=dataset.negative_formats,
            mounts=dataset.lens_mounts,
            kits=dataset.kits,
            sessions=dataset.photo_sessions,
            now_iso=now_iso,
        )

    deps.repository.commit_batch(WriteBatch(camera_bodies=(record,)))
    return record


def save_lens(
    deps: AppDependencies,
    data: LensInput,
    record_id: EntityId | None = None,
) -> Lens:
    """Crea o actualiza un lente intercambiable validando óptica y montura.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
    """
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    if record_id is None:
        record = create_lens(
            id=deps.id_generator.generate_id(),
            data=data,
            mounts=dataset.lens_mounts,
            now_iso=now_iso,
        )
    else:
        current = next((item for item in dataset.lenses if item.id == record_id), None)
        if current is None:
            raise EntityNotFoundError("el lente", record_id)
        record = update_lens(
            current=current,
            data=data,
            mounts=dataset.lens_mounts,
            kits=dataset.kits,
            exposures=dataset.exposures,
            now_iso=now_iso,
        )

    deps.repository.commit_batch(WriteBatch(lenses=(record,)))
    return record


def save_accessory(
    deps: AppDependencies,
    data: AccessoryInput,
    record_id: EntityId | None = None,
) -> Accessory:
    """Crea o actualiza un accesorio con compatibilidad explícita M:N de cuerpos.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
    """
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    if record_id is None:
        record = create_accessory(
            id=deps.id_generator.generate_id(),
            data=data,
            accessory_types=dataset.accessory_types,
            bodies=dataset.camera_bodies,
            now_iso=now_iso,
        )
    else:
        current = next((item for item in dataset.accessories if item.id == record_id), None)
        if current is None:
            raise EntityNotFoundError("el accesorio", record_id)
        record = update_accessory(
            current=current,
            data=data,
            accessory_types=dataset.accessory_types,
            bodies=dataset.camera_bodies,
            now_iso=now_iso,
        )

    deps.repository.commit_batch(WriteBatch(accessories=(record,)))
    return record


def save_kit(
    deps: AppDependencies,
    data: KitInput,
    record_id: EntityId | None = None,
) -> Kit:
    """Crea o actualiza un Kit reutilizable (incluye creación al vuelo REQ-018).

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
    """
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    if record_id is None:
        record = create_kit(
            id=deps.id_generator.generate_id(),
            data=data,
            bodies=dataset.camera_bodies,
            lenses=dataset.lenses,
            accessories=dataset.accessories,
            now_iso=now_iso,
        )
    else:
        current = next((item for item in dataset.kits if item.id == record_id), None)
        if current is None:
            raise EntityNotFoundError("el kit", record_id)
        record = update_kit(
            current=current,
            data=data,
            bodies=dataset.camera_bodies,
            lenses=dataset.lenses,
            accessories=dataset.accessories,
            sessions=dataset.photo_sessions,
            exposures=dataset.exposures,
            now_iso=now_iso,
        )

    deps.repository.commit_batch(WriteBatch(kits=(record,)))
    return record


def set_gear_or_kit_status(
    deps: AppDependencies,
    entity: GearEntityKind,
    record_id: EntityId,
    status: RecordStatus,
) -> GearOrKitRecord:
    """Archiva o reactiva un cuerpo, lente, accesorio o kit sin borrado físico.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04
    """
    now_iso = deps.clock.now_iso()
    dataset = deps.repository.load_dataset()

    if entity == "camera_bodies":
        body = next((item for item in dataset.camera_bodies if item.id == record_id), None)
        if body is None:
            raise EntityNotFoundError("el cuerpo de cámara", record_id)
        updated_body = replace(body, status=status, updated_at=now_iso)
        deps.repository.commit_batch(WriteBatch(camera_bodies=(updated_body,)))
        return updated_body

    if entity == "lenses":
        lens = next((item for item in dataset.lenses if item.id == record_id), None)
        if lens is None:
            raise EntityNotFoundError("el lente", record_id)
        updated_lens = replace(lens, status=status, updated_at=now_iso)
        deps.repository.commit_batch(WriteBatch(lenses=(updated_lens,)))
        return updated_lens

    if entity == "accessories":
        accessory = next((item for item in dataset.accessories if item.id == record_id), None)
        if accessory is None:
            raise EntityNotFoundError("el accesorio", record_id)
        updated_accessory = replace(accessory, status=status, updated_at=now_iso)
        deps.repository.commit_batch(WriteBatch(accessories=(updated_accessory,)))
        return updated_accessory

    kit = next((item for item in dataset.kits if item.id == record_id), None)
    if kit is None:
        raise EntityNotFoundError("el kit", record_id)
    updated_kit = replace(kit, status=status, updated_at=now_iso)
    deps.repository.commit_batch(WriteBatch(kits=(updated_kit,)))
    return updated_kit
