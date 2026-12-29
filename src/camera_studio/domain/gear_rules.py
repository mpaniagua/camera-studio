"""Reglas puras de dominio para el inventario de equipo propio (Camera Studio).

Cubre creación, edición, validaciones ópticas/estructurales y bloqueo de
cambios sobre cuerpos, lentes y accesorios ya referenciados.

See: REQ-008, REQ-009, REQ-010, REQ-011, REQ-012, REQ-013,
    AC-008.1, AC-008.2, AC-009.1, AC-009.2, AC-010.1, AC-010.2, AC-010.3,
    AC-011.1, AC-011.2, AC-012.1, AC-013.1, INV-04
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from camera_studio.domain.errors import (
    EntityNotFoundError,
    StructuralEditLockedError,
    ValidationError,
)
from camera_studio.domain.types import (
    Accessory,
    AccessoryType,
    BodyTechnology,
    CameraBody,
    CameraType,
    EntityId,
    Exposure,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    IsoTimestamp,
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
)

_ANALOG_FORMAT_CATEGORIES: frozenset[FormatCategory] = frozenset(
    {
        FormatCategory.MM35,
        FormatCategory.MEDIUM_120,
        FormatCategory.LARGE_FORMAT,
    }
)


@dataclass(frozen=True, slots=True)
class CameraBodyInput:
    """Datos de entrada para crear o actualizar un cuerpo de cámara.

    See: REQ-008, REQ-009, REQ-010 (AC-008.1, AC-008.2, AC-009.1, AC-009.2)
    """

    brand: str
    model: str
    nickname: str
    serial_number: str
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: tuple[EntityId, ...]
    interchangeable_lens: bool
    mount_id: EntityId | None
    fixed_lens: FixedLensSpec | None
    notes: str


@dataclass(frozen=True, slots=True)
class LensInput:
    """Datos de entrada para crear o actualizar un lente intercambiable.

    See: REQ-010, REQ-011 (AC-010.3, AC-011.1, AC-011.2)
    """

    brand: str
    model: str
    focal_length_min_mm: float
    focal_length_max_mm: float
    max_aperture: float
    min_aperture: float | None
    mount_id: EntityId
    focus_type: FocusType
    filter_diameter_mm: float | None
    notes: str


@dataclass(frozen=True, slots=True)
class AccessoryInput:
    """Datos de entrada para crear o actualizar un accesorio fotográfico.

    See: REQ-012, REQ-013 (AC-012.1, AC-013.1)
    """

    name: str
    accessory_type_id: EntityId
    compatible_body_ids: tuple[EntityId, ...]
    notes: str


def _dedupe_preserve_order(items: Sequence[EntityId]) -> tuple[EntityId, ...]:
    seen: set[EntityId] = set()
    result: list[EntityId] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return tuple(result)


def _require_non_empty(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValidationError(f"El campo '{field_label}' es obligatorio y no puede estar vacío.")
    return cleaned


def _validate_positive_finite(value: float, field_label: str) -> float:
    if not math.isfinite(value) or value <= 0:
        raise ValidationError(
            f"El campo '{field_label}' debe ser un número finito mayor que 0."
        )
    return value


def _validate_compatible_formats(
    format_ids: Sequence[EntityId],
    technology: BodyTechnology,
    formats: Sequence[NegativeFormat],
    preserved_ids: frozenset[EntityId],
) -> tuple[EntityId, ...]:
    deduped = _dedupe_preserve_order(format_ids)
    if not deduped:
        raise ValidationError(
            "El cuerpo de cámara debe declarar al menos un formato compatible."
        )

    formats_by_id = {fmt.id: fmt for fmt in formats}
    for format_id in deduped:
        fmt = formats_by_id.get(format_id)
        if fmt is None:
            raise EntityNotFoundError("el formato de negativo/sensor", format_id)

        if format_id not in preserved_ids and fmt.status != RecordStatus.ACTIVE:
            raise ValidationError(
                f"El formato '{fmt.name}' está archivado y no puede asignarse "
                "como nueva referencia."
            )

        if technology == BodyTechnology.ANALOG and fmt.category not in _ANALOG_FORMAT_CATEGORIES:
            raise ValidationError(
                f"Incompatibilidad de tecnología: un cuerpo analógico no puede usar el formato "
                f"'{fmt.name}' ({fmt.category.value})."
            )
        if technology == BodyTechnology.DIGITAL and fmt.category != FormatCategory.DIGITAL:
            raise ValidationError(
                f"Incompatibilidad de tecnología: un cuerpo digital no puede usar el formato "
                f"'{fmt.name}' ({fmt.category.value})."
            )

    return deduped


def _validate_lens_mount_ref(
    mount_id: EntityId,
    mounts: Sequence[LensMount],
    preserved_mount_id: EntityId | None,
) -> LensMount:
    mounts_by_id = {mount.id: mount for mount in mounts}
    mount = mounts_by_id.get(mount_id)
    if mount is None:
        raise EntityNotFoundError("la montura de lente", mount_id)
    if mount_id != preserved_mount_id and mount.status != RecordStatus.ACTIVE:
        raise ValidationError(
            f"La montura '{mount.name}' está archivada y no puede asignarse como nueva referencia."
        )
    return mount


def _validate_body_lens_config(
    interchangeable_lens: bool,
    mount_id: EntityId | None,
    fixed_lens: FixedLensSpec | None,
    mounts: Sequence[LensMount],
    preserved_mount_id: EntityId | None,
) -> tuple[EntityId | None, FixedLensSpec | None]:
    if interchangeable_lens:
        if mount_id is None or not mount_id.strip():
            raise ValidationError(
                "Un cuerpo con lentes intercambiables exige seleccionar una montura obligatoria."
            )
        if fixed_lens is not None:
            raise ValidationError(
                "Un cuerpo con lentes intercambiables no debe incluir "
                "especificaciones de lente fijo."
            )
        _validate_lens_mount_ref(mount_id, mounts, preserved_mount_id)
        return (mount_id, None)

    if mount_id is not None:
        raise ValidationError(
            "Un cuerpo de lente fijo no debe tener una montura de lente intercambiable asignada."
        )
    if fixed_lens is None:
        raise ValidationError(
            "Un cuerpo de lente fijo exige las especificaciones del lente integrado "
            "(distancia focal y apertura máxima)."
        )
    focal = _validate_positive_finite(fixed_lens.focal_length_mm, "focal del lente fijo (mm)")
    max_ap = _validate_positive_finite(fixed_lens.max_aperture, "apertura máxima del lente fijo")
    return (None, FixedLensSpec(focal_length_mm=focal, max_aperture=max_ap))


def _validate_lens_optics(data: LensInput) -> None:
    focal_min = _validate_positive_finite(data.focal_length_min_mm, "distancia focal mínima (mm)")
    focal_max = _validate_positive_finite(data.focal_length_max_mm, "distancia focal máxima (mm)")
    if focal_min > focal_max:
        raise ValidationError(
            "La distancia focal mínima no puede ser mayor que la distancia focal máxima."
        )

    max_aperture = _validate_positive_finite(data.max_aperture, "apertura máxima")
    if data.min_aperture is not None:
        min_aperture = _validate_positive_finite(data.min_aperture, "apertura mínima")
        if min_aperture < max_aperture:
            raise ValidationError(
                "La apertura mínima (número f mayor) no puede ser menor que la apertura máxima."
            )

    if data.filter_diameter_mm is not None:
        _validate_positive_finite(data.filter_diameter_mm, "diámetro de filtro (mm)")


def _validate_accessory_refs(
    accessory_type_id: EntityId,
    compatible_body_ids: Sequence[EntityId],
    accessory_types: Sequence[AccessoryType],
    bodies: Sequence[CameraBody],
    preserved_type_id: EntityId | None,
) -> tuple[EntityId, ...]:
    types_by_id = {acc_type.id: acc_type for acc_type in accessory_types}
    acc_type = types_by_id.get(accessory_type_id)
    if acc_type is None:
        raise EntityNotFoundError("el tipo de accesorio", accessory_type_id)
    if accessory_type_id != preserved_type_id and acc_type.status != RecordStatus.ACTIVE:
        raise ValidationError(
            f"El tipo de accesorio '{acc_type.name}' está archivado y no puede asignarse "
            "como nueva referencia."
        )

    deduped_body_ids = _dedupe_preserve_order(compatible_body_ids)
    body_ids = {body.id for body in bodies}
    for body_id in deduped_body_ids:
        if body_id not in body_ids:
            raise EntityNotFoundError("el cuerpo de cámara", body_id)

    return deduped_body_ids


def is_body_structurally_locked(
    body_id: EntityId,
    kits: Sequence[Kit],
    sessions: Sequence[PhotoSession],
) -> bool:
    """Indica si un cuerpo tiene bloqueo estructural por kits o sesiones asociadas.

    See: REQ-010 (AC-010.1, AC-010.2)
    """
    return any(kit.body_id == body_id for kit in kits) or any(
        session.body_id == body_id for session in sessions
    )


def is_lens_structurally_locked(
    lens_id: EntityId,
    kits: Sequence[Kit],
    exposures: Sequence[Exposure],
) -> bool:
    """Indica si un lente tiene bloqueo estructural por kits o exposiciones asociadas.

    See: REQ-010 (AC-010.3)
    """
    for kit in kits:
        if kit.default_lens_id == lens_id or lens_id in kit.additional_lens_ids:
            return True
    return any(exposure.lens_id == lens_id for exposure in exposures)


def create_camera_body(
    id: EntityId,
    data: CameraBodyInput,
    formats: Sequence[NegativeFormat],
    mounts: Sequence[LensMount],
    now_iso: IsoTimestamp,
) -> CameraBody:
    """Crea un nuevo cuerpo de cámara validando tecnología, formatos y montura/lente fijo.

    See: REQ-008, REQ-009 (AC-008.1, AC-008.2, AC-009.1, AC-009.2)
    """
    brand = _require_non_empty(data.brand, "marca")
    model = _require_non_empty(data.model, "modelo")
    compatible_format_ids = _validate_compatible_formats(
        data.compatible_format_ids,
        data.technology,
        formats,
        preserved_ids=frozenset(),
    )
    mount_id, fixed_lens = _validate_body_lens_config(
        data.interchangeable_lens,
        data.mount_id,
        data.fixed_lens,
        mounts,
        preserved_mount_id=None,
    )
    return CameraBody(
        id=id,
        brand=brand,
        model=model,
        nickname=data.nickname.strip(),
        serial_number=data.serial_number.strip(),
        camera_type=data.camera_type,
        technology=data.technology,
        compatible_format_ids=compatible_format_ids,
        interchangeable_lens=data.interchangeable_lens,
        mount_id=mount_id,
        fixed_lens=fixed_lens,
        notes=data.notes.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_camera_body(
    current: CameraBody,
    data: CameraBodyInput,
    formats: Sequence[NegativeFormat],
    mounts: Sequence[LensMount],
    kits: Sequence[Kit],
    sessions: Sequence[PhotoSession],
    now_iso: IsoTimestamp,
) -> CameraBody:
    """Actualiza un cuerpo de cámara respetando el bloqueo estructural de historial.

    See: REQ-008, REQ-009, REQ-010 (AC-008.2, AC-009.1, AC-009.2, AC-010.1, AC-010.2)
    """
    if is_body_structurally_locked(current.id, kits, sessions):
        locked_changes: list[str] = []
        if data.technology != current.technology:
            locked_changes.append("tecnología")
        if data.interchangeable_lens != current.interchangeable_lens:
            locked_changes.append("tipo de lente (intercambiable/fijo)")
        if data.mount_id != current.mount_id:
            locked_changes.append("montura")
        if locked_changes:
            fields_label = ", ".join(locked_changes)
            raise StructuralEditLockedError(
                f"No se puede modificar ({fields_label}) del cuerpo "
                f"'{current.brand} {current.model}' porque ya está referenciado "
                "en kits o sesiones.",
                {"body_id": current.id, "locked_fields": locked_changes},
            )

    brand = _require_non_empty(data.brand, "marca")
    model = _require_non_empty(data.model, "modelo")
    compatible_format_ids = _validate_compatible_formats(
        data.compatible_format_ids,
        data.technology,
        formats,
        preserved_ids=frozenset(current.compatible_format_ids),
    )
    mount_id, fixed_lens = _validate_body_lens_config(
        data.interchangeable_lens,
        data.mount_id,
        data.fixed_lens,
        mounts,
        preserved_mount_id=current.mount_id,
    )
    return CameraBody(
        id=current.id,
        brand=brand,
        model=model,
        nickname=data.nickname.strip(),
        serial_number=data.serial_number.strip(),
        camera_type=data.camera_type,
        technology=data.technology,
        compatible_format_ids=compatible_format_ids,
        interchangeable_lens=data.interchangeable_lens,
        mount_id=mount_id,
        fixed_lens=fixed_lens,
        notes=data.notes.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


def create_lens(
    id: EntityId,
    data: LensInput,
    mounts: Sequence[LensMount],
    now_iso: IsoTimestamp,
) -> Lens:
    """Crea un nuevo lente intercambiable validando óptica y montura activa.

    See: REQ-011, REQ-013 (AC-011.1, AC-011.2, AC-013.1)
    """
    brand = _require_non_empty(data.brand, "marca")
    model = _require_non_empty(data.model, "modelo")
    _validate_lens_optics(data)
    _validate_lens_mount_ref(data.mount_id, mounts, preserved_mount_id=None)
    return Lens(
        id=id,
        brand=brand,
        model=model,
        focal_length_min_mm=data.focal_length_min_mm,
        focal_length_max_mm=data.focal_length_max_mm,
        max_aperture=data.max_aperture,
        min_aperture=data.min_aperture,
        mount_id=data.mount_id,
        focus_type=data.focus_type,
        filter_diameter_mm=data.filter_diameter_mm,
        notes=data.notes.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_lens(
    current: Lens,
    data: LensInput,
    mounts: Sequence[LensMount],
    kits: Sequence[Kit],
    exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> Lens:
    """Actualiza un lente bloqueando cambios de montura si está referenciado.

    See: REQ-010, REQ-011, REQ-013 (AC-010.3, AC-011.1, AC-011.2, AC-013.1)
    """
    if (
        is_lens_structurally_locked(current.id, kits, exposures)
        and data.mount_id != current.mount_id
    ):
        raise StructuralEditLockedError(
            f"No se puede modificar la montura del lente '{current.brand} {current.model}' "
            "porque ya está referenciado en kits o exposiciones.",
            {"lens_id": current.id, "locked_fields": ["montura"]},
        )

    brand = _require_non_empty(data.brand, "marca")
    model = _require_non_empty(data.model, "modelo")
    _validate_lens_optics(data)
    _validate_lens_mount_ref(data.mount_id, mounts, preserved_mount_id=current.mount_id)
    return Lens(
        id=current.id,
        brand=brand,
        model=model,
        focal_length_min_mm=data.focal_length_min_mm,
        focal_length_max_mm=data.focal_length_max_mm,
        max_aperture=data.max_aperture,
        min_aperture=data.min_aperture,
        mount_id=data.mount_id,
        focus_type=data.focus_type,
        filter_diameter_mm=data.filter_diameter_mm,
        notes=data.notes.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )


def create_accessory(
    id: EntityId,
    data: AccessoryInput,
    accessory_types: Sequence[AccessoryType],
    bodies: Sequence[CameraBody],
    now_iso: IsoTimestamp,
) -> Accessory:
    """Crea un accesorio con lista explícita M:N de cuerpos compatibles.

    See: REQ-012, REQ-013 (AC-012.1, AC-013.1)
    """
    name = _require_non_empty(data.name, "nombre")
    compatible_body_ids = _validate_accessory_refs(
        data.accessory_type_id,
        data.compatible_body_ids,
        accessory_types,
        bodies,
        preserved_type_id=None,
    )
    return Accessory(
        id=id,
        name=name,
        accessory_type_id=data.accessory_type_id,
        compatible_body_ids=compatible_body_ids,
        notes=data.notes.strip(),
        status=RecordStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )


def update_accessory(
    current: Accessory,
    data: AccessoryInput,
    accessory_types: Sequence[AccessoryType],
    bodies: Sequence[CameraBody],
    now_iso: IsoTimestamp,
) -> Accessory:
    """Actualiza un accesorio permitiendo conservar su tipo actual si está archivado.

    See: REQ-012, REQ-013 (AC-012.1, AC-013.1)
    """
    name = _require_non_empty(data.name, "nombre")
    compatible_body_ids = _validate_accessory_refs(
        data.accessory_type_id,
        data.compatible_body_ids,
        accessory_types,
        bodies,
        preserved_type_id=current.accessory_type_id,
    )
    return Accessory(
        id=current.id,
        name=name,
        accessory_type_id=data.accessory_type_id,
        compatible_body_ids=compatible_body_ids,
        notes=data.notes.strip(),
        status=current.status,
        created_at=current.created_at,
        updated_at=now_iso,
    )
