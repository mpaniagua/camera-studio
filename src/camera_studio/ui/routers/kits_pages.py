"""Adaptador SSR Jinja2 + HTMX para gestión y composición de Kits.

Implementa las vistas web ``/kits`` y el fragmento HTMX ``/kits/campos-equipo``
para crear, editar, filtrar, archivar y reactivar Kits reutilizables validando
compatibilidad estricta de montura y accesorios compatibles (INV-04).

See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated
from urllib.parse import quote_plus

from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from camera_studio.api.dependencies import (
    get_app_dependencies,
    map_domain_error_to_http_status,
)
from camera_studio.application.gear_use_cases import (
    save_kit,
    set_gear_or_kit_status,
)
from camera_studio.application.selectors import (
    select_compatible_accessories_for_body,
    select_compatible_lenses_for_body,
)
from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import DomainError, EntityNotFoundError, ValidationError
from camera_studio.domain.kit_rules import KitInput
from camera_studio.domain.types import (
    Accessory,
    CameraBody,
    CameraStudioDataset,
    EntityId,
    Kit,
    Lens,
    LensMount,
    RecordStatus,
    SessionStatus,
)
from camera_studio.ui.template_engine import render_page

router = APIRouter(tags=["UI Kits"])


@dataclass(frozen=True, slots=True)
class _KitFormState:
    """Estado de formulario preservado al crear, editar o mostrar errores.

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04
    """

    name: str
    body_id: str
    default_lens_id: str
    additional_lens_ids: tuple[str, ...]
    accessory_ids: tuple[str, ...]
    notes: str


def _format_aperture(value: float) -> str:
    """Formatea un número f/ eliminando decimales ``.0`` innecesarios."""
    if value.is_integer():
        return f"f/{int(value)}"
    return f"f/{value:.1f}"


def _format_focal(value: float) -> str:
    """Formatea una distancia focal en mm eliminando decimales ``.0`` innecesarios."""
    if value.is_integer():
        return str(int(value))
    return f"{value:.1f}"


def _format_body_label(
    body: CameraBody,
    mounts_by_id: dict[EntityId, LensMount],
) -> str:
    """Construye una etiqueta legible en español para un cuerpo de cámara."""
    base = f"{body.brand} {body.model}".strip()
    if body.nickname.strip():
        base = f"{base} ({body.nickname.strip()})"
    if body.interchangeable_lens:
        mount = mounts_by_id.get(body.mount_id) if body.mount_id is not None else None
        mount_name = mount.name if mount is not None else "Montura desconocida"
        return f"{base} — {body.technology.value} · {mount_name}"
    if body.fixed_lens is not None:
        focal = _format_focal(body.fixed_lens.focal_length_mm)
        aperture = _format_aperture(body.fixed_lens.max_aperture)
        return f"{base} — {body.technology.value} · Lente fijo {focal}mm {aperture}"
    return f"{base} — {body.technology.value} · Lente fijo"


def _format_lens_label(
    lens: Lens,
    mounts_by_id: dict[EntityId, LensMount],
) -> str:
    """Construye una etiqueta legible en español para un lente."""
    focal_min = _format_focal(lens.focal_length_min_mm)
    focal_max = _format_focal(lens.focal_length_max_mm)
    focal_text = f"{focal_min}mm" if focal_min == focal_max else f"{focal_min}-{focal_max}mm"
    aperture = _format_aperture(lens.max_aperture)
    mount = mounts_by_id.get(lens.mount_id)
    mount_suffix = f" ({mount.name})" if mount is not None else ""
    archived_suffix = " [Archivado]" if lens.status is RecordStatus.ARCHIVED else ""
    return f"{lens.brand} {lens.model} · {focal_text} {aperture}{mount_suffix}{archived_suffix}"


def _format_accessory_label(accessory: Accessory) -> str:
    """Construye una etiqueta legible en español para un accesorio."""
    archived_suffix = " [Archivado]" if accessory.status is RecordStatus.ARCHIVED else ""
    return f"{accessory.name}{archived_suffix}"


def _build_kit_items(
    dataset: CameraStudioDataset,
    *,
    query: str,
    include_archived: bool,
) -> list[dict[str, object]]:
    """Filtra y enriquece los Kits con nombres legibles de equipo y conteos."""
    normalized_query = query.strip().casefold()
    bodies_by_id = {body.id: body for body in dataset.camera_bodies}
    lenses_by_id = {lens.id: lens for lens in dataset.lenses}
    accessories_by_id = {acc.id: acc for acc in dataset.accessories}
    mounts_by_id = {mount.id: mount for mount in dataset.lens_mounts}

    total_sessions_by_kit: dict[EntityId, int] = {}
    active_sessions_by_kit: dict[EntityId, int] = {}
    for session in dataset.photo_sessions:
        total_sessions_by_kit[session.kit_id] = total_sessions_by_kit.get(session.kit_id, 0) + 1
        if session.status is SessionStatus.IN_PROGRESS:
            active_sessions_by_kit[session.kit_id] = (
                active_sessions_by_kit.get(session.kit_id, 0) + 1
            )

    items: list[dict[str, object]] = []
    for kit in dataset.kits:
        if not include_archived and kit.status is RecordStatus.ARCHIVED:
            continue

        body = bodies_by_id.get(kit.body_id)
        body_label = (
            _format_body_label(body, mounts_by_id)
            if body is not None
            else f"Cuerpo no encontrado ({kit.body_id})"
        )
        default_lens = (
            lenses_by_id.get(kit.default_lens_id) if kit.default_lens_id is not None else None
        )
        default_lens_label = (
            _format_lens_label(default_lens, mounts_by_id) if default_lens is not None else None
        )
        additional_lens_labels = [
            _format_lens_label(lenses_by_id[lid], mounts_by_id)
            if lid in lenses_by_id
            else f"Lente ({lid})"
            for lid in kit.additional_lens_ids
        ]
        accessory_labels = [
            _format_accessory_label(accessories_by_id[aid])
            if aid in accessories_by_id
            else f"Accesorio ({aid})"
            for aid in kit.accessory_ids
        ]

        if normalized_query:
            searchable = " ".join(
                [
                    kit.name,
                    kit.notes,
                    body_label,
                    default_lens_label or "",
                    *additional_lens_labels,
                    *accessory_labels,
                ]
            ).casefold()
            if normalized_query not in searchable:
                continue

        total_sessions = total_sessions_by_kit.get(kit.id, 0)
        active_sessions = active_sessions_by_kit.get(kit.id, 0)
        items.append(
            {
                "id": kit.id,
                "name": kit.name,
                "status": kit.status,
                "body_id": kit.body_id,
                "body_label": body_label,
                "body_technology": body.technology.value if body is not None else "",
                "interchangeable_lens": body.interchangeable_lens if body is not None else False,
                "fixed_lens_summary": (
                    f"{_format_focal(body.fixed_lens.focal_length_mm)}mm "
                    f"{_format_aperture(body.fixed_lens.max_aperture)}"
                    if body is not None and not body.interchangeable_lens and body.fixed_lens
                    else None
                ),
                "default_lens_label": default_lens_label,
                "additional_lens_labels": additional_lens_labels,
                "accessory_labels": accessory_labels,
                "notes": kit.notes,
                "total_sessions": total_sessions,
                "active_sessions": active_sessions,
                "updated_at": kit.updated_at,
                "toggle_target_status": (
                    RecordStatus.ARCHIVED.value
                    if kit.status is RecordStatus.ACTIVE
                    else RecordStatus.ACTIVE.value
                ),
                "toggle_label": "Archivar" if kit.status is RecordStatus.ACTIVE else "Reactivar",
            }
        )

    items.sort(
        key=lambda item: (item["status"] is RecordStatus.ARCHIVED, str(item["name"]).lower())
    )
    return items


def _build_gear_fields_context(
    dataset: CameraStudioDataset,
    body_id: str,
    *,
    editing_kit: Kit | None = None,
    form_state: _KitFormState | None = None,
) -> dict[str, object]:
    """Calcula compatibilidad de lentes y accesorios para un cuerpo dado.

    See: REQ-015, REQ-016, INV-04
    """
    mounts_by_id = {mount.id: mount for mount in dataset.lens_mounts}
    selected_body = next((b for b in dataset.camera_bodies if b.id == body_id), None)

    if form_state is not None and form_state.body_id == body_id:
        selected_default_lens_id = form_state.default_lens_id
        selected_additional_lens_ids = set(form_state.additional_lens_ids)
        selected_accessory_ids = set(form_state.accessory_ids)
    elif editing_kit is not None and editing_kit.body_id == body_id:
        selected_default_lens_id = editing_kit.default_lens_id or ""
        selected_additional_lens_ids = set(editing_kit.additional_lens_ids)
        selected_accessory_ids = set(editing_kit.accessory_ids)
    else:
        selected_default_lens_id = ""
        selected_additional_lens_ids = set()
        selected_accessory_ids = set()

    compatible_lenses: list[dict[str, object]] = []
    compatible_accessories: list[dict[str, object]] = []
    fixed_lens_summary: str | None = None

    if selected_body is not None:
        if selected_body.interchangeable_lens:
            base_lenses = select_compatible_lenses_for_body(
                dataset,
                selected_body.id,
                include_archived=False,
            )
            lens_by_id = {lens.id: lens for lens in base_lenses}
            # Preservar lentes archivados ya asignados al Kit que se está editando
            if editing_kit is not None and editing_kit.body_id == selected_body.id:
                existing_ids = set(editing_kit.additional_lens_ids)
                if editing_kit.default_lens_id is not None:
                    existing_ids.add(editing_kit.default_lens_id)
                for lens in select_compatible_lenses_for_body(
                    dataset,
                    selected_body.id,
                    include_archived=True,
                ):
                    if lens.id in existing_ids and lens.id not in lens_by_id:
                        lens_by_id[lens.id] = lens

            compatible_lenses = [
                {
                    "id": lens.id,
                    "label": _format_lens_label(lens, mounts_by_id),
                    "is_default": lens.id == selected_default_lens_id,
                    "is_additional": lens.id in selected_additional_lens_ids,
                }
                for lens in lens_by_id.values()
            ]
        elif selected_body.fixed_lens is not None:
            fixed_lens_summary = (
                f"{_format_focal(selected_body.fixed_lens.focal_length_mm)}mm "
                f"{_format_aperture(selected_body.fixed_lens.max_aperture)}"
            )

        base_accessories = select_compatible_accessories_for_body(
            dataset,
            selected_body.id,
            include_archived=False,
        )
        acc_by_id = {acc.id: acc for acc in base_accessories}
        if editing_kit is not None and editing_kit.body_id == selected_body.id:
            existing_acc_ids = set(editing_kit.accessory_ids)
            for acc in select_compatible_accessories_for_body(
                dataset,
                selected_body.id,
                include_archived=True,
            ):
                if acc.id in existing_acc_ids and acc.id not in acc_by_id:
                    acc_by_id[acc.id] = acc

        compatible_accessories = [
            {
                "id": acc.id,
                "label": _format_accessory_label(acc),
                "is_selected": acc.id in selected_accessory_ids,
            }
            for acc in acc_by_id.values()
        ]

    return {
        "selected_body": selected_body,
        "selected_body_id": body_id,
        "fixed_lens_summary": fixed_lens_summary,
        "compatible_lenses": compatible_lenses,
        "compatible_accessories": compatible_accessories,
        "selected_default_lens_id": selected_default_lens_id,
        "selected_additional_lens_ids": selected_additional_lens_ids,
        "selected_accessory_ids": selected_accessory_ids,
    }


def _build_kits_page_context(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    include_archived: bool = False,
    body_id: str = "",
    edit_id: str | None = None,
    msg: str | None = None,
    error_message: str | None = None,
    error_details: dict[str, object] | None = None,
    form_state: _KitFormState | None = None,
) -> dict[str, object]:
    """Ensambla el contexto completo para la vista SSR ``kits.html``.

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
    """
    mounts_by_id = {mount.id: mount for mount in dataset.lens_mounts}
    editing_kit: Kit | None = None
    if edit_id:
        editing_kit = next((item for item in dataset.kits if item.id == edit_id), None)

    active_bodies = [
        body for body in dataset.camera_bodies if body.status is RecordStatus.ACTIVE
    ]
    body_options_map: dict[EntityId, CameraBody] = {body.id: body for body in active_bodies}
    if editing_kit is not None and editing_kit.body_id not in body_options_map:
        current_body = next(
            (b for b in dataset.camera_bodies if b.id == editing_kit.body_id),
            None,
        )
        if current_body is not None:
            body_options_map[current_body.id] = current_body

    body_options = [
        {
            "id": body.id,
            "label": (
                f"{_format_body_label(body, mounts_by_id)} [Archivado]"
                if body.status is RecordStatus.ARCHIVED
                else _format_body_label(body, mounts_by_id)
            ),
        }
        for body in body_options_map.values()
    ]

    if form_state is not None:
        effective_body_id = form_state.body_id
        effective_name = form_state.name
        effective_notes = form_state.notes
    elif editing_kit is not None:
        effective_body_id = body_id or editing_kit.body_id
        effective_name = editing_kit.name
        effective_notes = editing_kit.notes
    else:
        effective_body_id = body_id
        effective_name = ""
        effective_notes = ""

    gear_fields = _build_gear_fields_context(
        dataset,
        effective_body_id,
        editing_kit=editing_kit,
        form_state=form_state,
    )

    editing_kit_has_sessions = False
    if editing_kit is not None:
        editing_kit_has_sessions = any(
            session.kit_id == editing_kit.id for session in dataset.photo_sessions
        )

    kits_items = _build_kit_items(
        dataset,
        query=query,
        include_archived=include_archived,
    )

    return {
        "active_nav": "kits",
        "query": query,
        "include_archived": include_archived,
        "kits": kits_items,
        "body_options": body_options,
        "editing_kit": editing_kit,
        "editing_kit_has_sessions": editing_kit_has_sessions,
        "form_name": effective_name,
        "form_notes": effective_notes,
        "form_action": f"/kits/{editing_kit.id}/editar" if editing_kit is not None else "/kits",
        "msg": msg,
        "error_message": error_message,
        "error_details": error_details,
        "total_kits_count": len(dataset.kits),
        "active_kits_count": sum(1 for k in dataset.kits if k.status is RecordStatus.ACTIVE),
        **gear_fields,
    }


def _normalize_kit_input(
    dataset: CameraStudioDataset,
    *,
    name: str,
    body_id: str,
    default_lens_id: str,
    additional_lens_ids: list[str],
    accessory_ids: list[str],
    notes: str,
) -> tuple[KitInput, _KitFormState]:
    """Convierte campos de formulario HTML en ``KitInput`` respetando lente fijo."""
    cleaned_body_id = body_id.strip()
    body = next((b for b in dataset.camera_bodies if b.id == cleaned_body_id), None)

    cleaned_default_lens = default_lens_id.strip()
    cleaned_additional = tuple(lid.strip() for lid in additional_lens_ids if lid.strip())
    cleaned_accessories = tuple(aid.strip() for aid in accessory_ids if aid.strip())

    if body is not None and not body.interchangeable_lens:
        effective_default: EntityId | None = None
        effective_additional: tuple[EntityId, ...] = ()
    else:
        effective_default = cleaned_default_lens or None
        effective_additional = cleaned_additional

    kit_input = KitInput(
        name=name,
        body_id=cleaned_body_id,
        default_lens_id=effective_default,
        additional_lens_ids=effective_additional,
        accessory_ids=cleaned_accessories,
        notes=notes,
    )
    form_state = _KitFormState(
        name=name,
        body_id=cleaned_body_id,
        default_lens_id=effective_default or "",
        additional_lens_ids=effective_additional,
        accessory_ids=cleaned_accessories,
        notes=notes,
    )
    return kit_input, form_state


@router.get("/kits", response_class=HTMLResponse)
def list_kits_page(
    request: Request,
    deps: Annotated[AppDependencies, Depends(get_app_dependencies)],
    query: str = "",
    include_archived: bool = False,
    body_id: str = "",
    edit_id: str | None = None,
    msg: str | None = None,
) -> HTMLResponse:
    """Renderiza la vista principal de Kits o el parcial HTMX ``kit_list``.

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
    """
    dataset = deps.repository.load_dataset()
    context = _build_kits_page_context(
        dataset,
        query=query,
        include_archived=include_archived,
        body_id=body_id,
        edit_id=edit_id,
        msg=msg,
    )
    is_htmx = request.headers.get("HX-Request") == "true"
    hx_target = request.headers.get("HX-Target", "")
    hx_partial: str | None = "kit_list" if is_htmx and hx_target == "kit-list" else None
    return render_page(
        request,
        "kits.html",
        context,
        deps,
        hx_partial=hx_partial,
    )


@router.get("/kits/campos-equipo", response_class=HTMLResponse)
def kit_gear_fields_partial(
    request: Request,
    deps: Annotated[AppDependencies, Depends(get_app_dependencies)],
    body_id: str = "",
    edit_id: str | None = None,
) -> HTMLResponse:
    """Devuelve el fragmento HTMX con lentes y accesorios compatibles con el cuerpo.

    See: REQ-015, REQ-016, INV-04, NFR-004, NFR-008
    """
    dataset = deps.repository.load_dataset()
    editing_kit = (
        next((item for item in dataset.kits if item.id == edit_id), None)
        if edit_id
        else None
    )
    context = _build_gear_fields_context(
        dataset,
        body_id.strip(),
        editing_kit=editing_kit,
    )
    return render_page(
        request,
        "kits.html",
        context,
        deps,
        hx_partial="kit_gear_fields",
    )


@router.post("/kits", response_class=HTMLResponse, response_model=None)
def create_kit_page(
    request: Request,
    deps: Annotated[AppDependencies, Depends(get_app_dependencies)],
    name: Annotated[str, Form()] = "",
    body_id: Annotated[str, Form()] = "",
    default_lens_id: Annotated[str, Form()] = "",
    additional_lens_ids: Annotated[list[str] | None, Form()] = None,
    accessory_ids: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Crea un nuevo Kit reutilizable validando compatibilidad estricta (INV-04).

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
    """
    dataset = deps.repository.load_dataset()
    kit_input, form_state = _normalize_kit_input(
        dataset,
        name=name,
        body_id=body_id,
        default_lens_id=default_lens_id,
        additional_lens_ids=additional_lens_ids or [],
        accessory_ids=accessory_ids or [],
        notes=notes,
    )
    try:
        created = save_kit(deps, kit_input)
    except DomainError as exc:
        context = _build_kits_page_context(
            dataset,
            body_id=form_state.body_id,
            error_message=exc.message,
            error_details=exc.details or None,
            form_state=form_state,
        )
        return render_page(
            request,
            "kits.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )

    message = quote_plus(f"Kit «{created.name}» creado correctamente.")
    return RedirectResponse(url=f"/kits?msg={message}", status_code=303)


@router.post("/kits/{kit_id}/editar", response_class=HTMLResponse, response_model=None)
def edit_kit_page(
    request: Request,
    kit_id: str,
    deps: Annotated[AppDependencies, Depends(get_app_dependencies)],
    name: Annotated[str, Form()] = "",
    body_id: Annotated[str, Form()] = "",
    default_lens_id: Annotated[str, Form()] = "",
    additional_lens_ids: Annotated[list[str] | None, Form()] = None,
    accessory_ids: Annotated[list[str] | None, Form()] = None,
    notes: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Actualiza un Kit existente respetando bloqueos de sesiones activas (REQ-017).

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
    """
    dataset = deps.repository.load_dataset()
    kit_input, form_state = _normalize_kit_input(
        dataset,
        name=name,
        body_id=body_id,
        default_lens_id=default_lens_id,
        additional_lens_ids=additional_lens_ids or [],
        accessory_ids=accessory_ids or [],
        notes=notes,
    )
    try:
        updated = save_kit(deps, kit_input, record_id=kit_id)
    except DomainError as exc:
        context = _build_kits_page_context(
            dataset,
            body_id=form_state.body_id,
            edit_id=kit_id,
            error_message=exc.message,
            error_details=exc.details or None,
            form_state=form_state,
        )
        return render_page(
            request,
            "kits.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )

    message = quote_plus(f"Kit «{updated.name}» actualizado correctamente.")
    return RedirectResponse(url=f"/kits?msg={message}", status_code=303)


@router.post("/kits/{kit_id}/estado", response_class=HTMLResponse, response_model=None)
def toggle_kit_status_page(
    request: Request,
    kit_id: str,
    deps: Annotated[AppDependencies, Depends(get_app_dependencies)],
    status: Annotated[str, Form()] = "",
) -> HTMLResponse | RedirectResponse:
    """Archiva o reactiva un Kit sin borrado físico (REQ-018, INV-07).

    See: REQ-014..REQ-018 (AC-014.1..AC-018.1), INV-04, NFR-004, NFR-008
    """
    try:
        try:
            target_status = RecordStatus(status)
        except ValueError as exc:
            raise ValidationError(
                "Estado inválido para el kit.",
                {"status": status},
            ) from exc
        updated = set_gear_or_kit_status(deps, "kits", kit_id, target_status)
    except (DomainError, EntityNotFoundError) as exc:
        dataset = deps.repository.load_dataset()
        context = _build_kits_page_context(
            dataset,
            error_message=exc.message,
            error_details=exc.details or None,
        )
        return render_page(
            request,
            "kits.html",
            context,
            deps,
            status_code=map_domain_error_to_http_status(exc),
        )

    action_label = "archivado" if updated.status is RecordStatus.ARCHIVED else "reactivado"
    kit_name = updated.name if isinstance(updated, Kit) else kit_id
    message = quote_plus(f"Kit «{kit_name}» {action_label} correctamente.")
    return RedirectResponse(url=f"/kits?msg={message}", status_code=303)
