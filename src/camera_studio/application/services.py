"""Contenedor de dependencias e inicialización de almacenamiento local-first.

Ensambla los adaptadores concretos de infraestructura (repositorio SQLite,
reloj del sistema y generador de identificadores UUID) detrás de los puertos
hexagonales y ejecuta el sembrado idempotente de los catálogos maestros.

See: REQ-001, NFR-001, NFR-006
"""

from __future__ import annotations

from dataclasses import dataclass

from camera_studio.domain.seed_data import create_seed_dataset
from camera_studio.infrastructure.db.engine import create_sqlite_engine
from camera_studio.infrastructure.db.repository import SqlAlchemyRepository
from camera_studio.infrastructure.ports import (
    ClockPort,
    IdGeneratorPort,
    StorageRepositoryPort,
)
from camera_studio.infrastructure.system_adapters import SystemClock, UuidGenerator


@dataclass(frozen=True, slots=True)
class AppDependencies:
    """Contenedor inmutable de puertos inyectados para los casos de uso.

    See: REQ-001, NFR-001, NFR-006
    """

    repository: StorageRepositoryPort
    clock: ClockPort
    id_generator: IdGeneratorPort


def create_runtime_dependencies(
    database_url: str,
    *,
    enable_cache: bool = True,
) -> AppDependencies:
    """Crea y ensambla las dependencias de ejecución para el servidor local.

    Construye el motor SQLite configurado con PRAGMAs ACID/WAL, instancia
    ``SqlAlchemyRepository`` con caché write-through opcional y conecta los
    adaptadores del sistema para reloj y generación de UUID.

    See: REQ-001, NFR-001, NFR-006
    """
    engine = create_sqlite_engine(database_url)
    repository = SqlAlchemyRepository(engine, enable_cache=enable_cache)
    return AppDependencies(
        repository=repository,
        clock=SystemClock(),
        id_generator=UuidGenerator(),
    )


def initialize_application_storage(deps: AppDependencies) -> bool:
    """Inicializa de forma idempotente el almacenamiento con los datos semilla.

    Genera el conjunto semilla de los 7 catálogos maestros usando una única
    marca temporal ``now_iso`` obtenida desde ``deps.clock`` y delega el
    sembrado atómico a ``deps.repository.ensure_seeded``.

    Returns:
        ``True`` si se aplicó la semilla en el primer arranque; ``False`` si
        el almacenamiento ya estaba inicializado.

    See: REQ-001, NFR-001, NFR-006
    """
    now_iso = deps.clock.now_iso()
    seed_dataset = create_seed_dataset(now_iso)
    return deps.repository.ensure_seeded(seed_dataset, now_iso)
