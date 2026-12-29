"""Repositorio SQLite atómico basado en SQLAlchemy 2.0 Core con caché write-through.

Implementa ``StorageRepositoryPort`` sin exponer operaciones de borrado físico
(``INV-07``). Utiliza transacciones explícitas ``BEGIN IMMEDIATE`` con
``PRAGMA defer_foreign_keys = ON`` y consultas SQLAlchemy Core para garantizar
consistencia ACID y alto rendimiento en las operaciones locales.

See: REQ-001 (AC-001.1, AC-001.2), REQ-007 (AC-007.1), REQ-043 (AC-043.1),
    INV-07, INV-09, NFR-002, NFR-005, NFR-007
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager, suppress
from typing import cast

from sqlalchemy import Connection, Engine, Table, delete, select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import SQLAlchemyError

from camera_studio.domain.errors import StorageTransactionError
from camera_studio.domain.types import (
    Accessory,
    AccessoryType,
    AgitationConfig,
    AnalogFormatCategory,
    BodyTechnology,
    CameraBody,
    CameraStudioDataset,
    CameraType,
    CodeSequence,
    DevFormula,
    DevProcess,
    DevRecordMode,
    DevSession,
    DevSessionStatus,
    DevSessionStep,
    DevStepStatus,
    DevTimerState,
    Exposure,
    ExposureStatus,
    FilmManufacturer,
    FilmModality,
    FilmRoll,
    FilmRollStatus,
    FilmStock,
    FixedLensSpec,
    FocusType,
    FormatCategory,
    FormulaStep,
    IsoTimestamp,
    Kit,
    Lens,
    LensMount,
    NegativeFormat,
    PhotoSession,
    RecordStatus,
    SessionStatus,
)
from camera_studio.infrastructure.db.models import (
    AccessoryCompatibleBodyRow,
    AccessoryRow,
    AccessoryTypeRow,
    AppMetaRow,
    CameraBodyFormatRow,
    CameraBodyRow,
    CodeSequenceRow,
    DevFormulaRow,
    DevFormulaStepRow,
    DevProcessRow,
    DevSessionRollRow,
    DevSessionRow,
    DevSessionStepRow,
    ExposureRow,
    FilmManufacturerRow,
    FilmRollRow,
    FilmStockRow,
    KitAccessoryRow,
    KitAdditionalLensRow,
    KitRow,
    LensMountRow,
    LensRow,
    NegativeFormatRow,
    PhotoSessionRow,
    init_database,
)
from camera_studio.infrastructure.ports import WriteBatch

_SEED_META_KEY = "seedInitialized"
_SQLITE_IN_CHUNK_SIZE = 500

# Referencias tipadas a las 24 tablas Core para consultas rápidas sin sobrecarga ORM.
_APP_META_TABLE = cast(Table, AppMetaRow.__table__)
_NEGATIVE_FORMATS_TABLE = cast(Table, NegativeFormatRow.__table__)
_LENS_MOUNTS_TABLE = cast(Table, LensMountRow.__table__)
_ACCESSORY_TYPES_TABLE = cast(Table, AccessoryTypeRow.__table__)
_FILM_MANUFACTURERS_TABLE = cast(Table, FilmManufacturerRow.__table__)
_DEV_PROCESSES_TABLE = cast(Table, DevProcessRow.__table__)
_FILM_STOCKS_TABLE = cast(Table, FilmStockRow.__table__)
_DEV_FORMULAS_TABLE = cast(Table, DevFormulaRow.__table__)
_DEV_FORMULA_STEPS_TABLE = cast(Table, DevFormulaStepRow.__table__)
_CAMERA_BODIES_TABLE = cast(Table, CameraBodyRow.__table__)
_CAMERA_BODY_FORMATS_TABLE = cast(Table, CameraBodyFormatRow.__table__)
_LENSES_TABLE = cast(Table, LensRow.__table__)
_ACCESSORIES_TABLE = cast(Table, AccessoryRow.__table__)
_ACCESSORY_COMPATIBLE_BODIES_TABLE = cast(Table, AccessoryCompatibleBodyRow.__table__)
_KITS_TABLE = cast(Table, KitRow.__table__)
_KIT_ADDITIONAL_LENSES_TABLE = cast(Table, KitAdditionalLensRow.__table__)
_KIT_ACCESSORIES_TABLE = cast(Table, KitAccessoryRow.__table__)
_CODE_SEQUENCES_TABLE = cast(Table, CodeSequenceRow.__table__)
_FILM_ROLLS_TABLE = cast(Table, FilmRollRow.__table__)
_PHOTO_SESSIONS_TABLE = cast(Table, PhotoSessionRow.__table__)
_EXPOSURES_TABLE = cast(Table, ExposureRow.__table__)
_DEV_SESSIONS_TABLE = cast(Table, DevSessionRow.__table__)
_DEV_SESSION_ROLLS_TABLE = cast(Table, DevSessionRollRow.__table__)
_DEV_SESSION_STEPS_TABLE = cast(Table, DevSessionStepRow.__table__)

# Orden inverso de FKs para vaciado atómico en replace_all_data (23 tablas de datos).
_CLEAR_TABLES_ORDER: tuple[Table, ...] = (
    _DEV_SESSION_STEPS_TABLE,
    _DEV_SESSION_ROLLS_TABLE,
    _EXPOSURES_TABLE,
    _PHOTO_SESSIONS_TABLE,
    _FILM_ROLLS_TABLE,
    _DEV_SESSIONS_TABLE,
    _CODE_SEQUENCES_TABLE,
    _KIT_ACCESSORIES_TABLE,
    _KIT_ADDITIONAL_LENSES_TABLE,
    _KITS_TABLE,
    _ACCESSORY_COMPATIBLE_BODIES_TABLE,
    _ACCESSORIES_TABLE,
    _LENSES_TABLE,
    _CAMERA_BODY_FORMATS_TABLE,
    _CAMERA_BODIES_TABLE,
    _DEV_FORMULA_STEPS_TABLE,
    _DEV_FORMULAS_TABLE,
    _FILM_STOCKS_TABLE,
    _DEV_PROCESSES_TABLE,
    _FILM_MANUFACTURERS_TABLE,
    _ACCESSORY_TYPES_TABLE,
    _LENS_MOUNTS_TABLE,
    _NEGATIVE_FORMATS_TABLE,
)


def _merge_by_key[T](
    existing: tuple[T, ...],
    updates: tuple[T, ...],
    key_fn: Callable[[T], str],
) -> tuple[T, ...]:
    """Mezcla tuplas inmutables reemplazando por clave y preservando orden."""
    if not updates:
        return existing
    merged: dict[str, T] = {key_fn(item): item for item in existing}
    for item in updates:
        merged[key_fn(item)] = item
    return tuple(merged.values())


def _is_driver_in_transaction(conn: Connection) -> bool:
    """Inspecciona si la conexión sqlite3 subyacente mantiene una transacción abierta."""
    driver_conn = conn.connection.driver_connection
    if isinstance(driver_conn, sqlite3.Connection):
        return driver_conn.in_transaction
    return False


def _upsert_rows(
    conn: Connection,
    table: Table,
    rows: list[dict[str, object]],
    pk_col: str = "id",
) -> None:
    """Ejecuta un upsert masivo SQLite (INSERT ... ON CONFLICT DO UPDATE)."""
    if not rows:
        return
    stmt = sqlite_insert(table)
    update_cols = {
        col.name: getattr(stmt.excluded, col.name)
        for col in table.columns
        if col.name != pk_col
    }
    conn.execute(
        stmt.on_conflict_do_update(
            index_elements=[pk_col],
            set_=update_cols,
        ),
        rows,
    )


def _bulk_insert_rows(
    conn: Connection,
    table: Table,
    rows: list[dict[str, object]],
) -> None:
    """Inserta masivamente filas mediante SQLAlchemy Core executemany."""
    if rows:
        conn.execute(table.insert(), rows)


def _replace_children_for_parents(
    conn: Connection,
    table: Table,
    parent_col: str,
    parent_ids: list[str],
    child_rows: list[dict[str, object]],
) -> None:
    """Reemplaza filas hijas/asociativas solo para los IDs padre presentes en el lote."""
    if not parent_ids:
        return
    column = table.c[parent_col]
    for start in range(0, len(parent_ids), _SQLITE_IN_CHUNK_SIZE):
        chunk = parent_ids[start : start + _SQLITE_IN_CHUNK_SIZE]
        conn.execute(delete(table).where(column.in_(chunk)))
    _bulk_insert_rows(conn, table, child_rows)


def _agitation_from_columns(
    initial_s: int | None,
    interval_s: int | None,
    duration_s: int | None,
) -> AgitationConfig | None:
    """Reconstruye ``AgitationConfig`` si las tres columnas estructuradas están definidas."""
    if initial_s is None or interval_s is None or duration_s is None:
        return None
    return AgitationConfig(
        initial_seconds=initial_s,
        interval_seconds=interval_s,
        duration_seconds=duration_s,
    )


def _serialize_negative_formats(
    items: tuple[NegativeFormat, ...],
) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "category": item.category.value,
            "code_prefix": item.code_prefix,
            "dimensions": item.dimensions,
            "standard_capacity": item.standard_capacity,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_lens_mounts(items: tuple[LensMount, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "notes": item.notes,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_accessory_types(
    items: tuple[AccessoryType, ...],
) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "description": item.description,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_film_manufacturers(
    items: tuple[FilmManufacturer, ...],
) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "country_or_notes": item.country_or_notes,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_dev_processes(items: tuple[DevProcess, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "description": item.description,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_film_stocks(items: tuple[FilmStock, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "name": item.name,
            "manufacturer_id": item.manufacturer_id,
            "nominal_iso": item.nominal_iso,
            "recommended_process_id": item.recommended_process_id,
            "available_categories_json": json.dumps(
                [cat.value for cat in item.available_categories],
                ensure_ascii=False,
            ),
            "notes": item.notes,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_dev_formulas(
    items: tuple[DevFormula, ...],
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    formula_rows: list[dict[str, object]] = []
    step_rows: list[dict[str, object]] = []
    for item in items:
        formula_rows.append(
            {
                "id": item.id,
                "name": item.name,
                "process_id": item.process_id,
                "preparation_notes": item.preparation_notes,
                "base_dilution": item.base_dilution,
                "target_temp_c": item.target_temp_c,
                "status": item.status.value,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
        )
        for step in item.steps:
            cfg = step.agitation_config
            step_rows.append(
                {
                    "id": step.id,
                    "formula_id": item.id,
                    "step_order": step.order,
                    "name": step.name,
                    "duration_seconds": step.duration_seconds,
                    "agitation_notes": step.agitation_notes,
                    "agitation_initial_seconds": cfg.initial_seconds if cfg is not None else None,
                    "agitation_interval_seconds": (
                        cfg.interval_seconds if cfg is not None else None
                    ),
                    "agitation_duration_seconds": (
                        cfg.duration_seconds if cfg is not None else None
                    ),
                }
            )
    return formula_rows, step_rows


def _serialize_camera_bodies(
    items: tuple[CameraBody, ...],
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    body_rows: list[dict[str, object]] = []
    format_rows: list[dict[str, object]] = []
    for item in items:
        fixed = item.fixed_lens
        body_rows.append(
            {
                "id": item.id,
                "brand": item.brand,
                "model": item.model,
                "nickname": item.nickname,
                "serial_number": item.serial_number,
                "camera_type": item.camera_type.value,
                "technology": item.technology.value,
                "interchangeable_lens": item.interchangeable_lens,
                "mount_id": item.mount_id,
                "fixed_lens_focal_length_mm": (
                    fixed.focal_length_mm if fixed is not None else None
                ),
                "fixed_lens_max_aperture": fixed.max_aperture if fixed is not None else None,
                "notes": item.notes,
                "status": item.status.value,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
        )
        for format_id in item.compatible_format_ids:
            format_rows.append({"body_id": item.id, "format_id": format_id})
    return body_rows, format_rows


def _serialize_lenses(items: tuple[Lens, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "brand": item.brand,
            "model": item.model,
            "focal_length_min_mm": item.focal_length_min_mm,
            "focal_length_max_mm": item.focal_length_max_mm,
            "max_aperture": item.max_aperture,
            "min_aperture": item.min_aperture,
            "mount_id": item.mount_id,
            "focus_type": item.focus_type.value,
            "filter_diameter_mm": item.filter_diameter_mm,
            "notes": item.notes,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_accessories(
    items: tuple[Accessory, ...],
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    accessory_rows: list[dict[str, object]] = []
    compat_rows: list[dict[str, object]] = []
    for item in items:
        accessory_rows.append(
            {
                "id": item.id,
                "name": item.name,
                "accessory_type_id": item.accessory_type_id,
                "notes": item.notes,
                "status": item.status.value,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
        )
        for body_id in item.compatible_body_ids:
            compat_rows.append({"accessory_id": item.id, "body_id": body_id})
    return accessory_rows, compat_rows


def _serialize_kits(
    items: tuple[Kit, ...],
) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]]]:
    kit_rows: list[dict[str, object]] = []
    lens_rows: list[dict[str, object]] = []
    accessory_rows: list[dict[str, object]] = []
    for item in items:
        kit_rows.append(
            {
                "id": item.id,
                "name": item.name,
                "body_id": item.body_id,
                "default_lens_id": item.default_lens_id,
                "notes": item.notes,
                "status": item.status.value,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
        )
        for lens_id in item.additional_lens_ids:
            lens_rows.append({"kit_id": item.id, "lens_id": lens_id})
        for accessory_id in item.accessory_ids:
            accessory_rows.append({"kit_id": item.id, "accessory_id": accessory_id})
    return kit_rows, lens_rows, accessory_rows


def _serialize_code_sequences(
    items: tuple[CodeSequence, ...],
) -> list[dict[str, object]]:
    return [
        {
            "key": item.key,
            "prefix": item.prefix,
            "year": item.year,
            "last_number": item.last_number,
        }
        for item in items
    ]


def _serialize_film_rolls(items: tuple[FilmRoll, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "code": item.code,
            "film_stock_id": item.film_stock_id,
            "format_id": item.format_id,
            "format_category": item.format_category.value,
            "modality": item.modality.value,
            "expected_exposures": item.expected_exposures,
            "planned_effective_iso": item.planned_effective_iso,
            "holder_label": item.holder_label,
            "status": item.status.value,
            "session_id": item.session_id,
            "dev_session_id": item.dev_session_id,
            "archive_reason": item.archive_reason,
            "notes": item.notes,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_photo_sessions(
    items: tuple[PhotoSession, ...],
) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "title": item.title,
            "type": item.type.value,
            "kit_id": item.kit_id,
            "body_id": item.body_id,
            "film_roll_id": item.film_roll_id,
            "frame_format_id": item.frame_format_id,
            "location": item.location,
            "notes": item.notes,
            "status": item.status.value,
            "started_at": item.started_at,
            "finished_at": item.finished_at,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_exposures(items: tuple[Exposure, ...]) -> list[dict[str, object]]:
    return [
        {
            "id": item.id,
            "session_id": item.session_id,
            "frame_number": item.frame_number,
            "taken_at": item.taken_at,
            "lens_id": item.lens_id,
            "effective_iso": item.effective_iso,
            "shutter_speed": item.shutter_speed,
            "aperture": item.aperture,
            "exposure_compensation": item.exposure_compensation,
            "filter": item.filter,
            "notes": item.notes,
            "status": item.status.value,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]


def _serialize_dev_sessions(
    items: tuple[DevSession, ...],
) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]]]:
    session_rows: list[dict[str, object]] = []
    roll_rows: list[dict[str, object]] = []
    step_rows: list[dict[str, object]] = []
    for item in items:
        timer = item.timer_state
        session_rows.append(
            {
                "id": item.id,
                "mode": item.mode.value,
                "status": item.status.value,
                "process_id": item.process_id,
                "formula_id": item.formula_id,
                "dilution": item.dilution,
                "actual_temp_c": item.actual_temp_c,
                "push_pull_stops": item.push_pull_stops,
                "chemistry_prep_notes": item.chemistry_prep_notes,
                "cross_process_confirmed": item.cross_process_confirmed,
                "timer_active_step_index": (
                    timer.active_step_index if timer is not None else None
                ),
                "timer_segment_started_at_ms": (
                    timer.segment_started_at_ms if timer is not None else None
                ),
                "timer_accumulated_before_segment_ms": (
                    timer.accumulated_before_segment_ms if timer is not None else None
                ),
                "timer_last_updated_at_ms": (
                    timer.last_updated_at_ms if timer is not None else None
                ),
                "result_notes": item.result_notes,
                "started_at": item.started_at,
                "completed_at": item.completed_at,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
        )
        for position, roll_id in enumerate(item.film_roll_ids):
            roll_rows.append(
                {
                    "dev_session_id": item.id,
                    "film_roll_id": roll_id,
                    "position": position,
                }
            )
        for step in item.steps:
            cfg = step.agitation_config
            step_rows.append(
                {
                    "id": step.id,
                    "dev_session_id": item.id,
                    "step_order": step.order,
                    "name": step.name,
                    "planned_duration_seconds": step.planned_duration_seconds,
                    "actual_duration_ms": step.actual_duration_ms,
                    "agitation_notes": step.agitation_notes,
                    "agitation_initial_seconds": cfg.initial_seconds if cfg is not None else None,
                    "agitation_interval_seconds": (
                        cfg.interval_seconds if cfg is not None else None
                    ),
                    "agitation_duration_seconds": (
                        cfg.duration_seconds if cfg is not None else None
                    ),
                    "status": step.status.value,
                }
            )
    return session_rows, roll_rows, step_rows


def _insert_full_dataset(conn: Connection, dataset: CameraStudioDataset) -> None:
    """Inserta en masa las 23 tablas de datos en orden topológico de claves foráneas."""
    _bulk_insert_rows(
        conn, _NEGATIVE_FORMATS_TABLE, _serialize_negative_formats(dataset.negative_formats)
    )
    _bulk_insert_rows(conn, _LENS_MOUNTS_TABLE, _serialize_lens_mounts(dataset.lens_mounts))
    _bulk_insert_rows(
        conn, _ACCESSORY_TYPES_TABLE, _serialize_accessory_types(dataset.accessory_types)
    )
    _bulk_insert_rows(
        conn,
        _FILM_MANUFACTURERS_TABLE,
        _serialize_film_manufacturers(dataset.film_manufacturers),
    )
    _bulk_insert_rows(conn, _DEV_PROCESSES_TABLE, _serialize_dev_processes(dataset.dev_processes))
    _bulk_insert_rows(conn, _FILM_STOCKS_TABLE, _serialize_film_stocks(dataset.film_stocks))

    formula_rows, formula_step_rows = _serialize_dev_formulas(dataset.dev_formulas)
    _bulk_insert_rows(conn, _DEV_FORMULAS_TABLE, formula_rows)
    _bulk_insert_rows(conn, _DEV_FORMULA_STEPS_TABLE, formula_step_rows)

    body_rows, body_format_rows = _serialize_camera_bodies(dataset.camera_bodies)
    _bulk_insert_rows(conn, _CAMERA_BODIES_TABLE, body_rows)
    _bulk_insert_rows(conn, _CAMERA_BODY_FORMATS_TABLE, body_format_rows)

    _bulk_insert_rows(conn, _LENSES_TABLE, _serialize_lenses(dataset.lenses))

    accessory_rows, accessory_compat_rows = _serialize_accessories(dataset.accessories)
    _bulk_insert_rows(conn, _ACCESSORIES_TABLE, accessory_rows)
    _bulk_insert_rows(conn, _ACCESSORY_COMPATIBLE_BODIES_TABLE, accessory_compat_rows)

    kit_rows, kit_lens_rows, kit_accessory_rows = _serialize_kits(dataset.kits)
    _bulk_insert_rows(conn, _KITS_TABLE, kit_rows)
    _bulk_insert_rows(conn, _KIT_ADDITIONAL_LENSES_TABLE, kit_lens_rows)
    _bulk_insert_rows(conn, _KIT_ACCESSORIES_TABLE, kit_accessory_rows)

    _bulk_insert_rows(
        conn, _CODE_SEQUENCES_TABLE, _serialize_code_sequences(dataset.code_sequences)
    )
    _bulk_insert_rows(conn, _FILM_ROLLS_TABLE, _serialize_film_rolls(dataset.film_rolls))
    _bulk_insert_rows(
        conn, _PHOTO_SESSIONS_TABLE, _serialize_photo_sessions(dataset.photo_sessions)
    )
    _bulk_insert_rows(conn, _EXPOSURES_TABLE, _serialize_exposures(dataset.exposures))

    dev_session_rows, dev_session_roll_rows, dev_session_step_rows = _serialize_dev_sessions(
        dataset.dev_sessions
    )
    _bulk_insert_rows(conn, _DEV_SESSIONS_TABLE, dev_session_rows)
    _bulk_insert_rows(conn, _DEV_SESSION_ROLLS_TABLE, dev_session_roll_rows)
    _bulk_insert_rows(conn, _DEV_SESSION_STEPS_TABLE, dev_session_step_rows)


class SqlAlchemyRepository:
    """Repositorio SQLite atómico que implementa ``StorageRepositoryPort``.

    Mantiene una caché de lectura *write-through* segura por hilo protegida por
    ``threading.RLock``. No expone métodos de borrado físico (``INV-07``).

    See: REQ-001 (AC-001.1, AC-001.2), REQ-007 (AC-007.1), REQ-043 (AC-043.1),
        INV-07, INV-09, NFR-002, NFR-005, NFR-007
    """

    def __init__(self, engine: Engine, *, enable_cache: bool = True) -> None:
        """Inicializa el repositorio sobre un motor SQLite SQLAlchemy existente.

        See: NFR-002, NFR-005
        """
        self._engine = engine
        self._enable_cache = enable_cache
        self._lock = threading.RLock()
        self._cached_dataset: CameraStudioDataset | None = None

    def invalidate_cache(self) -> None:
        """Limpia la caché *write-through* en memoria bajo el bloqueo del repositorio.

        See: NFR-002, NFR-005
        """
        with self._lock:
            self._cached_dataset = None

    @contextmanager
    def _immediate_transaction(self) -> Iterator[Connection]:
        """Abre una transacción SQLite explícita ``BEGIN IMMEDIATE`` con FKs diferidas."""
        with self._engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.exec_driver_sql("PRAGMA defer_foreign_keys = ON")
            conn.exec_driver_sql("BEGIN IMMEDIATE")
            try:
                yield conn
                conn.exec_driver_sql("COMMIT")
            except Exception:
                if _is_driver_in_transaction(conn):
                    with suppress(SQLAlchemyError):
                        conn.exec_driver_sql("ROLLBACK")
                raise
            finally:
                with suppress(SQLAlchemyError):
                    conn.exec_driver_sql("PRAGMA defer_foreign_keys = OFF")

    def ensure_seeded(self, seed_dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> bool:
        """Inicializa el esquema y los catálogos semilla de forma idempotente.

        Returns:
            ``True`` si la semilla se insertó por primera vez; ``False`` si la
            marca ``seedInitialized`` ya existía con valor verdadero.

        See: REQ-001 (AC-001.1, AC-001.2), NFR-005
        """
        with self._lock:
            try:
                init_database(self._engine)
                with self._immediate_transaction() as conn:
                    existing_meta = conn.execute(
                        select(_APP_META_TABLE.c.value_bool).where(
                            _APP_META_TABLE.c.key == _SEED_META_KEY
                        )
                    ).fetchone()
                    if existing_meta is not None and bool(existing_meta[0]):
                        return False

                    _insert_full_dataset(conn, seed_dataset)
                    _upsert_rows(
                        conn,
                        _APP_META_TABLE,
                        [
                            {
                                "key": _SEED_META_KEY,
                                "value_bool": True,
                                "initialized_at": now_iso,
                            }
                        ],
                        pk_col="key",
                    )
            except SQLAlchemyError as exc:
                raise StorageTransactionError(
                    "No se pudo inicializar la base de datos local con los catálogos semilla.",
                    {"error": str(exc)},
                ) from exc

            self._cached_dataset = seed_dataset if self._enable_cache else None
            return True

    def load_dataset(self) -> CameraStudioDataset:
        """Carga e hidrata las 16 colecciones mediante SQLAlchemy Core.

        Retorna la instantánea cacheada en memoria cuando está habilitada y
        disponible; de lo contrario consulta directamente SQLite.

        See: NFR-002, INV-09
        """
        with self._lock:
            if self._enable_cache and self._cached_dataset is not None:
                return self._cached_dataset

            try:
                with self._engine.connect() as conn:
                    dataset = self._load_dataset_from_connection(conn)
            except SQLAlchemyError as exc:
                raise StorageTransactionError(
                    "No se pudo leer la base de datos local de Camera Studio.",
                    {"error": str(exc)},
                ) from exc

            if self._enable_cache:
                self._cached_dataset = dataset
            return dataset

    def _load_dataset_from_connection(self, conn: Connection) -> CameraStudioDataset:
        negative_formats = tuple(
            NegativeFormat(
                id=row.id,
                name=row.name,
                category=FormatCategory(row.category),
                code_prefix=row.code_prefix,
                dimensions=row.dimensions,
                standard_capacity=row.standard_capacity,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_NEGATIVE_FORMATS_TABLE))
        )

        lens_mounts = tuple(
            LensMount(
                id=row.id,
                name=row.name,
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_LENS_MOUNTS_TABLE))
        )

        accessory_types = tuple(
            AccessoryType(
                id=row.id,
                name=row.name,
                description=row.description,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_ACCESSORY_TYPES_TABLE))
        )

        film_manufacturers = tuple(
            FilmManufacturer(
                id=row.id,
                name=row.name,
                country_or_notes=row.country_or_notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_FILM_MANUFACTURERS_TABLE))
        )

        dev_processes = tuple(
            DevProcess(
                id=row.id,
                name=row.name,
                description=row.description,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_DEV_PROCESSES_TABLE))
        )

        film_stocks = tuple(
            FilmStock(
                id=row.id,
                name=row.name,
                manufacturer_id=row.manufacturer_id,
                nominal_iso=row.nominal_iso,
                recommended_process_id=row.recommended_process_id,
                available_categories=tuple(
                    AnalogFormatCategory(cat)
                    for cat in json.loads(row.available_categories_json)
                ),
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_FILM_STOCKS_TABLE))
        )

        formula_steps_map: dict[str, list[FormulaStep]] = {}
        for step_row in conn.execute(
            select(_DEV_FORMULA_STEPS_TABLE).order_by(
                _DEV_FORMULA_STEPS_TABLE.c.formula_id,
                _DEV_FORMULA_STEPS_TABLE.c.step_order,
            )
        ):
            formula_steps_map.setdefault(step_row.formula_id, []).append(
                FormulaStep(
                    id=step_row.id,
                    order=step_row.step_order,
                    name=step_row.name,
                    duration_seconds=step_row.duration_seconds,
                    agitation_notes=step_row.agitation_notes,
                    agitation_config=_agitation_from_columns(
                        step_row.agitation_initial_seconds,
                        step_row.agitation_interval_seconds,
                        step_row.agitation_duration_seconds,
                    ),
                )
            )

        dev_formulas = tuple(
            DevFormula(
                id=row.id,
                name=row.name,
                process_id=row.process_id,
                preparation_notes=row.preparation_notes,
                base_dilution=row.base_dilution,
                target_temp_c=row.target_temp_c,
                steps=tuple(formula_steps_map.get(row.id, ())),
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_DEV_FORMULAS_TABLE))
        )

        body_formats_map: dict[str, list[str]] = {}
        for bf_row in conn.execute(select(_CAMERA_BODY_FORMATS_TABLE)):
            body_formats_map.setdefault(bf_row.body_id, []).append(bf_row.format_id)

        camera_bodies = tuple(
            CameraBody(
                id=row.id,
                brand=row.brand,
                model=row.model,
                nickname=row.nickname,
                serial_number=row.serial_number,
                camera_type=CameraType(row.camera_type),
                technology=BodyTechnology(row.technology),
                compatible_format_ids=tuple(body_formats_map.get(row.id, ())),
                interchangeable_lens=bool(row.interchangeable_lens),
                mount_id=row.mount_id,
                fixed_lens=(
                    FixedLensSpec(
                        focal_length_mm=row.fixed_lens_focal_length_mm,
                        max_aperture=row.fixed_lens_max_aperture,
                    )
                    if row.fixed_lens_focal_length_mm is not None
                    and row.fixed_lens_max_aperture is not None
                    else None
                ),
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_CAMERA_BODIES_TABLE))
        )

        lenses = tuple(
            Lens(
                id=row.id,
                brand=row.brand,
                model=row.model,
                focal_length_min_mm=row.focal_length_min_mm,
                focal_length_max_mm=row.focal_length_max_mm,
                max_aperture=row.max_aperture,
                min_aperture=row.min_aperture,
                mount_id=row.mount_id,
                focus_type=FocusType(row.focus_type),
                filter_diameter_mm=row.filter_diameter_mm,
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_LENSES_TABLE))
        )

        accessory_bodies_map: dict[str, list[str]] = {}
        for ab_row in conn.execute(select(_ACCESSORY_COMPATIBLE_BODIES_TABLE)):
            accessory_bodies_map.setdefault(ab_row.accessory_id, []).append(ab_row.body_id)

        accessories = tuple(
            Accessory(
                id=row.id,
                name=row.name,
                accessory_type_id=row.accessory_type_id,
                compatible_body_ids=tuple(accessory_bodies_map.get(row.id, ())),
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_ACCESSORIES_TABLE))
        )

        kit_lenses_map: dict[str, list[str]] = {}
        for kl_row in conn.execute(select(_KIT_ADDITIONAL_LENSES_TABLE)):
            kit_lenses_map.setdefault(kl_row.kit_id, []).append(kl_row.lens_id)

        kit_accessories_map: dict[str, list[str]] = {}
        for ka_row in conn.execute(select(_KIT_ACCESSORIES_TABLE)):
            kit_accessories_map.setdefault(ka_row.kit_id, []).append(ka_row.accessory_id)

        kits = tuple(
            Kit(
                id=row.id,
                name=row.name,
                body_id=row.body_id,
                default_lens_id=row.default_lens_id,
                additional_lens_ids=tuple(kit_lenses_map.get(row.id, ())),
                accessory_ids=tuple(kit_accessories_map.get(row.id, ())),
                notes=row.notes,
                status=RecordStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_KITS_TABLE))
        )

        code_sequences = tuple(
            CodeSequence(
                key=row.key,
                prefix=row.prefix,
                year=row.year,
                last_number=row.last_number,
            )
            for row in conn.execute(select(_CODE_SEQUENCES_TABLE))
        )

        film_rolls = tuple(
            FilmRoll(
                id=row.id,
                code=row.code,
                film_stock_id=row.film_stock_id,
                format_id=row.format_id,
                format_category=AnalogFormatCategory(row.format_category),
                modality=FilmModality(row.modality),
                expected_exposures=row.expected_exposures,
                planned_effective_iso=row.planned_effective_iso,
                holder_label=row.holder_label,
                status=FilmRollStatus(row.status),
                session_id=row.session_id,
                dev_session_id=row.dev_session_id,
                archive_reason=row.archive_reason,
                notes=row.notes,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_FILM_ROLLS_TABLE))
        )

        photo_sessions = tuple(
            PhotoSession(
                id=row.id,
                title=row.title,
                type=BodyTechnology(row.type),
                kit_id=row.kit_id,
                body_id=row.body_id,
                film_roll_id=row.film_roll_id,
                frame_format_id=row.frame_format_id,
                location=row.location,
                notes=row.notes,
                status=SessionStatus(row.status),
                started_at=row.started_at,
                finished_at=row.finished_at,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_PHOTO_SESSIONS_TABLE))
        )

        exposures = tuple(
            Exposure(
                id=row.id,
                session_id=row.session_id,
                frame_number=row.frame_number,
                taken_at=row.taken_at,
                lens_id=row.lens_id,
                effective_iso=row.effective_iso,
                shutter_speed=row.shutter_speed,
                aperture=row.aperture,
                exposure_compensation=row.exposure_compensation,
                filter=row.filter,
                notes=row.notes,
                status=ExposureStatus(row.status),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_EXPOSURES_TABLE))
        )

        dev_rolls_map: dict[str, list[str]] = {}
        for dr_row in conn.execute(
            select(_DEV_SESSION_ROLLS_TABLE).order_by(
                _DEV_SESSION_ROLLS_TABLE.c.dev_session_id,
                _DEV_SESSION_ROLLS_TABLE.c.position,
            )
        ):
            dev_rolls_map.setdefault(dr_row.dev_session_id, []).append(dr_row.film_roll_id)

        dev_steps_map: dict[str, list[DevSessionStep]] = {}
        for ds_row in conn.execute(
            select(_DEV_SESSION_STEPS_TABLE).order_by(
                _DEV_SESSION_STEPS_TABLE.c.dev_session_id,
                _DEV_SESSION_STEPS_TABLE.c.step_order,
            )
        ):
            dev_steps_map.setdefault(ds_row.dev_session_id, []).append(
                DevSessionStep(
                    id=ds_row.id,
                    order=ds_row.step_order,
                    name=ds_row.name,
                    planned_duration_seconds=ds_row.planned_duration_seconds,
                    actual_duration_ms=ds_row.actual_duration_ms,
                    agitation_notes=ds_row.agitation_notes,
                    agitation_config=_agitation_from_columns(
                        ds_row.agitation_initial_seconds,
                        ds_row.agitation_interval_seconds,
                        ds_row.agitation_duration_seconds,
                    ),
                    status=DevStepStatus(ds_row.status),
                )
            )

        dev_sessions = tuple(
            DevSession(
                id=row.id,
                mode=DevRecordMode(row.mode),
                status=DevSessionStatus(row.status),
                film_roll_ids=tuple(dev_rolls_map.get(row.id, ())),
                process_id=row.process_id,
                formula_id=row.formula_id,
                dilution=row.dilution,
                actual_temp_c=row.actual_temp_c,
                push_pull_stops=row.push_pull_stops,
                chemistry_prep_notes=row.chemistry_prep_notes,
                cross_process_confirmed=bool(row.cross_process_confirmed),
                steps=tuple(dev_steps_map.get(row.id, ())),
                timer_state=(
                    DevTimerState(
                        active_step_index=row.timer_active_step_index,
                        segment_started_at_ms=row.timer_segment_started_at_ms,
                        accumulated_before_segment_ms=row.timer_accumulated_before_segment_ms,
                        last_updated_at_ms=row.timer_last_updated_at_ms,
                    )
                    if row.timer_active_step_index is not None
                    and row.timer_accumulated_before_segment_ms is not None
                    and row.timer_last_updated_at_ms is not None
                    else None
                ),
                result_notes=row.result_notes,
                started_at=row.started_at,
                completed_at=row.completed_at,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in conn.execute(select(_DEV_SESSIONS_TABLE))
        )

        return CameraStudioDataset(
            negative_formats=negative_formats,
            lens_mounts=lens_mounts,
            accessory_types=accessory_types,
            film_manufacturers=film_manufacturers,
            film_stocks=film_stocks,
            dev_processes=dev_processes,
            dev_formulas=dev_formulas,
            camera_bodies=camera_bodies,
            lenses=lenses,
            accessories=accessories,
            kits=kits,
            code_sequences=code_sequences,
            film_rolls=film_rolls,
            photo_sessions=photo_sessions,
            exposures=exposures,
            dev_sessions=dev_sessions,
        )

    def commit_batch(self, batch: WriteBatch) -> None:
        """Persiste todos los registros del lote en una única transacción atómica.

        Ante cualquier error SQLAlchemy ejecuta ``ROLLBACK``, conserva intactos
        tanto SQLite como la caché en memoria y lanza ``StorageTransactionError``.

        See: REQ-007 (AC-007.1), INV-07, NFR-005
        """
        with self._lock:
            try:
                with self._immediate_transaction() as conn:
                    if batch.negative_formats:
                        _upsert_rows(
                            conn,
                            _NEGATIVE_FORMATS_TABLE,
                            _serialize_negative_formats(batch.negative_formats),
                        )
                    if batch.lens_mounts:
                        _upsert_rows(
                            conn,
                            _LENS_MOUNTS_TABLE,
                            _serialize_lens_mounts(batch.lens_mounts),
                        )
                    if batch.accessory_types:
                        _upsert_rows(
                            conn,
                            _ACCESSORY_TYPES_TABLE,
                            _serialize_accessory_types(batch.accessory_types),
                        )
                    if batch.film_manufacturers:
                        _upsert_rows(
                            conn,
                            _FILM_MANUFACTURERS_TABLE,
                            _serialize_film_manufacturers(batch.film_manufacturers),
                        )
                    if batch.dev_processes:
                        _upsert_rows(
                            conn,
                            _DEV_PROCESSES_TABLE,
                            _serialize_dev_processes(batch.dev_processes),
                        )
                    if batch.film_stocks:
                        _upsert_rows(
                            conn,
                            _FILM_STOCKS_TABLE,
                            _serialize_film_stocks(batch.film_stocks),
                        )
                    if batch.dev_formulas:
                        formula_rows, formula_step_rows = _serialize_dev_formulas(
                            batch.dev_formulas
                        )
                        _upsert_rows(conn, _DEV_FORMULAS_TABLE, formula_rows)
                        _replace_children_for_parents(
                            conn,
                            _DEV_FORMULA_STEPS_TABLE,
                            "formula_id",
                            [item.id for item in batch.dev_formulas],
                            formula_step_rows,
                        )
                    if batch.camera_bodies:
                        body_rows, body_format_rows = _serialize_camera_bodies(
                            batch.camera_bodies
                        )
                        _upsert_rows(conn, _CAMERA_BODIES_TABLE, body_rows)
                        _replace_children_for_parents(
                            conn,
                            _CAMERA_BODY_FORMATS_TABLE,
                            "body_id",
                            [item.id for item in batch.camera_bodies],
                            body_format_rows,
                        )
                    if batch.lenses:
                        _upsert_rows(conn, _LENSES_TABLE, _serialize_lenses(batch.lenses))
                    if batch.accessories:
                        accessory_rows, compat_rows = _serialize_accessories(batch.accessories)
                        _upsert_rows(conn, _ACCESSORIES_TABLE, accessory_rows)
                        _replace_children_for_parents(
                            conn,
                            _ACCESSORY_COMPATIBLE_BODIES_TABLE,
                            "accessory_id",
                            [item.id for item in batch.accessories],
                            compat_rows,
                        )
                    if batch.kits:
                        kit_rows, kit_lens_rows, kit_acc_rows = _serialize_kits(batch.kits)
                        _upsert_rows(conn, _KITS_TABLE, kit_rows)
                        kit_ids = [item.id for item in batch.kits]
                        _replace_children_for_parents(
                            conn,
                            _KIT_ADDITIONAL_LENSES_TABLE,
                            "kit_id",
                            kit_ids,
                            kit_lens_rows,
                        )
                        _replace_children_for_parents(
                            conn,
                            _KIT_ACCESSORIES_TABLE,
                            "kit_id",
                            kit_ids,
                            kit_acc_rows,
                        )
                    if batch.code_sequences:
                        _upsert_rows(
                            conn,
                            _CODE_SEQUENCES_TABLE,
                            _serialize_code_sequences(batch.code_sequences),
                            pk_col="key",
                        )
                    if batch.film_rolls:
                        _upsert_rows(
                            conn,
                            _FILM_ROLLS_TABLE,
                            _serialize_film_rolls(batch.film_rolls),
                        )
                    if batch.photo_sessions:
                        _upsert_rows(
                            conn,
                            _PHOTO_SESSIONS_TABLE,
                            _serialize_photo_sessions(batch.photo_sessions),
                        )
                    if batch.exposures:
                        _upsert_rows(
                            conn,
                            _EXPOSURES_TABLE,
                            _serialize_exposures(batch.exposures),
                        )
                    if batch.dev_sessions:
                        dev_rows, dev_roll_rows, dev_step_rows = _serialize_dev_sessions(
                            batch.dev_sessions
                        )
                        _upsert_rows(conn, _DEV_SESSIONS_TABLE, dev_rows)
                        dev_ids = [item.id for item in batch.dev_sessions]
                        _replace_children_for_parents(
                            conn,
                            _DEV_SESSION_ROLLS_TABLE,
                            "dev_session_id",
                            dev_ids,
                            dev_roll_rows,
                        )
                        _replace_children_for_parents(
                            conn,
                            _DEV_SESSION_STEPS_TABLE,
                            "dev_session_id",
                            dev_ids,
                            dev_step_rows,
                        )
            except SQLAlchemyError as exc:
                raise StorageTransactionError(
                    "Error al confirmar la transacción en la base de datos local. "
                    "Se revirtieron todos los cambios.",
                    {"error": str(exc)},
                ) from exc

            if self._enable_cache and self._cached_dataset is not None:
                cached = self._cached_dataset
                self._cached_dataset = CameraStudioDataset(
                    negative_formats=_merge_by_key(
                        cached.negative_formats, batch.negative_formats, lambda r: r.id
                    ),
                    lens_mounts=_merge_by_key(
                        cached.lens_mounts, batch.lens_mounts, lambda r: r.id
                    ),
                    accessory_types=_merge_by_key(
                        cached.accessory_types, batch.accessory_types, lambda r: r.id
                    ),
                    film_manufacturers=_merge_by_key(
                        cached.film_manufacturers, batch.film_manufacturers, lambda r: r.id
                    ),
                    film_stocks=_merge_by_key(
                        cached.film_stocks, batch.film_stocks, lambda r: r.id
                    ),
                    dev_processes=_merge_by_key(
                        cached.dev_processes, batch.dev_processes, lambda r: r.id
                    ),
                    dev_formulas=_merge_by_key(
                        cached.dev_formulas, batch.dev_formulas, lambda r: r.id
                    ),
                    camera_bodies=_merge_by_key(
                        cached.camera_bodies, batch.camera_bodies, lambda r: r.id
                    ),
                    lenses=_merge_by_key(cached.lenses, batch.lenses, lambda r: r.id),
                    accessories=_merge_by_key(
                        cached.accessories, batch.accessories, lambda r: r.id
                    ),
                    kits=_merge_by_key(cached.kits, batch.kits, lambda r: r.id),
                    code_sequences=_merge_by_key(
                        cached.code_sequences, batch.code_sequences, lambda r: r.key
                    ),
                    film_rolls=_merge_by_key(
                        cached.film_rolls, batch.film_rolls, lambda r: r.id
                    ),
                    photo_sessions=_merge_by_key(
                        cached.photo_sessions, batch.photo_sessions, lambda r: r.id
                    ),
                    exposures=_merge_by_key(
                        cached.exposures, batch.exposures, lambda r: r.id
                    ),
                    dev_sessions=_merge_by_key(
                        cached.dev_sessions, batch.dev_sessions, lambda r: r.id
                    ),
                )

    def replace_all_data(self, dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> None:
        """Reemplaza atómicamente todas las tablas con un respaldo JSON validado.

        Ante cualquier error ejecuta ``ROLLBACK``, conserva los datos previos y
        la caché intactos y lanza ``StorageTransactionError``.

        See: REQ-043 (AC-043.1), INV-09, NFR-005, NFR-007
        """
        with self._lock:
            try:
                init_database(self._engine)
                with self._immediate_transaction() as conn:
                    for table in _CLEAR_TABLES_ORDER:
                        conn.execute(delete(table))
                    _insert_full_dataset(conn, dataset)
                    _upsert_rows(
                        conn,
                        _APP_META_TABLE,
                        [
                            {
                                "key": _SEED_META_KEY,
                                "value_bool": True,
                                "initialized_at": now_iso,
                            }
                        ],
                        pk_col="key",
                    )
            except SQLAlchemyError as exc:
                raise StorageTransactionError(
                    "No se pudo restaurar el respaldo JSON de forma atómica. "
                    "Los datos locales anteriores permanecen intactos.",
                    {"error": str(exc)},
                ) from exc

            self._cached_dataset = dataset if self._enable_cache else None

    def close(self) -> None:
        """Limpia la caché y libera el pool de conexiones del motor SQLite.

        See: NFR-005
        """
        with self._lock:
            self._cached_dataset = None
            self._engine.dispose()
