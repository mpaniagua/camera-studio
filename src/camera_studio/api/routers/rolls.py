"""Router REST para alta, consulta, filtrado y archivo de rollos y placas/chasis.

Delega toda la lógica de negocio a ``session_use_cases`` y los filtros derivados
a ``selectors``, manteniendo handlers síncronos sin SQL ni rutas ``DELETE``.

See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from camera_studio.api.dependencies import get_app_dependencies
from camera_studio.api.schemas import (
    FilmRollArchiveRequest,
    FilmRollCreateRequest,
    FilmRollResponse,
)
from camera_studio.application.selectors import (
    select_eligible_rolls_for_body,
    select_filtered_rolls,
)
from camera_studio.application.services import AppDependencies
from camera_studio.application.session_use_cases import (
    archive_film_roll_use_case,
    create_film_roll_use_case,
)
from camera_studio.domain.film_roll_rules import FilmRollInput
from camera_studio.domain.types import (
    AnalogFormatCategory,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
)

router = APIRouter(prefix="/api/v1/rolls", tags=["Rollos y Placas"])

DepsDep = Annotated[AppDependencies, Depends(get_app_dependencies)]


def _matches_roll_filters(
    roll: FilmRoll,
    *,
    query: str,
    roll_status: FilmRollStatus | None,
    film_stock_id: str | None,
    category: AnalogFormatCategory | None,
    modality: FilmModality | None,
) -> bool:
    if roll_status is not None and roll.status is not roll_status:
        return False
    if film_stock_id is not None and roll.film_stock_id != film_stock_id:
        return False
    if category is not None and roll.format_category is not category:
        return False
    if modality is not None and roll.modality is not modality:
        return False
    normalized_query = query.strip().casefold()
    if not normalized_query:
        return True
    return (
        normalized_query in roll.code.casefold()
        or normalized_query in roll.holder_label.casefold()
        or normalized_query in roll.notes.casefold()
    )


@router.get("/", response_model=list[FilmRollResponse])
def list_rolls(
    deps: DepsDep,
    query: str = "",
    roll_status: Annotated[FilmRollStatus | None, Query(alias="status")] = None,
    film_stock_id: str | None = None,
    category: AnalogFormatCategory | None = None,
    modality: FilmModality | None = None,
    eligible_for_body_id: str | None = None,
) -> list[FilmRollResponse]:
    """Lista y filtra rollos y placas/chasis registrados en el inventario.

    Cuando ``eligible_for_body_id`` está presente, restringe el resultado a
    unidades ``En Stock`` compatibles con el cuerpo indicado usando
    ``select_eligible_rolls_for_body`` y aplica los filtros adicionales
    provistos.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
    """
    dataset = deps.repository.load_dataset()
    if eligible_for_body_id is not None:
        rolls = tuple(
            roll
            for roll in select_eligible_rolls_for_body(dataset, eligible_for_body_id)
            if _matches_roll_filters(
                roll,
                query=query,
                roll_status=roll_status,
                film_stock_id=film_stock_id,
                category=category,
                modality=modality,
            )
        )
    else:
        rolls = select_filtered_rolls(
            dataset,
            query=query,
            status=roll_status,
            film_stock_id=film_stock_id,
            category=category,
            modality=modality,
        )
    return [FilmRollResponse.model_validate(roll) for roll in rolls]


@router.post(
    "/",
    response_model=FilmRollResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_roll(
    payload: FilmRollCreateRequest,
    deps: DepsDep,
) -> FilmRollResponse:
    """Da de alta un rollo o placa/chasis en estado ``En Stock`` con código único.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
    """
    roll = create_film_roll_use_case(
        deps,
        FilmRollInput(
            film_stock_id=payload.film_stock_id,
            format_id=payload.format_id,
            expected_exposures=payload.expected_exposures,
            planned_effective_iso=payload.planned_effective_iso,
            holder_label=payload.holder_label,
            notes=payload.notes,
        ),
    )
    return FilmRollResponse.model_validate(roll)


@router.post("/{roll_id}/archive", response_model=FilmRollResponse)
def archive_roll(
    roll_id: str,
    deps: DepsDep,
    payload: FilmRollArchiveRequest | None = None,
) -> FilmRollResponse:
    """Archiva irreversiblemente un rollo o placa sin borrado físico.

    See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
    """
    reason = payload.reason if payload is not None else ""
    archived = archive_film_roll_use_case(deps, roll_id, reason=reason)
    return FilmRollResponse.model_validate(archived)
