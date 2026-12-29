"""Selectores puros derivados para consultas, filtros y compatibilidad.

Opera exclusivamente sobre instantáneas inmutables ``CameraStudioDataset`` y
reglas puras de ``camera_studio.domain``, sin dependencias de frameworks ni
acceso a base de datos o reloj/IDs implícitos.

See: REQ-013, REQ-015, REQ-016, REQ-022, REQ-024, REQ-025 (AC-025.1),
    REQ-031, REQ-034 (AC-034.1), REQ-036 (AC-036.2), REQ-039, NFR-002
"""

from __future__ import annotations

from dataclasses import dataclass

from camera_studio.domain.film_roll_rules import is_roll_compatible_with_frame_format
from camera_studio.domain.types import (
    Accessory,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    DevSession,
    DevSessionStatus,
    EntityId,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    Lens,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)


@dataclass(frozen=True, slots=True)
class SessionExposuresView:
    """Vista ordenada de exposiciones de una sesión con sus conteos por estado.

    See: REQ-031, NFR-002
    """

    exposures: tuple[Exposure, ...]
    active_count: int
    annulled_count: int


@dataclass(frozen=True, slots=True)
class FilteredGearResult:
    """Resultado consolidado del filtrado de inventario de equipo propio.

    See: REQ-013, NFR-002
    """

    bodies: tuple[CameraBody, ...]
    lenses: tuple[Lens, ...]
    accessories: tuple[Accessory, ...]


def select_sorted_sessions(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    session_type: BodyTechnology | None = None,
    status: SessionStatus | None = None,
    kit_id: EntityId | None = None,
    include_archived: bool = False,
) -> tuple[PhotoSession, ...]:
    """Filtra y ordena sesiones priorizando ``En curso`` sobre ``Finalizada``.

    Oculta ``SessionStatus.ARCHIVED`` por defecto salvo que ``include_archived``
    sea ``True`` o que se solicite explícitamente ``status=SessionStatus.ARCHIVED``.
    La búsqueda textual (insensible a mayúsculas) evalúa ``title``, ``location``,
    ``notes`` y el ``code`` del rollo o placa vinculado.

    See: REQ-025 (AC-025.1), NFR-002
    """
    normalized_query = query.strip().casefold()
    show_archived = include_archived or status is SessionStatus.ARCHIVED

    roll_codes_by_id: dict[EntityId, str] = {}
    if normalized_query:
        roll_codes_by_id = {roll.id: roll.code.casefold() for roll in dataset.film_rolls}

    in_progress: list[PhotoSession] = []
    finished: list[PhotoSession] = []
    archived: list[PhotoSession] = []

    for session in dataset.photo_sessions:
        if session.status is SessionStatus.ARCHIVED and not show_archived:
            continue
        if session_type is not None and session.type is not session_type:
            continue
        if status is not None and session.status is not status:
            continue
        if kit_id is not None and session.kit_id != kit_id:
            continue
        if normalized_query:
            roll_code = (
                roll_codes_by_id.get(session.film_roll_id, "")
                if session.film_roll_id is not None
                else ""
            )
            if (
                normalized_query not in session.title.casefold()
                and normalized_query not in session.location.casefold()
                and normalized_query not in session.notes.casefold()
                and normalized_query not in roll_code
            ):
                continue

        if session.status is SessionStatus.IN_PROGRESS:
            in_progress.append(session)
        elif session.status is SessionStatus.FINISHED:
            finished.append(session)
        else:
            archived.append(session)

    in_progress.sort(key=lambda item: item.started_at, reverse=True)
    finished.sort(key=lambda item: item.started_at, reverse=True)
    archived.sort(key=lambda item: item.started_at, reverse=True)

    return (*in_progress, *finished, *archived)


def select_session_exposures(
    dataset: CameraStudioDataset,
    session_id: EntityId,
) -> SessionExposuresView:
    """Retorna exposiciones de una sesión ordenadas por ``frame_number`` ascendente.

    Incluye conteo de exposiciones ``Activa`` y ``Anulada`` sin renumeración.

    See: REQ-031, NFR-002
    """
    session_exposures = [exp for exp in dataset.exposures if exp.session_id == session_id]
    session_exposures.sort(key=lambda exp: exp.frame_number)

    active_count = 0
    annulled_count = 0
    for exp in session_exposures:
        if exp.status is ExposureStatus.ACTIVE:
            active_count += 1
        else:
            annulled_count += 1

    return SessionExposuresView(
        exposures=tuple(session_exposures),
        active_count=active_count,
        annulled_count=annulled_count,
    )


def select_eligible_rolls_for_body(
    dataset: CameraStudioDataset,
    body_id: EntityId,
) -> tuple[FilmRoll, ...]:
    """Retorna rollos/placas ``En Stock`` sin asignar compatibles con un cuerpo.

    Devuelve una tupla vacía si el cuerpo no existe o es ``Digital``.

    See: REQ-022, REQ-026, INV-02, INV-03, INV-06, NFR-002
    """
    body = next((item for item in dataset.camera_bodies if item.id == body_id), None)
    if body is None or body.technology is BodyTechnology.DIGITAL:
        return ()

    formats_by_id = {fmt.id: fmt for fmt in dataset.negative_formats}
    compatible_formats = tuple(
        formats_by_id[fmt_id] for fmt_id in body.compatible_format_ids if fmt_id in formats_by_id
    )
    if not compatible_formats:
        return ()

    return tuple(
        roll
        for roll in dataset.film_rolls
        if roll.status is FilmRollStatus.IN_STOCK
        and roll.session_id is None
        and any(is_roll_compatible_with_frame_format(roll, fmt) for fmt in compatible_formats)
    )


def select_pending_dev_rolls(dataset: CameraStudioDataset) -> tuple[FilmRoll, ...]:
    """Retorna rollos/placas expuestos pendientes de revelado.

    Incluye únicamente unidades en ``Expuesto (Por revelar)`` que no estén en
    ninguna ``DevSession`` con estado ``En curso`` o ``Pausada``, excluyendo
    siempre cualquier vínculo con sesiones digitales.

    See: REQ-034 (AC-034.1), REQ-036 (AC-036.2), INV-02, INV-06, NFR-002
    """
    active_dev_roll_ids: set[EntityId] = set()
    for dev_session in dataset.dev_sessions:
        if dev_session.status in (DevSessionStatus.IN_PROGRESS, DevSessionStatus.PAUSED):
            active_dev_roll_ids.update(dev_session.film_roll_ids)

    digital_session_ids = {
        session.id for session in dataset.photo_sessions if session.type is BodyTechnology.DIGITAL
    }

    return tuple(
        roll
        for roll in dataset.film_rolls
        if roll.status is FilmRollStatus.EXPOSED
        and roll.id not in active_dev_roll_ids
        and (roll.session_id is None or roll.session_id not in digital_session_ids)
    )


def select_active_dev_session(dataset: CameraStudioDataset) -> DevSession | None:
    """Retorna la sesión de revelado activa (``En curso`` o ``Pausada``), o ``None``.

    Si existiera más de una, devuelve la más reciente según ``updated_at``.

    See: REQ-039, INV-08
    """
    active = [
        dev_session
        for dev_session in dataset.dev_sessions
        if dev_session.status in (DevSessionStatus.IN_PROGRESS, DevSessionStatus.PAUSED)
    ]
    if not active:
        return None
    return max(active, key=lambda dev_session: dev_session.updated_at)


def select_filtered_rolls(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    status: FilmRollStatus | None = None,
    film_stock_id: EntityId | None = None,
    category: AnalogFormatCategory | None = None,
    modality: FilmModality | None = None,
) -> tuple[FilmRoll, ...]:
    """Filtra rollos y placas por texto (código, etiqueta, notas) y atributos.

    See: REQ-024 (AC-024.1), NFR-002
    """
    normalized_query = query.strip().casefold()

    result: list[FilmRoll] = []
    for roll in dataset.film_rolls:
        if status is not None and roll.status is not status:
            continue
        if film_stock_id is not None and roll.film_stock_id != film_stock_id:
            continue
        if category is not None and roll.format_category is not category:
            continue
        if modality is not None and roll.modality is not modality:
            continue
        if (
            normalized_query
            and normalized_query not in roll.code.casefold()
            and normalized_query not in roll.holder_label.casefold()
            and normalized_query not in roll.notes.casefold()
        ):
            continue
        result.append(roll)

    return tuple(result)


def select_compatible_lenses_for_body(
    dataset: CameraStudioDataset,
    body_id: EntityId,
    *,
    include_archived: bool = False,
) -> tuple[Lens, ...]:
    """Retorna lentes compatibles por montura con un cuerpo de lente intercambiable.

    Devuelve ``()`` si el cuerpo no existe o es de lente fijo.

    See: REQ-015, INV-04, NFR-002
    """
    body = next((item for item in dataset.camera_bodies if item.id == body_id), None)
    if body is None or not body.interchangeable_lens or body.mount_id is None:
        return ()

    return tuple(
        lens
        for lens in dataset.lenses
        if lens.mount_id == body.mount_id
        and (include_archived or lens.status is RecordStatus.ACTIVE)
    )


def select_compatible_accessories_for_body(
    dataset: CameraStudioDataset,
    body_id: EntityId,
    *,
    include_archived: bool = False,
) -> tuple[Accessory, ...]:
    """Retorna accesorios que listan explícitamente ``body_id`` como compatible.

    See: REQ-016, INV-04, NFR-002
    """
    return tuple(
        accessory
        for accessory in dataset.accessories
        if body_id in accessory.compatible_body_ids
        and (include_archived or accessory.status is RecordStatus.ACTIVE)
    )


def select_filtered_gear(
    dataset: CameraStudioDataset,
    *,
    query: str = "",
    include_archived: bool = False,
    technology: BodyTechnology | None = None,
    mount_id: EntityId | None = None,
    accessory_type_id: EntityId | None = None,
    compatible_body_id: EntityId | None = None,
) -> FilteredGearResult:
    """Filtra cuerpos, lentes y accesorios por texto, estado y atributos técnicos.

    See: REQ-013, REQ-015, REQ-016, NFR-002
    """
    normalized_query = query.strip().casefold()

    target_body: CameraBody | None = None
    if compatible_body_id is not None:
        target_body = next(
            (item for item in dataset.camera_bodies if item.id == compatible_body_id),
            None,
        )

    bodies = tuple(
        body
        for body in dataset.camera_bodies
        if (include_archived or body.status is RecordStatus.ACTIVE)
        and (technology is None or body.technology is technology)
        and (mount_id is None or body.mount_id == mount_id)
        and (
            not normalized_query
            or normalized_query in body.brand.casefold()
            or normalized_query in body.model.casefold()
            or normalized_query in body.nickname.casefold()
            or normalized_query in body.serial_number.casefold()
            or normalized_query in body.notes.casefold()
        )
    )

    lenses: tuple[Lens, ...]
    if compatible_body_id is not None and (
        target_body is None
        or not target_body.interchangeable_lens
        or target_body.mount_id is None
    ):
        lenses = ()
    else:
        required_lens_mount = (
            target_body.mount_id if target_body is not None else mount_id
        )
        lenses = tuple(
            lens
            for lens in dataset.lenses
            if (include_archived or lens.status is RecordStatus.ACTIVE)
            and (mount_id is None or lens.mount_id == mount_id)
            and (required_lens_mount is None or lens.mount_id == required_lens_mount)
            and (
                not normalized_query
                or normalized_query in lens.brand.casefold()
                or normalized_query in lens.model.casefold()
                or normalized_query in lens.notes.casefold()
            )
        )

    accessories = tuple(
        accessory
        for accessory in dataset.accessories
        if (include_archived or accessory.status is RecordStatus.ACTIVE)
        and (accessory_type_id is None or accessory.accessory_type_id == accessory_type_id)
        and (
            compatible_body_id is None
            or compatible_body_id in accessory.compatible_body_ids
        )
        and (
            not normalized_query
            or normalized_query in accessory.name.casefold()
            or normalized_query in accessory.notes.casefold()
        )
    )

    return FilteredGearResult(
        bodies=bodies,
        lenses=lenses,
        accessories=accessories,
    )
