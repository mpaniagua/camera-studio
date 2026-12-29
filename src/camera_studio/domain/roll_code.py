"""Generador determinista de códigos inmutables de rollo/placa (INV-01).

Módulo puro de la biblioteca estándar de Python sin acceso a reloj, IDs
implícitos ni capas de infraestructura.

See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
"""

from __future__ import annotations

import re
from collections.abc import Sequence

from camera_studio.domain.errors import ValidationError
from camera_studio.domain.types import CodeSequence

_PREFIX_PATTERN = re.compile(r"\A[A-Z0-9]+\Z")
_MIN_YEAR = 1000
_MAX_YEAR = 9999


def _validate_year(year: int) -> int:
    """Valida que el año sea un entero de 4 dígitos (1000..9999)."""
    if isinstance(year, bool) or year < _MIN_YEAR or year > _MAX_YEAR:
        raise ValidationError(
            "El año de la secuencia debe ser un entero de 4 dígitos entre 1000 y 9999.",
            {"year": year},
        )
    return year


def normalize_code_prefix(raw_prefix: str) -> str:
    """Normaliza y valida el prefijo alfanumérico de un formato de película.

    Recorta espacios en los extremos, convierte a mayúsculas y exige una cadena
    no vacía compuesta exclusivamente por caracteres alfanuméricos ASCII
    (``^[A-Z0-9]+$``).

    See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
    """
    normalized = raw_prefix.strip().upper()
    if not normalized or not _PREFIX_PATTERN.fullmatch(normalized):
        raise ValidationError(
            "El prefijo de código debe ser no vacío y contener solo letras A-Z o dígitos 0-9.",
            {"raw_prefix": raw_prefix},
        )
    return normalized


def build_sequence_key(prefix: str, year: int) -> str:
    """Construye la clave única de secuencia ``{PREFIJO}:{AÑO}``.

    See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
    """
    normalized = normalize_code_prefix(prefix)
    validated_year = _validate_year(year)
    return f"{normalized}:{validated_year}"


def format_roll_code(prefix: str, year: int, sequence_number: int) -> str:
    """Formatea un código inmutable ``{PREFIJO}-{AÑO}-{NNN}`` sin truncar dígitos.

    Rellena ``sequence_number`` con ceros a la izquierda hasta al menos 3 dígitos
    y conserva todos los dígitos al alcanzar o superar ``1000``.

    See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
    """
    normalized = normalize_code_prefix(prefix)
    validated_year = _validate_year(year)
    if isinstance(sequence_number, bool) or sequence_number <= 0:
        raise ValidationError(
            "El número secuencial del código debe ser un entero positivo mayor o igual a 1.",
            {"sequence_number": sequence_number},
        )
    return f"{normalized}-{validated_year:04d}-{sequence_number:03d}"


def allocate_next_roll_code(
    prefix: str,
    year: int,
    existing_sequences: Sequence[CodeSequence],
) -> tuple[str, CodeSequence]:
    """Calcula el siguiente código y secuencia actualizada para ``(PREFIJO, AÑO)``.

    Busca una secuencia existente por ``key`` o por ``(prefix, year)``. Si no
    existe, inicia el contador en ``1``. No muta las secuencias de entrada.

    See: REQ-002 (AC-002.2), REQ-020 (AC-019.1, AC-019.2, AC-020.1, AC-020.2), INV-01
    """
    normalized = normalize_code_prefix(prefix)
    validated_year = _validate_year(year)
    key = f"{normalized}:{validated_year}"

    existing: CodeSequence | None = None
    for sequence in existing_sequences:
        if sequence.key == key or (
            sequence.prefix == normalized and sequence.year == validated_year
        ):
            existing = sequence
            break

    if existing is not None:
        if isinstance(existing.last_number, bool) or existing.last_number < 0:
            raise ValidationError(
                "El contador de secuencia existente no puede ser negativo.",
                {"key": key, "last_number": existing.last_number},
            )
        next_number = existing.last_number + 1
    else:
        next_number = 1

    code = format_roll_code(normalized, validated_year, next_number)
    updated_sequence = CodeSequence(
        key=key,
        prefix=normalized,
        year=validated_year,
        last_number=next_number,
    )
    return code, updated_sequence
