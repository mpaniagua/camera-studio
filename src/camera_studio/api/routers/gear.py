"""Router REST para inventario de equipo propio y composición de Kits.

Expone endpoints síncronos bajo ``/api/v1`` para cuerpos de cámara, lentes
intercambiables, accesorios con compatibilidad M:N explícita y Kits validados.
Cumple estrictamente ``INV-07`` (sin rutas ``DELETE``; solo archivo/reactivación
mediante ``PATCH .../{id}/status``).

See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    AccessoryRequest,
    AccessoryResponse,
    CameraBodyRequest,
    CameraBodyResponse,
    KitRequest,
    KitResponse,
    LensRequest,
    LensResponse,
    RecordStatusPatchRequest,
)
from camera_studio.application.gear_use_cases import (
    save_accessory,
    save_camera_body,
    save_kit,
    save_lens,
    set_gear_or_kit_status,
)
from camera_studio.application.selectors import (
    select_compatible_accessories_for_body,
    select_compatible_lenses_for_body,
    select_filtered_gear,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.gear_rules import (
    AccessoryInput,
    CameraBodyInput,
    LensInput,
)
from camera_studio.domain.kit_rules import KitInput
from camera_studio.domain.types import (
    BodyTechnology,
    EntityId,
    FixedLensSpec,
    RecordStatus,
)

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]

router = APIRouter(prefix="/api/v1", tags=["Equipo y Kits"])


def _to_camera_body_input(payload: CameraBodyRequest) -> CameraBodyInput:
    fixed_lens = (
        FixedLensSpec(
            focal_length_mm=payload.fixed_lens.focal_length_mm,
            max_aperture=payload.fixed_lens.max_aperture,
        )
        if payload.fixed_lens is not None
        else None
    )
    return CameraBodyInput(
        brand=payload.brand,
        model=payload.model,
        nickname=payload.nickname,
        serial_number=payload.serial_number,
        camera_type=payload.camera_type,
        technology=payload.technology,
        compatible_format_ids=tuple(payload.compatible_format_ids),
        interchangeable_lens=payload.interchangeable_lens,
        mount_id=payload.mount_id,
        fixed_lens=fixed_lens,
        notes=payload.notes,
    )


def _to_lens_input(payload: LensRequest) -> LensInput:
    return LensInput(
        brand=payload.brand,
        model=payload.model,
        focal_length_min_mm=payload.focal_length_min_mm,
        focal_length_max_mm=payload.focal_length_max_mm,
        max_aperture=payload.max_aperture,
        min_aperture=payload.min_aperture,
        mount_id=payload.mount_id,
        focus_type=payload.focus_type,
        filter_diameter_mm=payload.filter_diameter_mm,
        notes=payload.notes,
    )


def _to_accessory_input(payload: AccessoryRequest) -> AccessoryInput:
    return AccessoryInput(
        name=payload.name,
        accessory_type_id=payload.accessory_type_id,
        compatible_body_ids=tuple(payload.compatible_body_ids),
        notes=payload.notes,
    )


def _to_kit_input(payload: KitRequest) -> KitInput:
    return KitInput(
        name=payload.name,
        body_id=payload.body_id,
        default_lens_id=payload.default_lens_id,
        additional_lens_ids=tuple(payload.additional_lens_ids),
        accessory_ids=tuple(payload.accessory_ids),
        notes=payload.notes,
    )


# ============================================================================
# Cuerpos / Cámaras
# ============================================================================


@router.get("/bodies", response_model=list[CameraBodyResponse])
def list_bodies(
    deps: Deps,
    query: str = "",
    include_archived: bool = False,
    technology: BodyTechnology | None = None,
    mount_id: EntityId | None = None,
) -> list[CameraBodyResponse]:
    """Lista cuerpos de cámara filtrados por texto, estado, tecnología y montura.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    dataset = deps.repository.load_dataset()
    result = select_filtered_gear(
        dataset,
        query=query,
        include_archived=include_archived,
        technology=technology,
        mount_id=mount_id,
    )
    return [CameraBodyResponse.model_validate(body) for body in result.bodies]


@router.post(
    "/bodies",
    response_model=CameraBodyResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_body(
    payload: CameraBodyRequest,
    deps: Deps,
) -> CameraBodyResponse:
    """Crea un nuevo cuerpo de cámara validando tecnología, formatos y óptica.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    body = save_camera_body(deps, _to_camera_body_input(payload))
    return CameraBodyResponse.model_validate(body)


@router.put("/bodies/{body_id}", response_model=CameraBodyResponse)
def update_body(
    body_id: EntityId,
    payload: CameraBodyRequest,
    deps: Deps,
) -> CameraBodyResponse:
    """Actualiza un cuerpo de cámara respetando bloqueos estructurales.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    body = save_camera_body(deps, _to_camera_body_input(payload), record_id=body_id)
    return CameraBodyResponse.model_validate(body)


@router.patch("/bodies/{body_id}/status", response_model=CameraBodyResponse)
def patch_body_status(
    body_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> CameraBodyResponse:
    """Archiva o reactiva un cuerpo de cámara sin borrado físico.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    body = set_gear_or_kit_status(deps, "camera_bodies", body_id, payload.status)
    return CameraBodyResponse.model_validate(body)


# ============================================================================
# Lentes Intercambiables
# ============================================================================


@router.get("/lenses", response_model=list[LensResponse])
def list_lenses(
    deps: Deps,
    query: str = "",
    include_archived: bool = False,
    mount_id: EntityId | None = None,
    compatible_body_id: EntityId | None = None,
) -> list[LensResponse]:
    """Lista lentes filtrados por texto, estado, montura o compatibilidad con cuerpo.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    dataset = deps.repository.load_dataset()
    if compatible_body_id is not None:
        normalized_query = query.strip().casefold()
        compatible = select_compatible_lenses_for_body(
            dataset,
            compatible_body_id,
            include_archived=include_archived,
        )
        lenses = tuple(
            lens
            for lens in compatible
            if (mount_id is None or lens.mount_id == mount_id)
            and (
                not normalized_query
                or normalized_query in lens.brand.casefold()
                or normalized_query in lens.model.casefold()
                or normalized_query in lens.notes.casefold()
            )
        )
    else:
        lenses = select_filtered_gear(
            dataset,
            query=query,
            include_archived=include_archived,
            mount_id=mount_id,
        ).lenses
    return [LensResponse.model_validate(lens) for lens in lenses]


@router.post(
    "/lenses",
    response_model=LensResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_lens(
    payload: LensRequest,
    deps: Deps,
) -> LensResponse:
    """Crea un nuevo lente intercambiable validando óptica y montura.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    lens = save_lens(deps, _to_lens_input(payload))
    return LensResponse.model_validate(lens)


@router.put("/lenses/{lens_id}", response_model=LensResponse)
def update_lens(
    lens_id: EntityId,
    payload: LensRequest,
    deps: Deps,
) -> LensResponse:
    """Actualiza un lente intercambiable respetando bloqueos estructurales.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    lens = save_lens(deps, _to_lens_input(payload), record_id=lens_id)
    return LensResponse.model_validate(lens)


@router.patch("/lenses/{lens_id}/status", response_model=LensResponse)
def patch_lens_status(
    lens_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> LensResponse:
    """Archiva o reactiva un lente intercambiable sin borrado físico.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    lens = set_gear_or_kit_status(deps, "lenses", lens_id, payload.status)
    return LensResponse.model_validate(lens)


# ============================================================================
# Accesorios
# ============================================================================


@router.get("/accessories", response_model=list[AccessoryResponse])
def list_accessories(
    deps: Deps,
    query: str = "",
    include_archived: bool = False,
    accessory_type_id: EntityId | None = None,
    compatible_body_id: EntityId | None = None,
) -> list[AccessoryResponse]:
    """Lista accesorios filtrados por texto, estado, tipo o cuerpo compatible.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    dataset = deps.repository.load_dataset()
    if compatible_body_id is not None:
        normalized_query = query.strip().casefold()
        compatible = select_compatible_accessories_for_body(
            dataset,
            compatible_body_id,
            include_archived=include_archived,
        )
        accessories = tuple(
            accessory
            for accessory in compatible
            if (accessory_type_id is None or accessory.accessory_type_id == accessory_type_id)
            and (
                not normalized_query
                or normalized_query in accessory.name.casefold()
                or normalized_query in accessory.notes.casefold()
            )
        )
    else:
        accessories = select_filtered_gear(
            dataset,
            query=query,
            include_archived=include_archived,
            accessory_type_id=accessory_type_id,
        ).accessories
    return [AccessoryResponse.model_validate(accessory) for accessory in accessories]


@router.post(
    "/accessories",
    response_model=AccessoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_accessory(
    payload: AccessoryRequest,
    deps: Deps,
) -> AccessoryResponse:
    """Crea un nuevo accesorio con compatibilidad explícita M:N de cuerpos.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    accessory = save_accessory(deps, _to_accessory_input(payload))
    return AccessoryResponse.model_validate(accessory)


@router.put("/accessories/{accessory_id}", response_model=AccessoryResponse)
def update_accessory(
    accessory_id: EntityId,
    payload: AccessoryRequest,
    deps: Deps,
) -> AccessoryResponse:
    """Actualiza un accesorio y su lista explícita de cuerpos compatibles.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    accessory = save_accessory(deps, _to_accessory_input(payload), record_id=accessory_id)
    return AccessoryResponse.model_validate(accessory)


@router.patch("/accessories/{accessory_id}/status", response_model=AccessoryResponse)
def patch_accessory_status(
    accessory_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> AccessoryResponse:
    """Archiva o reactiva un accesorio sin borrado físico.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    accessory = set_gear_or_kit_status(deps, "accessories", accessory_id, payload.status)
    return AccessoryResponse.model_validate(accessory)


# ============================================================================
# Kits
# ============================================================================


@router.get("/kits", response_model=list[KitResponse])
def list_kits(
    deps: Deps,
    query: str = "",
    include_archived: bool = False,
    body_id: EntityId | None = None,
) -> list[KitResponse]:
    """Lista Kits filtrados por texto, estado y cuerpo de cámara asociado.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    dataset = deps.repository.load_dataset()
    normalized_query = query.strip().casefold()
    kits = [
        kit
        for kit in dataset.kits
        if (include_archived or kit.status is RecordStatus.ACTIVE)
        and (body_id is None or kit.body_id == body_id)
        and (
            not normalized_query
            or normalized_query in kit.name.casefold()
            or normalized_query in kit.notes.casefold()
        )
    ]
    return [KitResponse.model_validate(kit) for kit in kits]


@router.post(
    "/kits",
    response_model=KitResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_kit(
    payload: KitRequest,
    deps: Deps,
) -> KitResponse:
    """Crea un nuevo Kit reutilizable validando compatibilidad estricta (INV-04).

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    kit = save_kit(deps, _to_kit_input(payload))
    return KitResponse.model_validate(kit)


@router.put("/kits/{kit_id}", response_model=KitResponse)
def update_kit(
    kit_id: EntityId,
    payload: KitRequest,
    deps: Deps,
) -> KitResponse:
    """Actualiza un Kit respetando compatibilidad INV-04 y bloqueos de historial.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    kit = save_kit(deps, _to_kit_input(payload), record_id=kit_id)
    return KitResponse.model_validate(kit)


@router.patch("/kits/{kit_id}/status", response_model=KitResponse)
def patch_kit_status(
    kit_id: EntityId,
    payload: RecordStatusPatchRequest,
    deps: Deps,
) -> KitResponse:
    """Archiva o reactiva un Kit sin borrado físico.

    See: REQ-008..REQ-018 (AC-008.1..AC-018.1), INV-04, INV-07
    """
    kit = set_gear_or_kit_status(deps, "kits", kit_id, payload.status)
    return KitResponse.model_validate(kit)
