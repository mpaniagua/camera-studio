"""Reglas puras de dominio para sesiones fotográficas y exposiciones.

Implementa el inicio/cierre/archivo de sesiones analógicas y digitales,
la relación 1:1 con rollos/placas (``INV-02``), el tope determinista de
Gran Formato (``INV-03``), la selección de lentes pertenecientes al Kit
(``INV-05``), el bloqueo de película en sesiones digitales (``INV-06``) y
la anulación sin borrado físico ni renumeración (``INV-07``).

See: REQ-025..REQ-033 (AC-026.1..AC-033.1), INV-02..INV-07
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace

from camera_studio.domain.errors import (
    DomainErrorCode,
    EntityNotFoundError,
    ExposureRuleError,
    InvalidStateTransitionError,
    RollAssignmentError,
    ValidationError,
)
from camera_studio.domain.film_roll_rules import (
    assert_valid_film_roll_transition,
    is_roll_compatible_with_frame_format,
)
from camera_studio.domain.kit_rules import get_kit_lens_ids
from camera_studio.domain.types import (
    BodyTechnology,
    CameraBody,
    EntityId,
    Exposure,
    ExposureStatus,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    IsoTimestamp,
    Kit,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)


@dataclass(frozen=True, slots=True)
class StartPhotoSessionInput:
    """Datos de entrada para iniciar una nueva sesión fotográfica.

    See: REQ-025, REQ-026 (AC-026.1, AC-026.2), REQ-027 (AC-027.1, AC-027.2),
        REQ-028 (AC-028.1), INV-02, INV-03, INV-06
    """

    title: str
    kit_id: EntityId
    film_roll_id: EntityId | None
    frame_format_id: EntityId | None
    location: str
    notes: str
    override_expected_exposures: int | None = None


@dataclass(frozen=True, slots=True)
class CreateExposureInput:
    """Datos de entrada para registrar una nueva exposición en una sesión.

    See: REQ-029 (AC-029.1, AC-029.2), REQ-030 (AC-030.1..AC-030.3),
        INV-03, INV-05
    """

    lens_id: EntityId | None
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str
    taken_at: IsoTimestamp | None = None


@dataclass(frozen=True, slots=True)
class UpdateExposureInput:
    """Datos de entrada para actualizar una exposición existente.

    See: REQ-029, REQ-030 (AC-030.1), INV-05
    """

    lens_id: EntityId | None
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str


def _validate_positive_int(value: int, field_name: str, label: str) -> None:
    if isinstance(value, bool) or value <= 0:
        raise ValidationError(
            f"{label} debe ser un entero positivo mayor que cero.",
            {"field": field_name, field_name: value},
        )


def _resolve_exposure_lens_id(
    requested_lens_id: EntityId | None,
    kit: Kit,
    body: CameraBody,
    *,
    inherit_default: bool,
) -> EntityId | None:
    if not body.interchangeable_lens:
        if requested_lens_id is not None:
            raise ExposureRuleError(
                DomainErrorCode.LENS_NOT_IN_KIT,
                f"El cuerpo de lente fijo '{body.brand} {body.model}' no admite lentes externos.",
                {"body_id": body.id, "lens_id": requested_lens_id},
            )
        return None

    kit_lens_ids = get_kit_lens_ids(kit)
    resolved_lens_id = (
        requested_lens_id
        if requested_lens_id is not None
        else (kit.default_lens_id if inherit_default else None)
    )
    if resolved_lens_id is None or resolved_lens_id not in kit_lens_ids:
        raise ExposureRuleError(
            DomainErrorCode.LENS_NOT_IN_KIT,
            f"El lente seleccionado no pertenece al kit '{kit.name}' (INV-05).",
            {
                "kit_id": kit.id,
                "lens_id": resolved_lens_id,
                "allowed_lens_ids": list(kit_lens_ids),
            },
        )
    return resolved_lens_id


def start_photo_session(
    session_id: EntityId,
    data: StartPhotoSessionInput,
    kits: Sequence[Kit],
    bodies: Sequence[CameraBody],
    formats: Sequence[NegativeFormat],
    film_rolls: Sequence[FilmRoll],
    now_iso: IsoTimestamp,
) -> tuple[PhotoSession, FilmRoll | None]:
    """Inicia una sesión fotográfica analógica o digital en estado ``En curso``.

    En sesiones digitales rechaza vincular película (``INV-06``). En sesiones
    analógicas valida que el rollo/placa esté en ``En Stock`` sin sesión previa
    (``INV-02``), resuelve y valida compatibilidad de formato de cuadro,
    permite sobrescribir ``expected_exposures`` solo en modalidad ``Rollo``
    (forzando ``1`` en ``Placa/Chasis`` según ``INV-03``) y transiciona
    atómicamente el rollo/placa a ``Cargado``. Permite múltiples sesiones
    ``En curso`` simultáneas con el mismo cuerpo o kit.

    See: REQ-025..REQ-033 (AC-026.1, AC-026.2, AC-027.1, AC-027.2, AC-028.1,
        AC-022.1), INV-02..INV-07
    """
    title = data.title.strip()
    if not title:
        raise ValidationError(
            "El título de la sesión fotográfica no puede estar vacío.",
            {"field": "title"},
        )

    kit = next((item for item in kits if item.id == data.kit_id), None)
    if kit is None:
        raise EntityNotFoundError("kit", data.kit_id)
    if kit.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"El kit '{kit.name}' está archivado y no puede usarse para iniciar una sesión.",
            {"kit_id": kit.id, "status": kit.status.value},
        )

    body = next((item for item in bodies if item.id == kit.body_id), None)
    if body is None:
        raise EntityNotFoundError("cuerpo de cámara", kit.body_id)
    if body.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"El cuerpo '{body.brand} {body.model}' está archivado y no puede usarse.",
            {"body_id": body.id, "status": body.status.value},
        )

    format_map = {fmt.id: fmt for fmt in formats}

    if body.technology is BodyTechnology.DIGITAL:
        if data.film_roll_id is not None:
            raise RollAssignmentError(
                DomainErrorCode.DIGITAL_FILM_FORBIDDEN,
                "Las sesiones digitales no admiten vincular un rollo o placa (INV-06).",
                {"kit_id": kit.id, "film_roll_id": data.film_roll_id},
            )
        if data.frame_format_id is not None:
            frame_format = format_map.get(data.frame_format_id)
            if frame_format is None:
                raise EntityNotFoundError("formato de cuadro", data.frame_format_id)
            if frame_format.id not in body.compatible_format_ids:
                raise ValidationError(
                    f"El formato '{frame_format.name}' no es compatible con el cuerpo "
                    f"'{body.brand} {body.model}'.",
                    {"frame_format_id": frame_format.id, "body_id": body.id},
                )
        session = PhotoSession(
            id=session_id,
            title=title,
            type=BodyTechnology.DIGITAL,
            kit_id=kit.id,
            body_id=body.id,
            film_roll_id=None,
            frame_format_id=data.frame_format_id,
            location=data.location.strip(),
            notes=data.notes.strip(),
            status=SessionStatus.IN_PROGRESS,
            started_at=now_iso,
            finished_at=None,
            created_at=now_iso,
            updated_at=now_iso,
        )
        return session, None

    # Sesión analógica
    if data.film_roll_id is None:
        raise ValidationError(
            "Una sesión analógica exige seleccionar un rollo o placa en estado En Stock.",
            {"field": "film_roll_id"},
        )

    roll = next((item for item in film_rolls if item.id == data.film_roll_id), None)
    if roll is None:
        raise EntityNotFoundError("rollo o placa", data.film_roll_id)

    if roll.status is not FilmRollStatus.IN_STOCK or roll.session_id is not None:
        raise RollAssignmentError(
            DomainErrorCode.ROLL_ALREADY_ASSIGNED,
            f"El rollo o placa '{roll.code}' ya no está disponible para cargarse "
            f"(estado actual: '{roll.status.value}').",
            {
                "film_roll_id": roll.id,
                "roll_code": roll.code,
                "status": roll.status.value,
                "session_id": roll.session_id,
            },
        )

    if data.frame_format_id is not None:
        frame_format = format_map.get(data.frame_format_id)
        if frame_format is None:
            raise EntityNotFoundError("formato de cuadro", data.frame_format_id)
        if frame_format.id not in body.compatible_format_ids:
            raise ValidationError(
                f"El formato '{frame_format.name}' no es compatible con el cuerpo "
                f"'{body.brand} {body.model}'.",
                {"frame_format_id": frame_format.id, "body_id": body.id},
            )
        if not is_roll_compatible_with_frame_format(roll, frame_format):
            raise ValidationError(
                f"El rollo o placa '{roll.code}' ({roll.format_category.value}) no es "
                f"compatible con el formato '{frame_format.name}'.",
                {
                    "film_roll_id": roll.id,
                    "roll_category": roll.format_category.value,
                    "frame_format_id": frame_format.id,
                    "frame_format_category": frame_format.category.value,
                },
            )
    else:
        compatible_formats = [
            format_map[fmt_id]
            for fmt_id in body.compatible_format_ids
            if fmt_id in format_map
            and is_roll_compatible_with_frame_format(roll, format_map[fmt_id])
        ]
        if not compatible_formats:
            raise ValidationError(
                f"El cuerpo '{body.brand} {body.model}' no tiene ningún formato compatible "
                f"con el rollo o placa '{roll.code}' ({roll.format_category.value}).",
                {"body_id": body.id, "film_roll_id": roll.id},
            )
        if len(compatible_formats) > 1:
            raise ValidationError(
                f"El cuerpo '{body.brand} {body.model}' admite varios formatos compatibles "
                f"con '{roll.code}'; debe indicar el formato de cuadro.",
                {
                    "body_id": body.id,
                    "film_roll_id": roll.id,
                    "compatible_format_ids": [fmt.id for fmt in compatible_formats],
                },
            )
        frame_format = compatible_formats[0]

    if roll.modality is FilmModality.SHEET_HOLDER:
        expected_exposures = 1
    elif data.override_expected_exposures is not None:
        _validate_positive_int(
            data.override_expected_exposures,
            "override_expected_exposures",
            "La cantidad esperada de exposiciones",
        )
        expected_exposures = data.override_expected_exposures
    else:
        expected_exposures = roll.expected_exposures

    assert_valid_film_roll_transition(roll.status, FilmRollStatus.LOADED)
    updated_roll = replace(
        roll,
        expected_exposures=expected_exposures,
        status=FilmRollStatus.LOADED,
        session_id=session_id,
        updated_at=now_iso,
    )
    session = PhotoSession(
        id=session_id,
        title=title,
        type=BodyTechnology.ANALOG,
        kit_id=kit.id,
        body_id=body.id,
        film_roll_id=roll.id,
        frame_format_id=frame_format.id,
        location=data.location.strip(),
        notes=data.notes.strip(),
        status=SessionStatus.IN_PROGRESS,
        started_at=now_iso,
        finished_at=None,
        created_at=now_iso,
        updated_at=now_iso,
    )
    return session, updated_roll


def finish_photo_session(
    session: PhotoSession,
    roll: FilmRoll | None,
    now_iso: IsoTimestamp,
) -> tuple[PhotoSession, FilmRoll | None]:
    """Finaliza una sesión fotográfica ``En curso`` incluso con ``0`` exposiciones.

    En sesiones analógicas exige el rollo/placa coincidente y lo transiciona
    atómicamente a ``Expuesto (Por revelar)`` (``INV-02``).

    See: REQ-032 (AC-032.1, AC-032.2), INV-02
    """
    if session.status is not SessionStatus.IN_PROGRESS:
        raise InvalidStateTransitionError(
            session.status.value,
            SessionStatus.FINISHED.value,
            reason="Solo se pueden finalizar sesiones en estado 'En curso'.",
        )

    finished_session = replace(
        session,
        status=SessionStatus.FINISHED,
        finished_at=now_iso,
        updated_at=now_iso,
    )

    if session.type is BodyTechnology.DIGITAL:
        return finished_session, None

    if roll is None or roll.id != session.film_roll_id:
        raise ValidationError(
            "La sesión analógica requiere su rollo o placa vinculado para finalizarse.",
            {"session_id": session.id, "expected_film_roll_id": session.film_roll_id},
        )

    assert_valid_film_roll_transition(roll.status, FilmRollStatus.EXPOSED)
    exposed_roll = replace(roll, status=FilmRollStatus.EXPOSED, updated_at=now_iso)
    return finished_session, exposed_roll


def set_photo_session_archive_state(
    session: PhotoSession,
    archived: bool,
    now_iso: IsoTimestamp,
) -> PhotoSession:
    """Archiva una sesión ``Finalizada`` o reactiva una sesión ``Archivada``.

    Rechaza archivar sesiones ``En curso`` o ya ``Archivada``, y rechaza
    desarchivar sesiones que no estén ``Archivada`` (``INV-07``).

    See: REQ-033 (AC-033.1), INV-07
    """
    if archived:
        if session.status is not SessionStatus.FINISHED:
            raise InvalidStateTransitionError(
                session.status.value,
                SessionStatus.ARCHIVED.value,
                reason="Solo se pueden archivar sesiones en estado 'Finalizada'.",
            )
        return replace(session, status=SessionStatus.ARCHIVED, updated_at=now_iso)

    if session.status is not SessionStatus.ARCHIVED:
        raise InvalidStateTransitionError(
            session.status.value,
            SessionStatus.FINISHED.value,
            reason="Solo se pueden reactivar sesiones en estado 'Archivada'.",
        )
    return replace(session, status=SessionStatus.FINISHED, updated_at=now_iso)


def create_exposure(
    exposure_id: EntityId,
    session: PhotoSession,
    data: CreateExposureInput,
    kit: Kit,
    body: CameraBody,
    roll: FilmRoll | None,
    existing_exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> tuple[Exposure, bool]:
    """Registra una exposición en una sesión ``En curso`` y devuelve alerta de capacidad.

    Asigna ``frame_number`` estrictamente creciente sin renumerar jamás. Valida
    que el lente pertenezca al Kit (o hereda ``default_lens_id`` en cuerpos de
    lentes intercambiables; exige ``None`` en lente fijo) según ``INV-05``.
    Bloquea una segunda exposición ``Activa`` en placas de Gran Formato
    (``INV-03``). En ``Rollo``, devuelve ``exceeded_expected_warning=True`` al
    alcanzar o superar ``roll.expected_exposures`` sin bloquear el registro.

    See: REQ-029..REQ-031 (AC-029.1, AC-029.2, AC-030.1..AC-030.3, AC-031.2),
        INV-03, INV-05, INV-07
    """
    if session.status is not SessionStatus.IN_PROGRESS:
        raise InvalidStateTransitionError(
            session.status.value,
            "Nueva exposición",
            reason="Solo se pueden registrar exposiciones en sesiones 'En curso'.",
        )

    _validate_positive_int(data.effective_iso, "effective_iso", "El ISO efectivo")
    resolved_lens_id = _resolve_exposure_lens_id(
        data.lens_id,
        kit,
        body,
        inherit_default=True,
    )

    session_exposures = [exp for exp in existing_exposures if exp.session_id == session.id]
    frame_number = max((exp.frame_number for exp in session_exposures), default=0) + 1
    active_count = sum(1 for exp in session_exposures if exp.status is ExposureStatus.ACTIVE)

    if roll is not None and roll.modality is FilmModality.SHEET_HOLDER and active_count >= 1:
        raise ExposureRuleError(
            DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED,
            f"La placa/chasis '{roll.code}' de Gran Formato admite máximo 1 exposición activa "
            f"(INV-03).",
            {
                "film_roll_id": roll.id,
                "roll_code": roll.code,
                "active_exposures": active_count,
            },
        )

    exceeded_expected_warning = bool(
        roll is not None
        and roll.modality is FilmModality.ROLL
        and (active_count + 1) >= roll.expected_exposures
    )
    taken_at = data.taken_at if data.taken_at is not None else now_iso

    exposure = Exposure(
        id=exposure_id,
        session_id=session.id,
        frame_number=frame_number,
        taken_at=taken_at,
        lens_id=resolved_lens_id,
        effective_iso=data.effective_iso,
        shutter_speed=data.shutter_speed.strip(),
        aperture=data.aperture.strip(),
        exposure_compensation=data.exposure_compensation.strip(),
        filter=data.filter.strip(),
        notes=data.notes.strip(),
        status=ExposureStatus.ACTIVE,
        created_at=now_iso,
        updated_at=now_iso,
    )
    return exposure, exceeded_expected_warning


def update_exposure(
    current: Exposure,
    data: UpdateExposureInput,
    kit: Kit,
    body: CameraBody,
    now_iso: IsoTimestamp,
) -> Exposure:
    """Actualiza los metadatos de una exposición conservando número y estado.

    Permite editar exposiciones tanto en sesiones ``En curso`` como
    ``Finalizadas``. Valida ``effective_iso > 0`` y pertenencia del lente al
    Kit (``INV-05``).

    See: REQ-029, REQ-030 (AC-030.1), INV-05
    """
    _validate_positive_int(data.effective_iso, "effective_iso", "El ISO efectivo")
    resolved_lens_id = _resolve_exposure_lens_id(
        data.lens_id,
        kit,
        body,
        inherit_default=False,
    )
    return replace(
        current,
        lens_id=resolved_lens_id,
        effective_iso=data.effective_iso,
        shutter_speed=data.shutter_speed.strip(),
        aperture=data.aperture.strip(),
        exposure_compensation=data.exposure_compensation.strip(),
        filter=data.filter.strip(),
        notes=data.notes.strip(),
        updated_at=now_iso,
    )


def annul_exposure(current: Exposure, now_iso: IsoTimestamp) -> Exposure:
    """Marca una exposición ``Activa`` como ``Anulada`` sin renumerar (``INV-07``).

    See: REQ-031 (AC-031.1, AC-031.2), INV-07
    """
    if current.status is ExposureStatus.ANNULLED:
        raise InvalidStateTransitionError(
            current.status.value,
            ExposureStatus.ANNULLED.value,
            reason="La exposición ya se encuentra en estado 'Anulada'.",
        )
    return replace(current, status=ExposureStatus.ANNULLED, updated_at=now_iso)
