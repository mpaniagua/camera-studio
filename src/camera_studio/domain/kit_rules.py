"""Reglas puras de dominio para composición, validación y edición de Kits.

Implementa la invariante INV-04: compatibilidad estricta de monturas, cuerpos
de lente fijo sin lentes externos, accesorios con compatibilidad M:N explícita
y protección estructural ante sesiones activas o históricas.

See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from camera_studio.domain.errors import (
    EntityNotFoundError,
    KitCompatibilityError,
    StructuralEditLockedError,
    ValidationError,
)
from camera_studio.domain.types import (
    Accessory,
    CameraBody,
    EntityId,
    Exposure,
    ExposureStatus,
    IsoTimestamp,
    Kit,
    Lens,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)


@dataclass(frozen=True, slots=True)
class KitInput:
    """Datos de entrada validables para crear o actualizar un Kit.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
    """

    name: str
    body_id: EntityId
    default_lens_id: EntityId | None
    additional_lens_ids: tuple[EntityId, ...]
    accessory_ids: tuple[EntityId, ...]
    notes: str


@dataclass(frozen=True, slots=True)
class ValidatedKitComposition:
    """Resultado normalizado de validar la composición de un Kit.

    See: REQ-014, REQ-015, REQ-016, INV-04
    """

    body: CameraBody
    normalized_additional_lens_ids: tuple[EntityId, ...]
    normalized_accessory_ids: tuple[EntityId, ...]


def get_kit_lens_ids(kit: Kit) -> tuple[EntityId, ...]:
    """Devuelve la tupla ordenada de lentes pertenecientes a un Kit.

    Incluye primero ``default_lens_id`` seguido de ``additional_lens_ids``, o
    una tupla vacía cuando el Kit corresponde a un cuerpo de lente fijo.

    See: REQ-015, REQ-017, INV-04, INV-05
    """
    if kit.default_lens_id is None:
        return ()
    return (kit.default_lens_id, *kit.additional_lens_ids)


def validate_kit_composition(
    data: KitInput,
    bodies: Sequence[CameraBody],
    lenses: Sequence[Lens],
    accessories: Sequence[Accessory],
    *,
    require_active_entities: bool,
) -> ValidatedKitComposition:
    """Valida la compatibilidad estricta de cuerpo, lentes y accesorios (INV-04).

    See: REQ-014, REQ-015, REQ-016, REQ-018, INV-04
        (AC-014.1, AC-015.1, AC-015.2, AC-015.3, AC-016.1, AC-018.1)
    """
    if not data.name.strip():
        raise ValidationError(
            "El nombre del kit no puede estar vacío.",
            {"field": "name"},
        )

    body_map = {body.id: body for body in bodies}
    body = body_map.get(data.body_id)
    if body is None:
        raise EntityNotFoundError("cuerpo de cámara", data.body_id)

    if require_active_entities and body.status != RecordStatus.ACTIVE:
        raise ValidationError(
            f"El cuerpo '{body.brand} {body.model}' no está activo.",
            {"body_id": body.id, "status": str(body.status)},
        )

    lens_map = {lens.id: lens for lens in lenses}
    normalized_additional: list[EntityId] = []

    if body.interchangeable_lens:
        if data.default_lens_id is None:
            raise KitCompatibilityError(
                "Un cuerpo de lentes intercambiables exige un lente por defecto.",
                {"body_id": body.id},
            )

        default_lens = lens_map.get(data.default_lens_id)
        if default_lens is None:
            raise EntityNotFoundError("lente", data.default_lens_id)

        if require_active_entities and default_lens.status != RecordStatus.ACTIVE:
            raise ValidationError(
                f"El lente por defecto '{default_lens.brand} {default_lens.model}' no está activo.",
                {"lens_id": default_lens.id, "status": str(default_lens.status)},
            )

        if default_lens.mount_id != body.mount_id:
            raise KitCompatibilityError(
                f"El lente '{default_lens.brand} {default_lens.model}' no es compatible "
                f"con la montura del cuerpo '{body.brand} {body.model}'.",
                {
                    "body_id": body.id,
                    "body_mount_id": body.mount_id,
                    "lens_id": default_lens.id,
                    "lens_mount_id": default_lens.mount_id,
                },
            )

        seen_additional: set[EntityId] = set()
        for lens_id in data.additional_lens_ids:
            if lens_id == data.default_lens_id:
                raise ValidationError(
                    "El lente por defecto no puede repetirse en los lentes adicionales.",
                    {"lens_id": lens_id},
                )
            if lens_id in seen_additional:
                raise ValidationError(
                    "La lista de lentes adicionales contiene identificadores duplicados.",
                    {"lens_id": lens_id},
                )
            lens = lens_map.get(lens_id)
            if lens is None:
                raise EntityNotFoundError("lente", lens_id)
            if require_active_entities and lens.status != RecordStatus.ACTIVE:
                raise ValidationError(
                    f"El lente adicional '{lens.brand} {lens.model}' no está activo.",
                    {"lens_id": lens.id, "status": str(lens.status)},
                )
            if lens.mount_id != body.mount_id:
                raise KitCompatibilityError(
                    f"El lente '{lens.brand} {lens.model}' no es compatible "
                    f"con la montura del cuerpo '{body.brand} {body.model}'.",
                    {
                        "body_id": body.id,
                        "body_mount_id": body.mount_id,
                        "lens_id": lens.id,
                        "lens_mount_id": lens.mount_id,
                    },
                )
            seen_additional.add(lens_id)
            normalized_additional.append(lens_id)
    elif data.default_lens_id is not None or len(data.additional_lens_ids) > 0:
        raise KitCompatibilityError(
            f"El cuerpo de lente fijo '{body.brand} {body.model}' no admite lentes externos.",
            {"body_id": body.id},
        )

    accessory_map = {acc.id: acc for acc in accessories}
    normalized_accessories: list[EntityId] = []
    seen_accessories: set[EntityId] = set()

    for accessory_id in data.accessory_ids:
        if accessory_id in seen_accessories:
            continue
        accessory = accessory_map.get(accessory_id)
        if accessory is None:
            raise EntityNotFoundError("accesorio", accessory_id)
        if require_active_entities and accessory.status != RecordStatus.ACTIVE:
            raise ValidationError(
                f"El accesorio '{accessory.name}' no está activo.",
                {"accessory_id": accessory.id, "status": str(accessory.status)},
            )
        if body.id not in accessory.compatible_body_ids:
            raise KitCompatibilityError(
                f"El accesorio '{accessory.name}' no es compatible con el cuerpo "
                f"'{body.brand} {body.model}'.",
                {"body_id": body.id, "accessory_id": accessory.id},
            )
        seen_accessories.add(accessory_id)
        normalized_accessories.append(accessory_id)

    return ValidatedKitComposition(
        body=body,
        normalized_additional_lens_ids=tuple(normalized_additional),
        normalized_accessory_ids=tuple(normalized_accessories),
    )


def create_kit(
    id: EntityId,
    data: KitInput,
    bodies: Sequence[CameraBody],
    lenses: Sequence[Lens],
    accessories: Sequence[Accessory],
    now_iso: IsoTimestamp,
) -> Kit:
    """Crea un nuevo Kit en estado Activo tras validar compatibilidad (INV-04).

    See: REQ-014, REQ-015, REQ-016, REQ-018, INV-04
        (AC-014.1, AC-015.1, AC-015.2, AC-015.3, AC-016.1, AC-018.1)
    """
    validated = validate_kit_composition(
        data,
        bodies,
        lenses,
        accessories,
        require_active_entities=True,
    )
    default_lens_id = data.default_lens_id if validated.body.interchangeable_lens else None
    return Kit(
        id=id,
        name=data.name.strip(),
        body_id=validated.body.id,
        default_lens_id=default_lens_id,
        additional_lens_ids=validated.normalized_additional_lens_ids,
        accessory_ids=validated.normalized_accessory_ids,
        notes=data.notes.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_kit(
    current: Kit,
    data: KitInput,
    bodies: Sequence[CameraBody],
    lenses: Sequence[Lens],
    accessories: Sequence[Accessory],
    sessions: Sequence[PhotoSession],
    exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> Kit:
    """Actualiza un Kit protegiendo el historial y las sesiones en curso.

    Bloquea el cambio de cuerpo si el Kit tiene cualquier sesión asociada y
    bloquea retirar lentes referenciados por exposiciones activas en sesiones
    en curso.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
        (AC-017.1, AC-017.2)
    """
    kit_sessions = [session for session in sessions if session.kit_id == current.id]
    if kit_sessions and data.body_id != current.body_id:
        raise StructuralEditLockedError(
            "No se puede cambiar el cuerpo de un kit que ya tiene sesiones asociadas.",
            {"kit_id": current.id, "current_body_id": current.body_id, "new_body_id": data.body_id},
        )

    validated = validate_kit_composition(
        data,
        bodies,
        lenses,
        accessories,
        require_active_entities=False,
    )

    if data.body_id != current.body_id and validated.body.status != RecordStatus.ACTIVE:
        raise ValidationError(
            f"El nuevo cuerpo '{validated.body.brand} {validated.body.model}' no está activo.",
            {"body_id": validated.body.id, "status": str(validated.body.status)},
        )

    new_default_lens_id = data.default_lens_id if validated.body.interchangeable_lens else None
    new_lens_ids: set[EntityId] = (
        {new_default_lens_id, *validated.normalized_additional_lens_ids}
        if new_default_lens_id is not None
        else set()
    )
    previous_lens_ids = set(get_kit_lens_ids(current))
    added_lens_ids = new_lens_ids - previous_lens_ids
    if added_lens_ids:
        lens_map = {lens.id: lens for lens in lenses}
        for lens_id in added_lens_ids:
            lens = lens_map[lens_id]
            if lens.status != RecordStatus.ACTIVE:
                raise ValidationError(
                    f"El nuevo lente '{lens.brand} {lens.model}' no está activo.",
                    {"lens_id": lens.id, "status": str(lens.status)},
                )

    previous_accessory_ids = set(current.accessory_ids)
    added_accessory_ids = set(validated.normalized_accessory_ids) - previous_accessory_ids
    if added_accessory_ids:
        accessory_map = {acc.id: acc for acc in accessories}
        for accessory_id in added_accessory_ids:
            accessory = accessory_map[accessory_id]
            if accessory.status != RecordStatus.ACTIVE:
                raise ValidationError(
                    f"El nuevo accesorio '{accessory.name}' no está activo.",
                    {"accessory_id": accessory.id, "status": str(accessory.status)},
                )

    active_session_ids = {
        session.id for session in kit_sessions if session.status == SessionStatus.IN_PROGRESS
    }
    if active_session_ids:
        lenses_in_active_sessions = {
            exposure.lens_id
            for exposure in exposures
            if exposure.session_id in active_session_ids
            and exposure.status == ExposureStatus.ACTIVE
            and exposure.lens_id is not None
        }
        removed_in_use = sorted(lenses_in_active_sessions - new_lens_ids)
        if removed_in_use:
            raise StructuralEditLockedError(
                "No se pueden retirar lentes utilizados en exposiciones activas de sesiones "
                "en curso.",
                {"kit_id": current.id, "locked_lens_ids": removed_in_use},
            )

    return Kit(
        id=current.id,
        name=data.name.strip(),
        body_id=validated.body.id,
        default_lens_id=new_default_lens_id,
        additional_lens_ids=validated.normalized_additional_lens_ids,
        accessory_ids=validated.normalized_accessory_ids,
        notes=data.notes.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )
