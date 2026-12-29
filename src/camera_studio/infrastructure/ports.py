"""Puertos hexagonales de infraestructura y lote transaccional de escritura.

Define los contratos ``Protocol`` que desacoplan la capa de aplicación de los
adaptadores concretos de persistencia SQLite, reloj del sistema y generación
de identificadores. Por invariante ``INV-07``, ``StorageRepositoryPort`` no
expone operaciones de borrado físico.

See: REQ-007, REQ-042, REQ-043, INV-07, NFR-005
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from camera_studio.domain.types import (
    Accessory,
    AccessoryType,
    CameraBody,
    CameraStudioDataset,
    CodeSequence,
    DevFormula,
    DevProcess,
    DevSession,
    EntityId,
    Exposure,
    FilmManufacturer,
    FilmRoll,
    FilmStock,
    IsoTimestamp,
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
)


@dataclass(frozen=True, slots=True)
class WriteBatch:
    """Lote inmutable de registros para persistir en una única transacción atómica.

    Cada colección admite una tupla de agregados a insertar o actualizar
    mediante *upsert* dentro de ``StorageRepositoryPort.commit_batch``.

    See: REQ-007, REQ-042, REQ-043, INV-07, NFR-005
    """

    negative_formats: tuple[NegativeFormat, ...] = ()
    lens_mounts: tuple[LensMount, ...] = ()
    accessory_types: tuple[AccessoryType, ...] = ()
    film_manufacturers: tuple[FilmManufacturer, ...] = ()
    film_stocks: tuple[FilmStock, ...] = ()
    dev_processes: tuple[DevProcess, ...] = ()
    dev_formulas: tuple[DevFormula, ...] = ()
    camera_bodies: tuple[CameraBody, ...] = ()
    lenses: tuple[Lens, ...] = ()
    accessories: tuple[Accessory, ...] = ()
    kits: tuple[Kit, ...] = ()
    code_sequences: tuple[CodeSequence, ...] = ()
    film_rolls: tuple[FilmRoll, ...] = ()
    photo_sessions: tuple[PhotoSession, ...] = ()
    exposures: tuple[Exposure, ...] = ()
    dev_sessions: tuple[DevSession, ...] = ()


class StorageRepositoryPort(Protocol):
    """Puerto de persistencia local atómica sin operaciones de borrado físico.

    El único reemplazo destructivo permitido ocurre en ``replace_all_data``
    para restaurar un respaldo JSON validado previamente.

    See: REQ-007, REQ-042, REQ-043, INV-07, NFR-005
    """

    def ensure_seeded(self, seed_dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> bool:
        """Inicializa catálogos semilla de forma idempotente en el primer arranque.

        Returns:
            ``True`` si se aplicó la semilla por primera vez; ``False`` si la
            base ya había sido inicializada.
        """
        ...

    def load_dataset(self) -> CameraStudioDataset:
        """Carga la instantánea completa e inmutable de las 16 colecciones."""
        ...

    def commit_batch(self, batch: WriteBatch) -> None:
        """Persiste todos los registros del lote en una única transacción atómica."""
        ...

    def replace_all_data(self, dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> None:
        """Reemplaza atómicamente todo el almacén con un respaldo JSON validado."""
        ...

    def close(self) -> None:
        """Libera conexiones y recursos subyacentes del repositorio."""
        ...


class ClockPort(Protocol):
    """Puerto de reloj inyectable para garantizar determinismo temporal.

    See: REQ-007, REQ-042, REQ-043, INV-07, NFR-005
    """

    def now_ms(self) -> int:
        """Devuelve la marca temporal actual en milisegundos epoch UTC."""
        ...

    def now_iso(self) -> IsoTimestamp:
        """Devuelve la marca temporal actual en formato ISO 8601 UTC."""
        ...

    def current_local_year(self) -> int:
        """Devuelve el año calendario local actual a cuatro dígitos."""
        ...


class IdGeneratorPort(Protocol):
    """Puerto para la generación de identificadores únicos de entidades.

    See: REQ-007, REQ-042, REQ-043, INV-07, NFR-005
    """

    def generate_id(self) -> EntityId:
        """Genera un nuevo identificador único opaco para una entidad."""
        ...
