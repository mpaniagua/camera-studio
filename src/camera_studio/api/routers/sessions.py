"""Router REST para sesiones fotográficas y exposiciones (/api/v1/sessions).

Expone operaciones de consulta, inicio, finalización, archivo/reactivación de
sesiones analógicas y digitales, y registro, edición y anulación de exposiciones.
Delega toda la lógica de negocio a ``session_use_cases`` y ``selectors`` sin
ejecutar SQL ni exponer rutas ``DELETE`` (``INV-07``).

See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi import status as http_status

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    ExposureCreateRequest,
    ExposureCreateResponse,
    ExposureResponse,
    ExposureUpdateRequest,
    PhotoSessionArchivePatchRequest,
    PhotoSessionDetailResponse,
    PhotoSessionResponse,
    PhotoSessionStartRequest,
)
from camera_studio.application.selectors import (
    select_session_exposures,
    select_sorted_sessions,
)
from camera_studio.application.services import AppDependencies
from camera_studio.application.session_use_cases import (
    add_exposure_use_case,
    annul_exposure_use_case,
    finish_photo_session_use_case,
    set_photo_session_archive_use_case,
    start_photo_session_use_case,
    update_exposure_use_case,
)
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.session_rules import (
    CreateExposureInput,
    StartPhotoSessionInput,
    UpdateExposureInput,
)
from camera_studio.domain.types import BodyTechnology, SessionStatus

router = APIRouter(prefix="/api/v1/sessions", tags=["Sesiones Fotográficas"])

Deps = Annotated[AppDependencies, Depends(get_app_dependencies)]


@router.get("/", response_model=list[PhotoSessionResponse])
def list_sessions(
    deps: Deps,
    query: str = "",
    session_type: BodyTechnology | None = None,
    status: SessionStatus | None = None,
    kit_id: str | None = None,
    include_archived: bool = False,
) -> list[PhotoSessionResponse]:
    """Lista sesiones fotográficas ordenadas por prioridad operativa y filtros.

    Prioriza ``En curso`` sobre ``Finalizada`` (por ``started_at`` descendente)
    y oculta ``Archivada`` salvo que ``include_archived`` sea verdadero o se
    filtre explícitamente por ``status=Archivada``.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    dataset = deps.repository.load_dataset()
    sessions = select_sorted_sessions(
        dataset,
        query=query,
        session_type=session_type,
        status=status,
        kit_id=kit_id,
        include_archived=include_archived,
    )
    return [PhotoSessionResponse.model_validate(item) for item in sessions]


@router.post(
    "/",
    response_model=PhotoSessionResponse,
    status_code=http_status.HTTP_201_CREATED,
)
def start_session(
    payload: PhotoSessionStartRequest,
    deps: Deps,
) -> PhotoSessionResponse:
    """Inicia una sesión fotográfica analógica o digital de forma atómica.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    session = start_photo_session_use_case(
        deps,
        StartPhotoSessionInput(
            title=payload.title,
            kit_id=payload.kit_id,
            film_roll_id=payload.film_roll_id,
            frame_format_id=payload.frame_format_id,
            location=payload.location,
            notes=payload.notes,
            override_expected_exposures=payload.override_expected_exposures,
        ),
    )
    return PhotoSessionResponse.model_validate(session)


@router.get("/{session_id}", response_model=PhotoSessionDetailResponse)
def get_session_detail(session_id: str, deps: Deps) -> PhotoSessionDetailResponse:
    """Obtiene el detalle de una sesión junto con sus exposiciones y conteos.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    dataset = deps.repository.load_dataset()
    session = next((item for item in dataset.photo_sessions if item.id == session_id), None)
    if session is None:
        raise EntityNotFoundError("Sesión fotográfica", session_id)
    view = select_session_exposures(dataset, session_id)
    return PhotoSessionDetailResponse(
        session=PhotoSessionResponse.model_validate(session),
        exposures=[ExposureResponse.model_validate(exp) for exp in view.exposures],
        active_exposure_count=view.active_count,
        annulled_exposure_count=view.annulled_count,
    )


@router.post("/{session_id}/finish", response_model=PhotoSessionResponse)
def finish_session(session_id: str, deps: Deps) -> PhotoSessionResponse:
    """Finaliza una sesión ``En curso`` y pasa su rollo/placa a ``Expuesto``.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    session = finish_photo_session_use_case(deps, session_id)
    return PhotoSessionResponse.model_validate(session)


@router.patch("/{session_id}/archive", response_model=PhotoSessionResponse)
def archive_session(
    session_id: str,
    payload: PhotoSessionArchivePatchRequest,
    deps: Deps,
) -> PhotoSessionResponse:
    """Archiva una sesión ``Finalizada`` o reactiva una sesión ``Archivada``.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    session = set_photo_session_archive_use_case(deps, session_id, payload.archived)
    return PhotoSessionResponse.model_validate(session)


@router.get("/{session_id}/exposures", response_model=list[ExposureResponse])
def list_session_exposures(session_id: str, deps: Deps) -> list[ExposureResponse]:
    """Lista las exposiciones de una sesión en orden ascendente por fotograma.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    dataset = deps.repository.load_dataset()
    session = next((item for item in dataset.photo_sessions if item.id == session_id), None)
    if session is None:
        raise EntityNotFoundError("Sesión fotográfica", session_id)
    view = select_session_exposures(dataset, session_id)
    return [ExposureResponse.model_validate(exp) for exp in view.exposures]


@router.post(
    "/{session_id}/exposures",
    response_model=ExposureCreateResponse,
    status_code=http_status.HTTP_201_CREATED,
)
def create_session_exposure(
    session_id: str,
    payload: ExposureCreateRequest,
    deps: Deps,
) -> ExposureCreateResponse:
    """Registra una nueva exposición en una sesión ``En curso``.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    exposure, exceeded_expected_warning = add_exposure_use_case(
        deps,
        session_id,
        CreateExposureInput(
            lens_id=payload.lens_id,
            effective_iso=payload.effective_iso,
            shutter_speed=payload.shutter_speed,
            aperture=payload.aperture,
            exposure_compensation=payload.exposure_compensation,
            filter=payload.filter,
            notes=payload.notes,
            taken_at=payload.taken_at,
        ),
    )
    return ExposureCreateResponse(
        exposure=ExposureResponse.model_validate(exposure),
        exceeded_expected_warning=exceeded_expected_warning,
    )


@router.put("/{session_id}/exposures/{exp_id}", response_model=ExposureResponse)
def update_session_exposure(
    session_id: str,
    exp_id: str,
    payload: ExposureUpdateRequest,
    deps: Deps,
) -> ExposureResponse:
    """Edita los metadatos de una exposición existente sin alterar su número.

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    exposure = update_exposure_use_case(
        deps,
        session_id,
        exp_id,
        UpdateExposureInput(
            lens_id=payload.lens_id,
            effective_iso=payload.effective_iso,
            shutter_speed=payload.shutter_speed,
            aperture=payload.aperture,
            exposure_compensation=payload.exposure_compensation,
            filter=payload.filter,
            notes=payload.notes,
        ),
    )
    return ExposureResponse.model_validate(exposure)


@router.post("/{session_id}/exposures/{exp_id}/annul", response_model=ExposureResponse)
def annul_session_exposure(
    session_id: str,
    exp_id: str,
    deps: Deps,
) -> ExposureResponse:
    """Anula una exposición sin borrado físico ni renumeración (``INV-07``).

    See: REQ-025..REQ-033 (AC-025.1..AC-033.1), INV-02..INV-07
    """
    exposure = annul_exposure_use_case(deps, session_id, exp_id)
    return ExposureResponse.model_validate(exposure)
