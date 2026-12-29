"""Adaptadores concretos del sistema para reloj y generación de identificadores.

Implementa los puertos hexagonales ``ClockPort`` e ``IdGeneratorPort`` usando
exclusivamente la biblioteca estándar de Python para mantener el dominio puro y
desacoplado de las fuentes de tiempo y entropía.

See: REQ-020, NFR-003, NFR-009
"""

from __future__ import annotations

import time
import uuid
from datetime import UTC, datetime

from camera_studio.domain.types import EntityId, IsoTimestamp


class SystemClock:
    """Implementación de ``ClockPort`` respaldada por el reloj del sistema.

    Proporciona marcas temporales epoch UTC en milisegundos, cadenas ISO 8601
    UTC con sufijo ``Z`` y el año calendario local actual para la emisión de
    códigos de rollo/placa.

    See: REQ-020, NFR-003, NFR-009
    """

    def now_ms(self) -> int:
        """Devuelve la marca temporal actual en milisegundos epoch UTC.

        See: REQ-020, NFR-003, NFR-009
        """
        return int(time.time() * 1000)

    def now_iso(self) -> IsoTimestamp:
        """Devuelve la marca temporal actual en formato ISO 8601 UTC con sufijo ``Z``.

        See: REQ-020, NFR-003, NFR-009
        """
        return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def current_local_year(self) -> int:
        """Devuelve el año calendario local actual a cuatro dígitos.

        See: REQ-020, NFR-003, NFR-009
        """
        return datetime.now().year


class UuidGenerator:
    """Implementación de ``IdGeneratorPort`` basada en UUID v4.

    Genera identificadores únicos opacos en formato canónico de cadena UUID v4.

    See: REQ-020, NFR-003, NFR-009
    """

    def generate_id(self) -> EntityId:
        """Genera y devuelve un nuevo identificador único UUID v4.

        See: REQ-020, NFR-003, NFR-009
        """
        return str(uuid.uuid4())
