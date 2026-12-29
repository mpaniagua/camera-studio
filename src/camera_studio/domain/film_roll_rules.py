"""Reglas puras de dominio para el ciclo de vida de rollos y placas/chasis.

Implementa el grafo acíclico estricto de estados (`INV-02`), compatibilidad
entre material fotosensible y formato de cuadro, alta con código determinista
inmutable (`INV-01`, `INV-03`) y archivo irreversible sin borrado físico
(`INV-07`).

See: REQ-019..REQ-024 (AC-019.1..AC-024.1), INV-01, INV-02, INV-03, INV-07
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Final

from camera_studio.domain.errors import (
    EntityNotFoundError,
    InvalidStateTransitionError,
    ValidationError,
)
from camera_studio.domain.roll_code import allocate_next_roll_code
from camera_studio.domain.types import (
    AnalogFormatCategory,
    CodeSequence,
    EntityId,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FormatCategory,
    IsoTimestamp,
    NegativeFormat,
    RecordStatus,
)

_ALLOWED_TRANSITIONS: Final[dict[FilmRollStatus, frozenset[FilmRollStatus]]] = {
    FilmRollStatus.IN_STOCK: frozenset({FilmRollStatus.LOADED, FilmRollStatus.ARCHIVED}),
    FilmRollStatus.LOADED: frozenset({FilmRollStatus.EXPOSED}),
    FilmRollStatus.EXPOSED: frozenset({FilmRollStatus.DEVELOPED}),
    FilmRollStatus.DEVELOPED: frozenset({FilmRollStatus.ARCHIVED}),
    FilmRollStatus.ARCHIVED: frozenset(),
}


@dataclass(frozen=True, slots=True)
class FilmRollInput:
    """Datos de entrada para el alta de un rollo o placa/chasis en estado ``En Stock``.

    See: REQ-019 (AC-019.1, AC-019.2), REQ-020 (AC-020.1, AC-020.2), INV-01, INV-03
    """

    film_stock_id: EntityId
    format_id: EntityId
    expected_exposures: int
    planned_effective_iso: int
    holder_label: str
    notes: str


def is_valid_film_roll_transition(
    from_status: FilmRollStatus,
    to_status: FilmRollStatus,
) -> bool:
    """Indica si una transición de estado de rollo/placa pertenece al grafo ``INV-02``.

    Solo se permiten las aristas acíclicas:
    - ``En Stock -> Cargado``
    - ``En Stock -> Archivado``
    - ``Cargado -> Expuesto (Por revelar)``
    - ``Expuesto (Por revelar) -> Revelado``
    - ``Revelado -> Archivado``

    See: REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2), INV-02
    """
    return to_status in _ALLOWED_TRANSITIONS[from_status]


def assert_valid_film_roll_transition(
    from_status: FilmRollStatus,
    to_status: FilmRollStatus,
) -> None:
    """Verifica una transición del grafo ``INV-02`` o lanza ``InvalidStateTransitionError``.

    See: REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2), INV-02
    """
    if not is_valid_film_roll_transition(from_status, to_status):
        allowed = _ALLOWED_TRANSITIONS[from_status]
        if allowed:
            allowed_labels = ", ".join(sorted(status.value for status in allowed))
            reason = (
                f"Desde '{from_status.value}' solo se permiten transiciones hacia: "
                f"{allowed_labels} (INV-02)."
            )
        else:
            reason = (
                f"El estado '{from_status.value}' es terminal y no admite transiciones (INV-02)."
            )
        raise InvalidStateTransitionError(from_status.value, to_status.value, reason=reason)


def is_roll_compatible_with_frame_format(
    roll: FilmRoll,
    frame_format: NegativeFormat,
) -> bool:
    """Determina si un rollo o placa es compatible con un formato de cuadro dado.

    - Los formatos digitales nunca son compatibles con película analógica.
    - En ``Gran Formato`` (placas/chasis), exige coincidencia exacta de ``format_id``
      (una placa ``4×5`` solo es compatible con ``4×5``, no con ``8×10``).
    - En ``35mm`` y ``Formato Medio 120``, es compatible si la categoría del formato
      de cuadro coincide con ``roll.format_category``.

    See: REQ-022 (AC-022.1), REQ-026 (AC-026.1, AC-026.2), INV-02, INV-03
    """
    if frame_format.category is FormatCategory.DIGITAL:
        return False
    if roll.format_category is AnalogFormatCategory.LARGE_FORMAT:
        return roll.format_id == frame_format.id
    return frame_format.category.value == roll.format_category.value


def create_film_roll(
    id: EntityId,
    data: FilmRollInput,
    film_stocks: Sequence[FilmStock],
    formats: Sequence[NegativeFormat],
    sequences: Sequence[CodeSequence],
    year: int,
    now_iso: IsoTimestamp,
) -> tuple[FilmRoll, CodeSequence]:
    """Crea un rollo o placa/chasis en estado ``En Stock`` con código determinista.

    Valida existencia y estado ``Activo`` del tipo de película y formato,
    coherencia de categoría analógica, prefijo de código no vacío, ISO efectivo
    planeado positivo y capacidad esperada (forzada a ``1`` en ``Placa/Chasis``).

    See: REQ-019 (AC-019.1, AC-019.2), REQ-020 (AC-020.1, AC-020.2), INV-01, INV-02, INV-03
    """
    film_stock = next((stock for stock in film_stocks if stock.id == data.film_stock_id), None)
    if film_stock is None:
        raise EntityNotFoundError("el tipo de película", data.film_stock_id)
    if film_stock.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"El tipo de película '{film_stock.name}' está archivado y no admite nuevas altas.",
            {"film_stock_id": film_stock.id, "status": film_stock.status.value},
        )

    fmt = next((item for item in formats if item.id == data.format_id), None)
    if fmt is None:
        raise EntityNotFoundError("el formato de película", data.format_id)
    if fmt.status is not RecordStatus.ACTIVE:
        raise ValidationError(
            f"El formato '{fmt.name}' está archivado y no admite nuevas altas.",
            {"format_id": fmt.id, "status": fmt.status.value},
        )
    if fmt.category is FormatCategory.DIGITAL:
        raise ValidationError(
            f"El formato '{fmt.name}' es digital y no puede usarse para rollos o placas.",
            {"format_id": fmt.id, "category": fmt.category.value},
        )
    if fmt.code_prefix is None or not fmt.code_prefix.strip():
        raise ValidationError(
            f"El formato '{fmt.name}' debe tener un prefijo de código válido para emitir códigos.",
            {"format_id": fmt.id},
        )

    analog_category = AnalogFormatCategory(fmt.category.value)
    if analog_category not in film_stock.available_categories:
        raise ValidationError(
            f"El tipo de película '{film_stock.name}' no está disponible en categoría "
            f"'{analog_category.value}'.",
            {
                "film_stock_id": film_stock.id,
                "format_category": analog_category.value,
                "available_categories": [cat.value for cat in film_stock.available_categories],
            },
        )

    if isinstance(data.planned_effective_iso, bool) or data.planned_effective_iso <= 0:
        raise ValidationError(
            "El ISO efectivo planeado debe ser un entero positivo mayor que cero.",
            {"planned_effective_iso": data.planned_effective_iso},
        )

    if analog_category is AnalogFormatCategory.LARGE_FORMAT:
        modality = FilmModality.SHEET_HOLDER
        expected_exposures = 1
    else:
        modality = FilmModality.ROLL
        if isinstance(data.expected_exposures, bool) or data.expected_exposures <= 0:
            raise ValidationError(
                "La cantidad de exposiciones esperadas para un rollo debe ser un entero positivo.",
                {"expected_exposures": data.expected_exposures},
            )
        expected_exposures = data.expected_exposures

    code, updated_sequence = allocate_next_roll_code(fmt.code_prefix, year, sequences)

    roll = FilmRoll(
        id=id,
        code=code,
        film_stock_id=film_stock.id,
        format_id=fmt.id,
        format_category=analog_category,
        modality=modality,
        expected_exposures=expected_exposures,
        planned_effective_iso=data.planned_effective_iso,
        holder_label=data.holder_label.strip(),
        status=FilmRollStatus.IN_STOCK,
        session_id=None,
        dev_session_id=None,
        archive_reason="",
        notes=data.notes.strip(),
        created_at=now_iso,
        updated_at=now_iso,
    )
    return roll, updated_sequence


def archive_film_roll(
    roll: FilmRoll,
    reason: str,
    now_iso: IsoTimestamp,
) -> FilmRoll:
    """Archiva de forma irreversible un rollo/placa en estado ``En Stock`` o ``Revelado``.

    Preserva intactos el código emitido y todos los vínculos históricos (``INV-01``,
    ``INV-07``). Rechaza archivar registros en ``Cargado``, ``Expuesto (Por revelar)``
    o ya en ``Archivado``.

    See: REQ-021 (AC-021.1), REQ-023 (AC-023.1, AC-023.2), INV-01, INV-02, INV-07
    """
    assert_valid_film_roll_transition(roll.status, FilmRollStatus.ARCHIVED)
    return replace(
        roll,
        status=FilmRollStatus.ARCHIVED,
        archive_reason=reason.strip(),
        updated_at=now_iso,
    )
