"""Modelos ORM SQLAlchemy 2.0 (24 tablas normalizadas) para SQLite.

See: REQ-001, REQ-012, REQ-020, NFR-002, NFR-005
"""

from __future__ import annotations

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Engine,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Base declarativa SQLAlchemy 2.0 del esquema SQLite de Camera Studio.

    See: REQ-001, REQ-012, REQ-020, NFR-002, NFR-005
    """


class AppMetaRow(Base):
    """Metadatos internos de inicialización del almacenamiento local.

    See: REQ-001, NFR-005
    """

    __tablename__ = "app_meta"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value_bool: Mapped[bool] = mapped_column(Boolean, nullable=False)
    initialized_at: Mapped[str] = mapped_column(String, nullable=False)


class NegativeFormatRow(Base):
    """Catálogo maestro de formatos de negativo y sensores digitales.

    See: REQ-001, REQ-002, INV-01
    """

    __tablename__ = "negative_formats"
    __table_args__ = (
        Index("ix_negative_formats_status", "status"),
        Index("ix_negative_formats_category", "category"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False)
    code_prefix: Mapped[str | None] = mapped_column(String, nullable=True)
    dimensions: Mapped[str] = mapped_column(String, nullable=False)
    standard_capacity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class LensMountRow(Base):
    """Catálogo maestro de monturas ópticas de cámara y lente.

    See: REQ-001, REQ-003
    """

    __tablename__ = "lens_mounts"
    __table_args__ = (Index("ix_lens_mounts_status", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class AccessoryTypeRow(Base):
    """Catálogo maestro de tipos de accesorios fotográficos.

    See: REQ-001, REQ-003
    """

    __tablename__ = "accessory_types"
    __table_args__ = (Index("ix_accessory_types_status", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class FilmManufacturerRow(Base):
    """Catálogo maestro de fabricantes de película analógica.

    See: REQ-001, REQ-004
    """

    __tablename__ = "film_manufacturers"
    __table_args__ = (Index("ix_film_manufacturers_status", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    country_or_notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class DevProcessRow(Base):
    """Catálogo maestro de procesos químicos de revelado.

    See: REQ-001, REQ-006
    """

    __tablename__ = "dev_processes"
    __table_args__ = (Index("ix_dev_processes_status", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class FilmStockRow(Base):
    """Catálogo maestro de tipos de película analógica.

    See: REQ-001, REQ-005
    """

    __tablename__ = "film_stocks"
    __table_args__ = (
        CheckConstraint("nominal_iso > 0", name="ck_film_stocks_nominal_iso_positive"),
        Index("ix_film_stocks_status", "status"),
        Index("ix_film_stocks_manufacturer_id", "manufacturer_id"),
        Index("ix_film_stocks_recommended_process_id", "recommended_process_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    manufacturer_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("film_manufacturers.id"),
        nullable=False,
    )
    nominal_iso: Mapped[int] = mapped_column(Integer, nullable=False)
    recommended_process_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_processes.id"),
        nullable=False,
    )
    available_categories_json: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class DevFormulaRow(Base):
    """Catálogo maestro de fórmulas de revelado asociadas a un proceso.

    See: REQ-001, REQ-007
    """

    __tablename__ = "dev_formulas"
    __table_args__ = (
        Index("ix_dev_formulas_status", "status"),
        Index("ix_dev_formulas_process_id", "process_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    process_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_processes.id"),
        nullable=False,
    )
    preparation_notes: Mapped[str] = mapped_column(Text, nullable=False)
    base_dilution: Mapped[str] = mapped_column(String, nullable=False)
    target_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class DevFormulaStepRow(Base):
    """Pasos sugeridos pertenecientes a una fórmula de revelado.

    See: REQ-007, REQ-037
    """

    __tablename__ = "dev_formula_steps"
    __table_args__ = (
        UniqueConstraint("formula_id", "step_order", name="uq_dev_formula_steps_formula_order"),
        CheckConstraint("duration_seconds > 0", name="ck_dev_formula_steps_duration_positive"),
        Index("ix_dev_formula_steps_formula_id", "formula_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    formula_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_formulas.id"),
        nullable=False,
    )
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    agitation_notes: Mapped[str] = mapped_column(Text, nullable=False)
    agitation_initial_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    agitation_interval_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    agitation_duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)


class CameraBodyRow(Base):
    """Cuerpos y cámaras propios del inventario fotográfico.

    See: REQ-009, REQ-012, REQ-013, INV-04
    """

    __tablename__ = "camera_bodies"
    __table_args__ = (
        Index("ix_camera_bodies_status", "status"),
        Index("ix_camera_bodies_technology", "technology"),
        Index("ix_camera_bodies_mount_id", "mount_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    brand: Mapped[str] = mapped_column(String, nullable=False)
    model: Mapped[str] = mapped_column(String, nullable=False)
    nickname: Mapped[str] = mapped_column(String, nullable=False)
    serial_number: Mapped[str] = mapped_column(String, nullable=False)
    camera_type: Mapped[str] = mapped_column(String, nullable=False)
    technology: Mapped[str] = mapped_column(String, nullable=False)
    interchangeable_lens: Mapped[bool] = mapped_column(Boolean, nullable=False)
    mount_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("lens_mounts.id"),
        nullable=True,
    )
    fixed_lens_focal_length_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    fixed_lens_max_aperture: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class CameraBodyFormatRow(Base):
    """Relación M:N de formatos compatibles por cuerpo de cámara.

    See: REQ-009, REQ-012
    """

    __tablename__ = "camera_body_formats"
    __table_args__ = (Index("ix_camera_body_formats_format_id", "format_id"),)

    body_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("camera_bodies.id"),
        primary_key=True,
    )
    format_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("negative_formats.id"),
        primary_key=True,
    )


class LensRow(Base):
    """Lentes intercambiables del inventario fotográfico propio.

    See: REQ-010, REQ-012, REQ-013, INV-04
    """

    __tablename__ = "lenses"
    __table_args__ = (
        CheckConstraint(
            "focal_length_min_mm <= focal_length_max_mm",
            name="ck_lenses_focal_length_range",
        ),
        Index("ix_lenses_status", "status"),
        Index("ix_lenses_mount_id", "mount_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    brand: Mapped[str] = mapped_column(String, nullable=False)
    model: Mapped[str] = mapped_column(String, nullable=False)
    focal_length_min_mm: Mapped[float] = mapped_column(Float, nullable=False)
    focal_length_max_mm: Mapped[float] = mapped_column(Float, nullable=False)
    max_aperture: Mapped[float] = mapped_column(Float, nullable=False)
    min_aperture: Mapped[float | None] = mapped_column(Float, nullable=True)
    mount_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("lens_mounts.id"),
        nullable=False,
    )
    focus_type: Mapped[str] = mapped_column(String, nullable=False)
    filter_diameter_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class AccessoryRow(Base):
    """Accesorios fotográficos del inventario propio.

    See: REQ-011, REQ-012, REQ-013, INV-04
    """

    __tablename__ = "accessories"
    __table_args__ = (
        Index("ix_accessories_status", "status"),
        Index("ix_accessories_accessory_type_id", "accessory_type_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    accessory_type_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accessory_types.id"),
        nullable=False,
    )
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class AccessoryCompatibleBodyRow(Base):
    """Relación M:N explícita de compatibilidad entre accesorios y cuerpos.

    See: REQ-011, REQ-012, INV-04
    """

    __tablename__ = "accessory_compatible_bodies"
    __table_args__ = (Index("ix_accessory_compatible_bodies_body_id", "body_id"),)

    accessory_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accessories.id"),
        primary_key=True,
    )
    body_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("camera_bodies.id"),
        primary_key=True,
    )


class KitRow(Base):
    """Combinación reutilizable y validada de cuerpo, lentes y accesorios.

    See: REQ-014, REQ-015, REQ-016, REQ-017, REQ-018, INV-04
    """

    __tablename__ = "kits"
    __table_args__ = (
        Index("ix_kits_status", "status"),
        Index("ix_kits_body_id", "body_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    body_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("camera_bodies.id"),
        nullable=False,
    )
    default_lens_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("lenses.id"),
        nullable=True,
    )
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class KitAdditionalLensRow(Base):
    """Relación M:N de lentes adicionales asignados a un kit.

    See: REQ-015, INV-04
    """

    __tablename__ = "kit_additional_lenses"
    __table_args__ = (Index("ix_kit_additional_lenses_lens_id", "lens_id"),)

    kit_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("kits.id"),
        primary_key=True,
    )
    lens_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("lenses.id"),
        primary_key=True,
    )


class KitAccessoryRow(Base):
    """Relación M:N de accesorios incluidos en un kit.

    See: REQ-016, INV-04
    """

    __tablename__ = "kit_accessories"
    __table_args__ = (Index("ix_kit_accessories_accessory_id", "accessory_id"),)

    kit_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("kits.id"),
        primary_key=True,
    )
    accessory_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("accessories.id"),
        primary_key=True,
    )


class CodeSequenceRow(Base):
    """Contador monótono por par (prefijo, año) para códigos de rollo o placa.

    See: REQ-020, INV-01
    """

    __tablename__ = "code_sequences"
    __table_args__ = (
        UniqueConstraint("prefix", "year", name="uq_code_sequences_prefix_year"),
        CheckConstraint("last_number >= 0", name="ck_code_sequences_last_number_non_negative"),
    )

    key: Mapped[str] = mapped_column(String, primary_key=True)
    prefix: Mapped[str] = mapped_column(String, nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    last_number: Mapped[int] = mapped_column(Integer, nullable=False)


class FilmRollRow(Base):
    """Unidad individual de película analógica (rollo o placa/chasis).

    See: REQ-020, REQ-021, REQ-022, REQ-023, REQ-024, INV-01, INV-02, INV-03
    """

    __tablename__ = "film_rolls"
    __table_args__ = (
        Index("ix_film_rolls_code", "code"),
        Index("ix_film_rolls_status", "status"),
        Index("ix_film_rolls_film_stock_id", "film_stock_id"),
        Index("ix_film_rolls_format_category", "format_category"),
        Index("ix_film_rolls_session_id", "session_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    code: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    film_stock_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("film_stocks.id"),
        nullable=False,
    )
    format_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("negative_formats.id"),
        nullable=False,
    )
    format_category: Mapped[str] = mapped_column(String, nullable=False)
    modality: Mapped[str] = mapped_column(String, nullable=False)
    expected_exposures: Mapped[int] = mapped_column(Integer, nullable=False)
    planned_effective_iso: Mapped[int] = mapped_column(Integer, nullable=False)
    holder_label: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    session_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("photo_sessions.id", deferrable=True, initially="DEFERRED"),
        nullable=True,
        unique=True,
    )
    dev_session_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("dev_sessions.id", deferrable=True, initially="DEFERRED"),
        nullable=True,
    )
    archive_reason: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class PhotoSessionRow(Base):
    """Sesión fotográfica analógica o digital (entidad operativa central).

    See: REQ-025, REQ-026, REQ-027, REQ-031, REQ-032, INV-02, INV-06, NFR-002
    """

    __tablename__ = "photo_sessions"
    __table_args__ = (
        Index("ix_photo_sessions_status_started_at", "status", "started_at"),
        Index("ix_photo_sessions_type", "type"),
        Index("ix_photo_sessions_kit_id", "kit_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    title: Mapped[str] = mapped_column(String, nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    kit_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("kits.id"),
        nullable=False,
    )
    body_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("camera_bodies.id"),
        nullable=False,
    )
    film_roll_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("film_rolls.id"),
        nullable=True,
        unique=True,
    )
    frame_format_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("negative_formats.id"),
        nullable=True,
    )
    location: Mapped[str] = mapped_column(String, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    started_at: Mapped[str] = mapped_column(String, nullable=False)
    finished_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class ExposureRow(Base):
    """Exposición o fotograma individual sin renumeración.

    See: REQ-028, REQ-029, REQ-030, INV-03, INV-05, INV-07, NFR-002
    """

    __tablename__ = "exposures"
    __table_args__ = (
        UniqueConstraint("session_id", "frame_number", name="uq_exposures_session_frame"),
        Index("ix_exposures_session_id", "session_id"),
        Index("ix_exposures_lens_id", "lens_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    session_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("photo_sessions.id"),
        nullable=False,
    )
    frame_number: Mapped[int] = mapped_column(Integer, nullable=False)
    taken_at: Mapped[str] = mapped_column(String, nullable=False)
    lens_id: Mapped[str | None] = mapped_column(
        String,
        ForeignKey("lenses.id"),
        nullable=True,
    )
    effective_iso: Mapped[int] = mapped_column(Integer, nullable=False)
    shutter_speed: Mapped[str] = mapped_column(String, nullable=False)
    aperture: Mapped[str] = mapped_column(String, nullable=False)
    exposure_compensation: Mapped[str] = mapped_column(String, nullable=False)
    filter: Mapped[str] = mapped_column(String, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class DevSessionRow(Base):
    """Sesión de revelado casero con estado persistido del temporizador.

    See: REQ-034, REQ-035, REQ-036, REQ-037, REQ-039, REQ-040, REQ-041, INV-08
    """

    __tablename__ = "dev_sessions"
    __table_args__ = (
        Index("ix_dev_sessions_status", "status"),
        Index("ix_dev_sessions_process_id", "process_id"),
        Index("ix_dev_sessions_started_at", "started_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    mode: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    process_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_processes.id"),
        nullable=False,
    )
    formula_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_formulas.id"),
        nullable=False,
    )
    dilution: Mapped[str] = mapped_column(String, nullable=False)
    actual_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    push_pull_stops: Mapped[float] = mapped_column(Float, nullable=False)
    chemistry_prep_notes: Mapped[str] = mapped_column(Text, nullable=False)
    cross_process_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    timer_active_step_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timer_segment_started_at_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timer_accumulated_before_segment_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timer_last_updated_at_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result_notes: Mapped[str] = mapped_column(Text, nullable=False)
    started_at: Mapped[str] = mapped_column(String, nullable=False)
    completed_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)


class DevSessionRollRow(Base):
    """Relación M:N ordenada entre sesiones de revelado y rollos/placas.

    See: REQ-034, REQ-036, INV-03
    """

    __tablename__ = "dev_session_rolls"
    __table_args__ = (Index("ix_dev_session_rolls_film_roll_id", "film_roll_id"),)

    dev_session_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_sessions.id"),
        primary_key=True,
    )
    film_roll_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("film_rolls.id"),
        primary_key=True,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class DevSessionStepRow(Base):
    """Pasos efectivos instanciados dentro de una sesión de revelado casero.

    See: REQ-036, REQ-037, REQ-040
    """

    __tablename__ = "dev_session_steps"
    __table_args__ = (
        UniqueConstraint(
            "dev_session_id",
            "step_order",
            name="uq_dev_session_steps_session_order",
        ),
        CheckConstraint(
            "actual_duration_ms >= 0",
            name="ck_dev_session_steps_actual_duration_non_negative",
        ),
        Index("ix_dev_session_steps_dev_session_id", "dev_session_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    dev_session_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("dev_sessions.id"),
        nullable=False,
    )
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    planned_duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    actual_duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    agitation_notes: Mapped[str] = mapped_column(Text, nullable=False)
    agitation_initial_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    agitation_interval_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    agitation_duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False)


def init_database(engine: Engine) -> None:
    """Crea las 24 tablas del esquema SQLite si aún no existen.

    See: REQ-001, REQ-012, REQ-020, NFR-002, NFR-005
    """
    Base.metadata.create_all(engine)
