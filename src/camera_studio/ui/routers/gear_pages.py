"""Rutas SSR para la gestión del inventario de equipo propio (Camera Studio).

Expone las vistas HTML y acciones POST (sin borrado físico, INV-07) para
cuerpos de cámara, lentes intercambiables y accesorios con compatibilidad M:N.
Soporta respuestas parciales HTMX (``hx_partial="gear_list"``) para búsqueda y
filtrado progresivo.

See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
"""

from __future__ import annotations

from typing import Annotated, Final, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.gear_use_cases import (
    GearEntityKind,
    save_accessory,
    save_camera_body,
    save_lens,
    set_gear_or_kit_status,
)
from camera_studio.application.selectors import select_filtered_gear
from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import DomainError
from camera_studio.domain.gear_rules import (
    AccessoryInput,
    CameraBodyInput,
    LensInput,
    is_body_structurally_locked,
    is_lens_structurally_locked,
)
from camera_studio.domain.types import (
    Accessory,
    BodyTechnology,
    CameraBody,
    CameraType,
    EntityId,
    FixedLensSpec,
    FocusType,
    Lens,
    RecordStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Equipo"])

GearTab = Literal["cuerpos", "lentes", "accesorios"]
_VALID_TABS: Final[tuple[GearTab, ...]] = ("cuerpos", "lentes", "accesorios")

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


def _normalize_tab(raw_tab: str) -> GearTab:
    cleaned = raw_tab.strip().lower()
    if cleaned == "lentes":
        return "lentes"
    if cleaned == "accesorios":
        return "accesorios"
    return "cuerpos"


def _parse_optional_technology(raw_value: str) -> BodyTechnology | None:
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    try:
        return BodyTechnology(cleaned)
    except ValueError as exc:
        raise ValueError(f"Tecnología no válida: '{cleaned}'.") from exc


def _parse_camera_type(raw_value: str) -> CameraType:
    cleaned = raw_value.strip()
    try:
        return CameraType(cleaned)
    except ValueError as exc:
        raise ValueError(f"Tipo de cámara no válido: '{cleaned}'.") from exc


def _parse_focus_type(raw_value: str) -> FocusType:
    cleaned = raw_value.strip()
    try:
        return FocusType(cleaned)
    except ValueError as exc:
        raise ValueError(f"Tipo de enfoque no válido: '{cleaned}'.") from exc


def _parse_record_status(raw_value: str) -> RecordStatus:
    cleaned = raw_value.strip()
    try:
        return RecordStatus(cleaned)
    except ValueError as exc:
        raise ValueError(f"Estado de registro no válido: '{cleaned}'.") from exc


def _parse_bool_flag(raw_value: str) -> bool:
    cleaned = raw_value.strip().lower()
    return cleaned in {"true", "1", "on", "si", "sí", "yes"}


def _parse_optional_float(raw_value: str, field_label: str) -> float | None:
    cleaned = raw_value.strip().replace(",", ".")
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError as exc:
        raise ValueError(f"El campo '{field_label}' debe ser un número válido.") from exc


def _parse_required_float(raw_value: str, field_label: str) -> float:
    parsed = _parse_optional_float(raw_value, field_label)
    if parsed is None:
        raise ValueError(f"El campo '{field_label}' es obligatorio y debe ser un número válido.")
    return parsed


def _redirect_to_gear(tab: GearTab, message: str) -> RedirectResponse:
    return RedirectResponse(
        url=f"/equipo?tab={tab}&msg={quote(message)}",
        status_code=303,
    )


def _body_display_label(body: CameraBody) -> str:
    base = f"{body.brand} {body.model}".strip()
    if body.nickname:
        return f"{base} ({body.nickname})"
    return base


def _build_gear_context(
    deps: AppDependencies,
    *,
    tab: GearTab,
    query: str = "",
    include_archived: bool = False,
    technology: str = "",
    mount_id: str = "",
    accessory_type_id: str = "",
    compatible_body_id: str = "",
    edit_id: str | None = None,
    msg: str | None = None,
    error_message: str | None = None,
    error_details: object | None = None,
) -> dict[str, object]:
    dataset = deps.repository.load_dataset()

    parsed_tech: BodyTechnology | None = None
    filter_error: str | None = None
    if technology.strip():
        try:
            parsed_tech = _parse_optional_technology(technology)
        except ValueError as exc:
            filter_error = str(exc)

    filtered = select_filtered_gear(
        dataset,
        query=query,
        include_archived=include_archived,
        technology=parsed_tech,
        mount_id=mount_id.strip() or None,
        accessory_type_id=accessory_type_id.strip() or None,
        compatible_body_id=compatible_body_id.strip() or None,
    )

    locked_body_ids: set[EntityId] = {
        body.id
        for body in dataset.camera_bodies
        if is_body_structurally_locked(body.id, dataset.kits, dataset.photo_sessions)
    }
    locked_lens_ids: set[EntityId] = {
        lens.id
        for lens in dataset.lenses
        if is_lens_structurally_locked(lens.id, dataset.kits, dataset.exposures)
    }

    editing_body: CameraBody | None = None
    editing_lens: Lens | None = None
    editing_accessory: Accessory | None = None

    if edit_id:
        if tab == "cuerpos":
            editing_body = next((b for b in dataset.camera_bodies if b.id == edit_id), None)
        elif tab == "lentes":
            editing_lens = next((ln for ln in dataset.lenses if ln.id == edit_id), None)
        elif tab == "accesorios":
            editing_accessory = next((a for a in dataset.accessories if a.id == edit_id), None)

    preserved_format_ids = (
        frozenset(editing_body.compatible_format_ids) if editing_body is not None else frozenset()
    )
    preserved_mount_ids: set[EntityId] = set()
    if editing_body is not None and editing_body.mount_id is not None:
        preserved_mount_ids.add(editing_body.mount_id)
    if editing_lens is not None:
        preserved_mount_ids.add(editing_lens.mount_id)

    preserved_accessory_type_id = (
        editing_accessory.accessory_type_id if editing_accessory is not None else None
    )

    selectable_formats = tuple(
        fmt
        for fmt in dataset.negative_formats
        if fmt.status is RecordStatus.ACTIVE or fmt.id in preserved_format_ids
    )
    selectable_mounts = tuple(
        mnt
        for mnt in dataset.lens_mounts
        if mnt.status is RecordStatus.ACTIVE or mnt.id in preserved_mount_ids
    )
    selectable_accessory_types = tuple(
        acc_type
        for acc_type in dataset.accessory_types
        if acc_type.status is RecordStatus.ACTIVE or acc_type.id == preserved_accessory_type_id
    )

    format_names = {fmt.id: fmt.name for fmt in dataset.negative_formats}
    mount_names = {mnt.id: mnt.name for mnt in dataset.lens_mounts}
    accessory_type_names = {acc_type.id: acc_type.name for acc_type in dataset.accessory_types}
    body_labels = {body.id: _body_display_label(body) for body in dataset.camera_bodies}

    return {
        "active_nav": "gear",
        "tab": tab,
        "valid_tabs": _VALID_TABS,
        "query": query,
        "include_archived": include_archived,
        "technology": technology.strip(),
        "mount_id": mount_id.strip(),
        "accessory_type_id": accessory_type_id.strip(),
        "compatible_body_id": compatible_body_id.strip(),
        "edit_id": edit_id,
        "msg": msg,
        "error_message": error_message or filter_error,
        "error_details": error_details,
        "bodies": filtered.bodies,
        "lenses": filtered.lenses,
        "accessories": filtered.accessories,
        "total_bodies": len(dataset.camera_bodies),
        "total_lenses": len(dataset.lenses),
        "total_accessories": len(dataset.accessories),
        "locked_body_ids": locked_body_ids,
        "locked_lens_ids": locked_lens_ids,
        "editing_body": editing_body,
        "editing_lens": editing_lens,
        "editing_accessory": editing_accessory,
        "editing_body_locked": editing_body is not None and editing_body.id in locked_body_ids,
        "editing_lens_locked": editing_lens is not None and editing_lens.id in locked_lens_ids,
        "selectable_formats": selectable_formats,
        "selectable_mounts": selectable_mounts,
        "all_mounts": dataset.lens_mounts,
        "selectable_accessory_types": selectable_accessory_types,
        "all_accessory_types": dataset.accessory_types,
        "all_bodies": dataset.camera_bodies,
        "format_names": format_names,
        "mount_names": mount_names,
        "accessory_type_names": accessory_type_names,
        "body_labels": body_labels,
        "technologies": tuple(BodyTechnology),
        "camera_types": tuple(CameraType),
        "focus_types": tuple(FocusType),
        "record_status_active": RecordStatus.ACTIVE.value,
        "record_status_archived": RecordStatus.ARCHIVED.value,
    }


def _render_gear_error(
    request: Request,
    deps: AppDependencies,
    *,
    tab: GearTab,
    edit_id: str | None,
    exc: DomainError | ValueError,
) -> HTMLResponse:
    if isinstance(exc, DomainError):
        status_code = map_domain_error_to_http_status(exc)
        error_message = exc.message
        error_details: object | None = exc.details or None
    else:
        status_code = 422
        error_message = str(exc)
        error_details = None

    context = _build_gear_context(
        deps,
        tab=tab,
        edit_id=edit_id,
        error_message=error_message,
        error_details=error_details,
    )
    return render_page(request, "gear.html", context, deps, status_code=status_code)


def _handle_body_save(
    request: Request,
    deps: AppDependencies,
    *,
    record_id: EntityId | None,
    brand: str,
    model: str,
    nickname: str,
    serial_number: str,
    camera_type: str,
    technology: str,
    compatible_format_ids: list[str],
    interchangeable_lens: str,
    mount_id: str,
    fixed_lens_focal_mm: str,
    fixed_lens_max_aperture: str,
    notes: str,
) -> HTMLResponse | RedirectResponse:
    try:
        parsed_tech = _parse_optional_technology(technology)
        if parsed_tech is None:
            raise ValueError("Debe seleccionar una tecnología (Analógica o Digital).")
        parsed_camera_type = _parse_camera_type(camera_type)
        is_interchangeable = _parse_bool_flag(interchangeable_lens)

        resolved_mount_id: EntityId | None
        resolved_fixed_lens: FixedLensSpec | None
        if is_interchangeable:
            resolved_mount_id = mount_id.strip() or None
            resolved_fixed_lens = None
        else:
            resolved_mount_id = None
            focal = _parse_required_float(fixed_lens_focal_mm, "focal del lente fijo (mm)")
            max_ap = _parse_required_float(
                fixed_lens_max_aperture,
                "apertura máxima del lente fijo",
            )
            resolved_fixed_lens = FixedLensSpec(
                focal_length_mm=focal,
                max_aperture=max_ap,
            )

        data = CameraBodyInput(
            brand=brand,
            model=model,
            nickname=nickname,
            serial_number=serial_number,
            camera_type=parsed_camera_type,
            technology=parsed_tech,
            compatible_format_ids=tuple(compatible_format_ids),
            interchangeable_lens=is_interchangeable,
            mount_id=resolved_mount_id,
            fixed_lens=resolved_fixed_lens,
            notes=notes,
        )
        saved = save_camera_body(deps, data, record_id=record_id)
    except (DomainError, ValueError) as exc:
        return _render_gear_error(request, deps, tab="cuerpos", edit_id=record_id, exc=exc)

    action = "actualizado" if record_id is not None else "registrado"
    return _redirect_to_gear(
        "cuerpos",
        f"Cuerpo '{saved.brand} {saved.model}' {action} correctamente.",
    )


def _handle_lens_save(
    request: Request,
    deps: AppDependencies,
    *,
    record_id: EntityId | None,
    brand: str,
    model: str,
    focal_length_min_mm: str,
    focal_length_max_mm: str,
    max_aperture: str,
    min_aperture: str,
    mount_id: str,
    focus_type: str,
    filter_diameter_mm: str,
    notes: str,
) -> HTMLResponse | RedirectResponse:
    try:
        focal_min = _parse_required_float(focal_length_min_mm, "distancia focal mínima (mm)")
        focal_max = _parse_required_float(focal_length_max_mm, "distancia focal máxima (mm)")
        max_ap = _parse_required_float(max_aperture, "apertura máxima")
        min_ap = _parse_optional_float(min_aperture, "apertura mínima")
        filter_diam = _parse_optional_float(filter_diameter_mm, "diámetro de filtro (mm)")
        parsed_focus = _parse_focus_type(focus_type)

        data = LensInput(
            brand=brand,
            model=model,
            focal_length_min_mm=focal_min,
            focal_length_max_mm=focal_max,
            max_aperture=max_ap,
            min_aperture=min_ap,
            mount_id=mount_id.strip(),
            focus_type=parsed_focus,
            filter_diameter_mm=filter_diam,
            notes=notes,
        )
        saved = save_lens(deps, data, record_id=record_id)
    except (DomainError, ValueError) as exc:
        return _render_gear_error(request, deps, tab="lentes", edit_id=record_id, exc=exc)

    action = "actualizado" if record_id is not None else "registrado"
    return _redirect_to_gear(
        "lentes",
        f"Lente '{saved.brand} {saved.model}' {action} correctamente.",
    )


def _handle_accessory_save(
    request: Request,
    deps: AppDependencies,
    *,
    record_id: EntityId | None,
    name: str,
    accessory_type_id: str,
    compatible_body_ids: list[str],
    notes: str,
) -> HTMLResponse | RedirectResponse:
    try:
        data = AccessoryInput(
            name=name,
            accessory_type_id=accessory_type_id.strip(),
            compatible_body_ids=tuple(compatible_body_ids),
            notes=notes,
        )
        saved = save_accessory(deps, data, record_id=record_id)
    except (DomainError, ValueError) as exc:
        return _render_gear_error(request, deps, tab="accesorios", edit_id=record_id, exc=exc)

    action = "actualizado" if record_id is not None else "registrado"
    return _redirect_to_gear(
        "accesorios",
        f"Accesorio '{saved.name}' {action} correctamente.",
    )


def _handle_status_change(
    request: Request,
    deps: AppDependencies,
    *,
    tab: GearTab,
    entity: GearEntityKind,
    record_id: EntityId,
    status: str,
    entity_label: str,
) -> HTMLResponse | RedirectResponse:
    try:
        parsed_status = _parse_record_status(status)
        set_gear_or_kit_status(deps, entity, record_id, parsed_status)
    except (DomainError, ValueError) as exc:
        return _render_gear_error(request, deps, tab=tab, edit_id=None, exc=exc)

    verb = "archivado" if parsed_status is RecordStatus.ARCHIVED else "reactivado"
    return _redirect_to_gear(tab, f"{entity_label} {verb} correctamente.")


@router.get("/equipo", response_class=HTMLResponse)
def gear_page(
    request: Request,
    deps: Deps,
    tab: str = "cuerpos",
    query: str = "",
    include_archived: bool = False,
    technology: str = "",
    mount_id: str = "",
    accessory_type_id: str = "",
    compatible_body_id: str = "",
    edit_id: str | None = None,
    msg: str | None = None,
) -> HTMLResponse:
    """Renderiza la vista de inventario de equipo propio o su fragmento HTMX.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    active_tab = _normalize_tab(tab)
    hx_partial = "gear_list" if request.headers.get("HX-Request") == "true" else None
    context = _build_gear_context(
        deps,
        tab=active_tab,
        query=query,
        include_archived=include_archived,
        technology=technology,
        mount_id=mount_id,
        accessory_type_id=accessory_type_id,
        compatible_body_id=compatible_body_id,
        edit_id=edit_id,
        msg=msg,
    )
    return render_page(request, "gear.html", context, deps, hx_partial=hx_partial)


@router.post("/equipo/cuerpos", response_model=None)
def create_camera_body_action(
    request: Request,
    deps: Deps,
    brand: Annotated[str, Form()] = "",
    model: Annotated[str, Form()] = "",
    nickname: Annotated[str, Form()] = "",
    serial_number: Annotated[str, Form()] = "",
    camera_type: Annotated[str, Form()] = "",
    technology: Annotated[str, Form()] = "",
    compatible_format_ids: Annotated[list[str] | None, Form()] = None,
    interchangeable_lens: Annotated[str, Form()] = "true",
    mount_id: Annotated[str, Form()] = "",
    fixed_lens_focal_mm: Annotated[str, Form()] = "",
    fixed_lens_max_aperture: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un nuevo cuerpo de cámara desde el formulario SSR.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_body_save(
        request,
        deps,
        record_id=None,
        brand=brand,
        model=model,
        nickname=nickname,
        serial_number=serial_number,
        camera_type=camera_type,
        technology=technology,
        compatible_format_ids=compatible_format_ids or [],
        interchangeable_lens=interchangeable_lens,
        mount_id=mount_id,
        fixed_lens_focal_mm=fixed_lens_focal_mm,
        fixed_lens_max_aperture=fixed_lens_max_aperture,
        notes=notes,
    )


@router.post("/equipo/cuerpos/{body_id}/editar", response_model=None)
def edit_camera_body_action(
    request: Request,
    deps: Deps,
    body_id: EntityId,
    brand: Annotated[str, Form()] = "",
    model: Annotated[str, Form()] = "",
    nickname: Annotated[str, Form()] = "",
    serial_number: Annotated[str, Form()] = "",
    camera_type: Annotated[str, Form()] = "",
    technology: Annotated[str, Form()] = "",
    compatible_format_ids: Annotated[list[str] | None, Form()] = None,
    interchangeable_lens: Annotated[str, Form()] = "true",
    mount_id: Annotated[str, Form()] = "",
    fixed_lens_focal_mm: Annotated[str, Form()] = "",
    fixed_lens_max_aperture: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Edita un cuerpo de cámara respetando bloqueos estructurales (REQ-010).

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_body_save(
        request,
        deps,
        record_id=body_id,
        brand=brand,
        model=model,
        nickname=nickname,
        serial_number=serial_number,
        camera_type=camera_type,
        technology=technology,
        compatible_format_ids=compatible_format_ids or [],
        interchangeable_lens=interchangeable_lens,
        mount_id=mount_id,
        fixed_lens_focal_mm=fixed_lens_focal_mm,
        fixed_lens_max_aperture=fixed_lens_max_aperture,
        notes=notes,
    )


@router.post("/equipo/cuerpos/{body_id}/estado", response_model=None)
def set_camera_body_status_action(
    request: Request,
    deps: Deps,
    body_id: EntityId,
    status: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Archiva o reactiva un cuerpo de cámara sin borrado físico (INV-07).

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_status_change(
        request,
        deps,
        tab="cuerpos",
        entity="camera_bodies",
        record_id=body_id,
        status=status,
        entity_label="Cuerpo",
    )


@router.post("/equipo/lentes", response_model=None)
def create_lens_action(
    request: Request,
    deps: Deps,
    brand: Annotated[str, Form()] = "",
    model: Annotated[str, Form()] = "",
    focal_length_min_mm: Annotated[str, Form()] = "",
    focal_length_max_mm: Annotated[str, Form()] = "",
    max_aperture: Annotated[str, Form()] = "",
    min_aperture: Annotated[str, Form()] = "",
    mount_id: Annotated[str, Form()] = "",
    focus_type: Annotated[str, Form()] = "",
    filter_diameter_mm: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un nuevo lente intercambiable desde el formulario SSR.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_lens_save(
        request,
        deps,
        record_id=None,
        brand=brand,
        model=model,
        focal_length_min_mm=focal_length_min_mm,
        focal_length_max_mm=focal_length_max_mm,
        max_aperture=max_aperture,
        min_aperture=min_aperture,
        mount_id=mount_id,
        focus_type=focus_type,
        filter_diameter_mm=filter_diameter_mm,
        notes=notes,
    )


@router.post("/equipo/lentes/{lens_id}/editar", response_model=None)
def edit_lens_action(
    request: Request,
    deps: Deps,
    lens_id: EntityId,
    brand: Annotated[str, Form()] = "",
    model: Annotated[str, Form()] = "",
    focal_length_min_mm: Annotated[str, Form()] = "",
    focal_length_max_mm: Annotated[str, Form()] = "",
    max_aperture: Annotated[str, Form()] = "",
    min_aperture: Annotated[str, Form()] = "",
    mount_id: Annotated[str, Form()] = "",
    focus_type: Annotated[str, Form()] = "",
    filter_diameter_mm: Annotated[str, Form()] = "",
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Edita un lente respetando el bloqueo de montura si está referenciado.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_lens_save(
        request,
        deps,
        record_id=lens_id,
        brand=brand,
        model=model,
        focal_length_min_mm=focal_length_min_mm,
        focal_length_max_mm=focal_length_max_mm,
        max_aperture=max_aperture,
        min_aperture=min_aperture,
        mount_id=mount_id,
        focus_type=focus_type,
        filter_diameter_mm=filter_diameter_mm,
        notes=notes,
    )


@router.post("/equipo/lentes/{lens_id}/estado", response_model=None)
def set_lens_status_action(
    request: Request,
    deps: Deps,
    lens_id: EntityId,
    status: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Archiva o reactiva un lente sin borrado físico (INV-07).

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_status_change(
        request,
        deps,
        tab="lentes",
        entity="lenses",
        record_id=lens_id,
        status=status,
        entity_label="Lente",
    )


@router.post("/equipo/accesorios", response_model=None)
def create_accessory_action(
    request: Request,
    deps: Deps,
    name: Annotated[str, Form()] = "",
    accessory_type_id: Annotated[str, Form()] = "",
    compatible_body_ids: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un nuevo accesorio con compatibilidad explícita M:N de cuerpos.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_accessory_save(
        request,
        deps,
        record_id=None,
        name=name,
        accessory_type_id=accessory_type_id,
        compatible_body_ids=compatible_body_ids or [],
        notes=notes,
    )


@router.post("/equipo/accesorios/{accessory_id}/editar", response_model=None)
def edit_accessory_action(
    request: Request,
    deps: Deps,
    accessory_id: EntityId,
    name: Annotated[str, Form()] = "",
    accessory_type_id: Annotated[str, Form()] = "",
    compatible_body_ids: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Edita un accesorio y su lista explícita de cuerpos compatibles.

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_accessory_save(
        request,
        deps,
        record_id=accessory_id,
        name=name,
        accessory_type_id=accessory_type_id,
        compatible_body_ids=compatible_body_ids or [],
        notes=notes,
    )


@router.post("/equipo/accesorios/{accessory_id}/estado", response_model=None)
def set_accessory_status_action(
    request: Request,
    deps: Deps,
    accessory_id: EntityId,
    status: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Archiva o reactiva un accesorio sin borrado físico (INV-07).

    See: REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
    """
    return _handle_status_change(
        request,
        deps,
        tab="accesorios",
        entity="accessories",
        record_id=accessory_id,
        status=status,
        entity_label="Accesorio",
    )
