"""Casos de uso de aplicación para rollos/placas, sesiones fotográficas y exposiciones.

Orquesta las reglas puras de dominio de ``film_roll_rules`` y ``session_rules``
con los puertos hexagonales ``AppDependencies`` y persiste cada mutación en una
única transacción atómica mediante ``WriteBatch`` (``NFR-005``). No importa
frameworks web, validación HTTP, plantillas ni ORM.

See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
"""

from __future__ import annotations

from camera_studio.application.services import AppDependencies
from camera_studio.domain.errors import EntityNotFoundError
from camera_studio.domain.film_roll_rules import (
    FilmRollInput,
    archive_film_roll,
    create_film_roll,
)
from camera_studio.domain.session_rules import (
    CreateExposureInput,
    StartPhotoSessionInput,
    UpdateExposureInput,
    annul_exposure,
    create_exposure,
    finish_photo_session,
    set_photo_session_archive_state,
    start_photo_session,
    update_exposure,
)
from camera_studio.domain.types import (
    CameraBody,
    CameraStudioDataset,
    EntityId,
    Exposure,
    FilmRoll,
    Kit,
    PhotoSession,
)
from camera_studio.infrastructure.ports import WriteBatch


def _require_film_roll(dataset: CameraStudioDataset, roll_id: EntityId) -> FilmRoll:
    roll = next((item for item in dataset.film_rolls if item.id == roll_id), None)
    if roll is None:
        raise EntityNotFoundError("rollo o placa", roll_id)
    return roll


def _require_photo_session(dataset: CameraStudioDataset, session_id: EntityId) -> PhotoSession:
    session = next((item for item in dataset.photo_sessions if item.id == session_id), None)
    if session is None:
        raise EntityNotFoundError("sesión fotográfica", session_id)
    return session


def _require_kit(dataset: CameraStudioDataset, kit_id: EntityId) -> Kit:
    kit = next((item for item in dataset.kits if item.id == kit_id), None)
    if kit is None:
        raise EntityNotFoundError("kit", kit_id)
    return kit


def _require_camera_body(dataset: CameraStudioDataset, body_id: EntityId) -> CameraBody:
    body = next((item for item in dataset.camera_bodies if item.id == body_id), None)
    if body is None:
        raise EntityNotFoundError("cuerpo de cámara", body_id)
    return body


def _require_session_exposure(
    dataset: CameraStudioDataset,
    session_id: EntityId,
    exposure_id: EntityId,
) -> Exposure:
    exposure = next(
        (
            item
            for item in dataset.exposures
            if item.id == exposure_id and item.session_id == session_id
        ),
        None,
    )
    if exposure is None:
        raise EntityNotFoundError("exposición", exposure_id)
    return exposure


def create_film_roll_use_case(
    deps: AppDependencies,
    data: FilmRollInput,
) -> FilmRoll:
    """Crea un rollo o placa/chasis en ``En Stock`` y actualiza su secuencia de código.

    Persiste atómicamente ``(roll, updated_sequence)`` en un único ``WriteBatch``
    para garantizar códigos deterministas consecutivos sin huecos ni colisiones.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    roll, updated_sequence = create_film_roll(
        id=deps.id_generator.generate_id(),
        data=data,
        film_stocks=dataset.film_stocks,
        formats=dataset.negative_formats,
        sequences=dataset.code_sequences,
        year=deps.clock.current_local_year(),
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(
        WriteBatch(
            code_sequences=(updated_sequence,),
            film_rolls=(roll,),
        )
    )
    return roll


def archive_film_roll_use_case(
    deps: AppDependencies,
    roll_id: EntityId,
    reason: str = "",
) -> FilmRoll:
    """Archiva de forma irreversible un rollo o placa existente sin borrado físico.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    roll = _require_film_roll(dataset, roll_id)
    archived_roll = archive_film_roll(roll, reason, deps.clock.now_iso())
    deps.repository.commit_batch(WriteBatch(film_rolls=(archived_roll,)))
    return archived_roll


def start_photo_session_use_case(
    deps: AppDependencies,
    data: StartPhotoSessionInput,
) -> PhotoSession:
    """Inicia una sesión fotográfica analógica o digital de forma atómica.

    En sesiones analógicas persiste simultáneamente la sesión ``En curso`` y la
    transición del rollo/placa vinculado a ``Cargado`` en un único ``WriteBatch``.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session, updated_roll = start_photo_session(
        session_id=deps.id_generator.generate_id(),
        data=data,
        kits=dataset.kits,
        bodies=dataset.camera_bodies,
        formats=dataset.negative_formats,
        film_rolls=dataset.film_rolls,
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(
        WriteBatch(
            film_rolls=(updated_roll,) if updated_roll is not None else (),
            photo_sessions=(session,),
        )
    )
    return session


def finish_photo_session_use_case(
    deps: AppDependencies,
    session_id: EntityId,
) -> PhotoSession:
    """Finaliza una sesión ``En curso`` y, si es analógica, marca el rollo como expuesto.

    Persiste atómicamente la sesión ``Finalizada`` y el rollo/placa en estado
    ``Expuesto (Por revelar)`` dentro de un único ``WriteBatch``.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session = _require_photo_session(dataset, session_id)
    linked_roll = (
        next((item for item in dataset.film_rolls if item.id == session.film_roll_id), None)
        if session.film_roll_id is not None
        else None
    )
    finished_session, updated_roll = finish_photo_session(
        session=session,
        roll=linked_roll,
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(
        WriteBatch(
            film_rolls=(updated_roll,) if updated_roll is not None else (),
            photo_sessions=(finished_session,),
        )
    )
    return finished_session


def set_photo_session_archive_use_case(
    deps: AppDependencies,
    session_id: EntityId,
    archived: bool,
) -> PhotoSession:
    """Archiva una sesión ``Finalizada`` o reactiva una sesión ``Archivada``.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session = _require_photo_session(dataset, session_id)
    updated_session = set_photo_session_archive_state(
        session=session,
        archived=archived,
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(WriteBatch(photo_sessions=(updated_session,)))
    return updated_session


def add_exposure_use_case(
    deps: AppDependencies,
    session_id: EntityId,
    data: CreateExposureInput,
) -> tuple[Exposure, bool]:
    """Registra una exposición en una sesión ``En curso`` y persiste el resultado.

    Retorna ``(exposure, exceeded_expected_warning)`` para que los adaptadores
    primarios informen advertencias suaves en rollos sin bloquear la captura.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session = _require_photo_session(dataset, session_id)
    kit = _require_kit(dataset, session.kit_id)
    body = _require_camera_body(dataset, session.body_id)
    roll = (
        _require_film_roll(dataset, session.film_roll_id)
        if session.film_roll_id is not None
        else None
    )
    exposure, exceeded_expected_warning = create_exposure(
        exposure_id=deps.id_generator.generate_id(),
        session=session,
        data=data,
        kit=kit,
        body=body,
        roll=roll,
        existing_exposures=dataset.exposures,
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(WriteBatch(exposures=(exposure,)))
    return exposure, exceeded_expected_warning


def update_exposure_use_case(
    deps: AppDependencies,
    session_id: EntityId,
    exposure_id: EntityId,
    data: UpdateExposureInput,
) -> Exposure:
    """Actualiza los metadatos de una exposición perteneciente a ``session_id``.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    session = _require_photo_session(dataset, session_id)
    current = _require_session_exposure(dataset, session_id, exposure_id)
    kit = _require_kit(dataset, session.kit_id)
    body = _require_camera_body(dataset, session.body_id)
    updated_exposure = update_exposure(
        current=current,
        data=data,
        kit=kit,
        body=body,
        now_iso=deps.clock.now_iso(),
    )
    deps.repository.commit_batch(WriteBatch(exposures=(updated_exposure,)))
    return updated_exposure


def annul_exposure_use_case(
    deps: AppDependencies,
    session_id: EntityId,
    exposure_id: EntityId,
) -> Exposure:
    """Anula una exposición perteneciente a ``session_id`` sin renumerar ni borrar.

    See: REQ-019..REQ-033 (AC-019.1..AC-033.1), INV-01..INV-07, NFR-005
    """
    dataset = deps.repository.load_dataset()
    _require_photo_session(dataset, session_id)
    current = _require_session_exposure(dataset, session_id, exposure_id)
    annulled = annul_exposure(current=current, now_iso=deps.clock.now_iso())
    deps.repository.commit_batch(WriteBatch(exposures=(annulled,)))
    return annulled
