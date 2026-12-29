# Camera Studio — Diseño Arquitectónico Congelado e Infraestructura (Fase 3 SDD — Full-Stack Python)

- **Proyecto:** Camera Studio
- **Versión objetivo:** v1.0 (MVP)
- **Fuentes de verdad:** `GEMINI.md`, `specs/01-discovery.md`, `specs/02-requirements.md` *(respaldo de la variante TypeScript/PWA archivado en `specs/* ts.md`)*
- **Stack objetivo:** Full-Stack Python (`FastAPI` + `SQLite` / `SQLAlchemy 2.0` + `Pydantic v2` + `Jinja2` + `HTMX` + `Tailwind CSS` local + JS mínimo para temporizador/Web Audio/Wake Lock)
- **Estado:** Aprobado (Compuerta Humana Fase 3 superada)

---

## 0. ADR-001 — Migración Arquitectónica a Servidor Local-First en Python

- **Decisión:** Reemplazar la arquitectura cliente-only (`React + IndexedDB`) por un **servidor Full-Stack Python local-first** basado en **FastAPI + SQLite/SQLAlchemy 2.0** con interfaz web **SSR (Jinja2 + HTMX + Tailwind CSS compilado localmente)** y una API REST completa bajo `/api/v1/*`.
- **Alineación con requisitos y exclusiones vigentes (`specs/02-requirements.md`):**
  - **`NFR-001` (Operación Offline):** El servidor se ejecuta en `localhost` o en la red doméstica LAN del usuario (`uvicorn`) sirviendo el `100 %` de los activos estáticos localmente (`/static/css/app.css`, `/static/js/htmx.min.js`, `/static/js/timer.js`, `/static/icon.svg`). Queda **estrictamente prohibida** cualquier carga desde CDN externa o llamada de red hacia internet (`0` llamadas externas tras la instalación del entorno Python).
  - **`NFR-006` y `EXC-001` (Privacidad, Sin Nube y Actor Único):** Todos los datos residen exclusivamente en un único archivo local SQLite (`data/camera_studio.db`) controlado por el usuario. Sin nube, sin sincronización remota, sin telemetría y sin cuentas ni autenticación en v1.0.
  - **`INV-01`..`INV-09`, `REQ-001`..`REQ-044`, `EXC-002`..`EXC-007`:** Permanecen **100 % intactos** y exigibles con idéntica semántica funcional.
  - **Nota de Gobernanza:** `GEMINI.md` y `specs/02-requirements.md` han sido alineados al stack Full-Stack Python local-first sobre la rama `feat/python-fastapi`.

---

## 1. Propuesta de Infraestructura y Stack Tecnológico

### 1.1 Stack de Aplicación y Herramientas de Desarrollo

| Capa / Rol | Tecnología Congelada | Justificación Técnica y Trazabilidad | Alternativa Descartada |
| :--- | :--- | :--- | :--- |
| **Lenguaje y Tipado** | Python `>= 3.12` (probado en `3.14`) + `mypy --strict` + `ruff` | Tipado estricto total (`StrEnum`, `dataclass(frozen=True, slots=True)`, `Protocol`, prohibido `Any` implícito) y linting unificado. | Python sin verificación de tipos |
| **Gestor de Entorno** | `uv` + `pyproject.toml` (`hatchling`) | Resolución determinista, creación rápida de `.venv` y ejecución reproducible (`uv run ...`). | `pip` sin lockfile / Poetry pesado |
| **Servidor y API REST** | `FastAPI >= 0.115` + `Uvicorn[standard] >= 0.32` + `Pydantic v2 >= 2.10` | Rutas REST tipadas `/api/v1/*`, OpenAPI 3.1 automático (`/docs`), inyección de dependencias (`Depends`) y endpoints SSR Jinja2 en el mismo servidor. | Flask (sin validación/OpenAPI nativo), Django (ORM acoplado, boilerplate excesivo) |
| **Persistencia Local** | **SQLite 3** (`sqlite3` stdlib) + **SQLAlchemy 2.0** (`DeclarativeBase`, `Mapped`, `mapped_column`, Core bulk ops) | Transacciones ACID reales con `BEGIN IMMEDIATE`, integridad referencial SQL (`PRAGMA foreign_keys = ON`), modo `WAL` y cero dependencias de drivers nativos externos en Python 3.14 (`NFR-005`). | `aiosqlite` (fricción innecesaria con event-loop/Python 3.14 sobre archivo local); PostgreSQL (infraestructura pesada) |
| **Interfaz Web (SSR)** | `Jinja2 >= 3.1` + **HTMX 2.x** (vendored local) + **Tailwind CSS** (compilado local en `app.css`) | Stack `100 %` Python sin runtime Node.js, navegación fluida sin recargas completas, responsive `360px–1920px+`, targets táctiles `>= 44×44 px` (`NFR-004`) y contraste WCAG 2.1 AA (`NFR-008`). | SPA React separada; CDNs externos (violan `NFR-001`) |
| **Temporizador Cuarto Oscuro** | JS mínimo vanilla (`static/js/timer.js`): reloj por *timestamps* (`INV-08`) + **Web Audio API** (`OscillatorNode`) + `navigator.vibrate` + **Screen Wake Lock API** | Refresco visual cada `200 ms` sin tráfico HTTP innecesario, resincronización instantánea en `visibilitychange`, tonos sintetizados offline sin archivos MP3 (`REQ-038`) y estado persistido en SQLite en cada cambio (`REQ-039`, `NFR-003`). | Polling continuo al servidor cada segundo; archivos MP3 externos |
| **Pruebas y Calidad** | `pytest >= 8.3` + `httpx >= 0.28` (`TestClient`) + `mypy --strict` + `ruff` | Cobertura completa de dominio puro, transacciones SQLite reales en disco/memoria, contratos REST `/api/v1/*`, vistas HTML/HTMX y flujo E2E. | `unittest` verboso |

### 1.2 Infraestructura de Ejecución y Despliegue (Local-First / Self-Hosted LAN)

1. **Ejecución Local (Escritorio / Laptop):**
   - Comando estándar: `uv run uvicorn camera_studio.main:create_app --factory --host 127.0.0.1 --port 8000 --workers 1`.
   - Base de datos local única en `data/camera_studio.db` (configurable mediante variable de entorno `CAMERA_STUDIO_DB_PATH`).
2. **Acceso desde Móvil en Red Doméstica (LAN Offline):**
   - Enlazando `--host 0.0.0.0 --port 8000` (o detrás de un proxy inverso LAN con HTTPS local como Caddy/Nginx si se desea Screen Wake Lock en navegadores móviles que exigen contexto seguro), el teléfono accede directamente a `http(s)://<ip-local>:8000` sin conexión a internet (`NFR-001`).
   - **Nota operativa de SQLite:** Se opera con `--workers 1` para aprovechar la caché *write-through* segura por hilo y evitar contención entre procesos sobre el archivo SQLite local.
3. **Cabeceras HTTP de Seguridad (Middleware en `main.py`, `NFR-006`, `EXC-004`, `EXC-006`):**
   - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none';`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy: geolocation=(), camera=(), microphone=()`

### 1.3 Estrategia de Rendimiento, Concurrencia y Atomicidad (`NFR-002`, `NFR-005`, `NFR-007`)

- **Escala objetivo:** `1,000` sesiones, `20,000` exposiciones, `500` rollos/placas y `200` artículos de equipo (~8–12 MB en RAM).
- **Configuración SQLite obligatoria en cada conexión (`engine.py`):**
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;` *(en bases de datos en archivo)*
  - `PRAGMA synchronous = NORMAL;`
  - `PRAGMA busy_timeout = 5000;`
- **Patrón Write-Through Inmutable + SQLAlchemy Core Fast-Path:**
  - `SqlAlchemyRepository` protege su operación con `threading.RLock`.
  - **Lecturas (`load_dataset()`):** Hidrata el `CameraStudioDataset` inmutable (dataclasses `frozen=True` + `tuple`) mediante consultas SQLAlchemy Core `select(table)` (sin sobrecarga de identidad ORM: ~30–50 ms para `20,000` filas en frío) y lo mantiene en caché de lectura *write-through* (`< 1 ms` en caliente), cumpliendo holgadamente `p95 <= 150 ms` (`NFR-002`).
  - **Escrituras (`commit_batch()`):** Valida primero en `domain/`, inicia una transacción explícita `BEGIN IMMEDIATE` con `PRAGMA defer_foreign_keys = ON` (verificación diferida atómica al `COMMIT`), aplica los *upserts* y sincronización de tablas hijas/M:N en orden topológico y **solo tras `COMMIT` exitoso** actualiza la caché en memoria. Ante cualquier error se ejecuta `ROLLBACK` y el estado previo permanece `100 %` intacto (`NFR-005`).
  - **Restauración JSON (`replace_all_data()`):** Ejecuta `DELETE` de tablas en orden inverso e inserción masiva con SQLAlchemy Core `conn.execute(table.insert(), dicts)` dentro de una única transacción `BEGIN IMMEDIATE`, procesando `20,000` exposiciones en `< 300 ms` (`<< 3,000 ms` de `NFR-007`).
  - **Concurrencia en FastAPI:** Todos los endpoints FastAPI se declaran como funciones síncronas `def` para ejecutarse en el *threadpool* de AnyIO sin bloquear el *event loop*.

---

## 2. Arquitectura Hexagonal y Mapa de Dependencias

```mermaid
flowchart TB
  subgraph UI["src/camera_studio/ui/ (SSR Jinja2 + HTMX + Static)"]
    Templates["templates/ (base.html, macros.html, 9 vistas)"]
    Static["static/ (app.css, htmx.min.js, timer.js, icon.svg)"]
    UiRouters["ui/routers/*_pages.py"]
  end

  subgraph API["src/camera_studio/api/ (REST API FastAPI + Pydantic v2)"]
    Schemas["schemas.py + dependencies.py"]
    ApiRouters["api/routers/* (/api/v1/*)"]
  end

  subgraph APP["src/camera_studio/application/ (Casos de Uso, Selectores y DI)"]
    Services["services.py (AppDependencies)"]
    Selectors["selectors.py"]
    UseCases["catalog / gear / session / dev_session / backup _use_cases.py"]
  end

  subgraph DOMAIN["src/camera_studio/domain/ (100% Python Puro Stdlib)"]
    TypesErrors["types.py / errors.py / seed_data.py"]
    Rules["roll_code / timer_engine / catalog_rules / gear_rules / kit_rules / film_roll_rules / session_rules / dev_session_rules / backup_validator"]
  end

  subgraph INFRA["src/camera_studio/infrastructure/ (Puertos y Adaptadores)"]
    Ports["ports.py (Protocol + WriteBatch)"]
    SysAdapters["system_adapters.py (SystemClock, UuidGenerator)"]
    DB["db/engine.py + db/models.py (24 tablas SQLAlchemy 2.0) + db/repository.py"]
  end

  UI --> APP
  UI --> Schemas
  API --> APP
  API --> Schemas
  APP --> DOMAIN
  APP --> Ports
  Services --> DB
  Services --> SysAdapters
  DB --> Ports
  DB --> TypesErrors
  SysAdapters --> Ports
```

### Reglas Estrictas de Aislamiento y Estructura de Paquetes
1. **`src/camera_studio/domain/`:** **100 % Python estándar puro** (`dataclasses`, `enum`, `typing`, `datetime`, `json`, `re`, `math`). Prohibido importar `fastapi`, `sqlalchemy`, `pydantic`, `jinja2`, `starlette`, `sqlite3`, capas superiores o invocar `datetime.now()`, `time.time()` o `uuid.uuid4()` directamente (reloj e IDs siempre inyectados como parámetros puros).
2. **`src/camera_studio/infrastructure/`:** Solo importa desde `camera_studio.domain.*` y `camera_studio.config`. Encapsula `SQLAlchemy`, `sqlite3`, reloj del sistema y generador UUID.
3. **`src/camera_studio/application/`:** Importa `camera_studio.domain.*` y puertos de `camera_studio.infrastructure.ports` (solo `services.py` ensambla los adaptadores concretos). Prohibido importar `fastapi`, `pydantic`, `jinja2` o `sqlalchemy`.
4. **`src/camera_studio/api/` y `src/camera_studio/ui/`:** Adaptadores primarios (entrada HTTP/HTML). Solo invocan casos de uso y selectores de `application/` y leen tipos/errores de `domain/`. Prohibido ejecutar SQL o duplicar reglas de negocio.
5. **Convención PEP 420 para `/swarm`:** Únicamente existe `src/camera_studio/__init__.py` (creado en `TASK-02`). Los subpaquetes (`domain/`, `infrastructure/`, `infrastructure/db/`, `application/`, `api/`, `api/routers/`, `ui/`, `ui/routers/`) operan como subpaquetes implícitos PEP 420 (`mypy` con `namespace_packages = true`, `explicit_package_bases = true`; `hatchling` con `packages = ["src/camera_studio"]`), eliminando colisiones de edición en `__init__.py` durante oleadas paralelas.

---

## 3. Contratos Python Congelados del Dominio (`src/camera_studio/domain/types.py`)

> **Contrato Congelado:** Todo agente en Fase 4 DEBE respetar exactamente estos nombres de tipos, enumeraciones (`StrEnum`), clases `@dataclass(frozen=True, slots=True)`, atributos (`snake_case`) y literales de dominio en español.

```python
# src/camera_studio/domain/types.py
from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Final, Literal

EntityId = str
"""Identificador único opaco (UUID v4 o prefijo 'seed-*' en semillas)."""

IsoTimestamp = str
"""Timestamp ISO 8601 UTC con sufijo 'Z' (ej. '2026-12-28T20:10:22.000Z'). @see NFR-009"""

BACKUP_SCHEMA_VERSION: Final[int] = 1
BACKUP_APP_NAME: Final[Literal["Camera Studio"]] = "Camera Studio"

# ============================================================================
# Enumeraciones Oficiales de Dominio (specs/02-requirements.md §1.4)
# ============================================================================

class RecordStatus(StrEnum):
    ACTIVE = "Activo"
    ARCHIVED = "Archivado"


class AnalogFormatCategory(StrEnum):
    MM35 = "35mm"
    MEDIUM_120 = "Formato Medio 120"
    LARGE_FORMAT = "Gran Formato"


class FormatCategory(StrEnum):
    MM35 = "35mm"
    MEDIUM_120 = "Formato Medio 120"
    LARGE_FORMAT = "Gran Formato"
    DIGITAL = "Digital"


class BodyTechnology(StrEnum):
    ANALOG = "Analógica"
    DIGITAL = "Digital"


class CameraType(StrEnum):
    SLR = "SLR"
    TLR = "TLR"
    RANGEFINDER = "Rangefinder"
    POINT_AND_SHOOT = "Point & Shoot"
    DSLR = "DSLR"
    MIRRORLESS = "Mirrorless"
    LARGE_FORMAT = "Gran Formato"
    OTHER = "Otra"


class FocusType(StrEnum):
    MF = "MF"
    AF = "AF"


class FilmModality(StrEnum):
    ROLL = "Rollo"
    SHEET_HOLDER = "Placa/Chasis"


class FilmRollStatus(StrEnum):
    IN_STOCK = "En Stock"
    LOADED = "Cargado"
    EXPOSED = "Expuesto (Por revelar)"
    DEVELOPED = "Revelado"
    ARCHIVED = "Archivado"


class SessionStatus(StrEnum):
    IN_PROGRESS = "En curso"
    FINISHED = "Finalizada"
    ARCHIVED = "Archivada"


class ExposureStatus(StrEnum):
    ACTIVE = "Activa"
    ANNULLED = "Anulada"


class DevSessionStatus(StrEnum):
    IN_PROGRESS = "En curso"
    PAUSED = "Pausada"
    COMPLETED = "Completada"


class DevStepStatus(StrEnum):
    PENDING = "Pendiente"
    IN_PROGRESS = "En curso"
    COMPLETED = "Completado"
    SKIPPED = "Saltado"


class DevRecordMode(StrEnum):
    TIMER = "Temporizador"
    MANUAL = "Manual"


class AgitationPhase(StrEnum):
    INITIAL = "initial"
    RECURRING = "recurring"
    REST = "rest"
    NONE = "none"


DatasetEntityKey = Literal[
    "negative_formats",
    "lens_mounts",
    "accessory_types",
    "film_manufacturers",
    "film_stocks",
    "dev_processes",
    "dev_formulas",
    "camera_bodies",
    "lenses",
    "accessories",
    "kits",
    "code_sequences",
    "film_rolls",
    "photo_sessions",
    "exposures",
    "dev_sessions",
]

# ============================================================================
# Módulo 1: Catálogos Maestros
# ============================================================================

@dataclass(frozen=True, slots=True)
class NegativeFormat:
    id: EntityId
    name: str
    category: FormatCategory
    code_prefix: str | None  # Obligatorio en categorías analógicas; None en Digital
    dimensions: str
    standard_capacity: int | None  # Estrictamente 1 en Gran Formato; positivo o None en 35mm/120; None en Digital
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class LensMount:
    id: EntityId
    name: str
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AccessoryType:
    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class FilmManufacturer:
    id: EntityId
    name: str
    country_or_notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class FilmStock:
    id: EntityId
    name: str
    manufacturer_id: EntityId
    nominal_iso: int  # Entero positivo > 0
    recommended_process_id: EntityId
    available_categories: tuple[AnalogFormatCategory, ...]  # No vacía, sin duplicados
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class DevProcess:
    id: EntityId
    name: str
    description: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AgitationConfig:
    initial_seconds: int    # >= 0
    interval_seconds: int   # 0 si no hay agitación periódica
    duration_seconds: int   # 0 si interval_seconds == 0; <= interval_seconds


@dataclass(frozen=True, slots=True)
class FormulaStep:
    id: EntityId
    order: int              # 1-based estrictamente creciente
    name: str
    duration_seconds: int   # Entero positivo > 0
    agitation_notes: str
    agitation_config: AgitationConfig | None


@dataclass(frozen=True, slots=True)
class DevFormula:
    id: EntityId
    name: str
    process_id: EntityId
    preparation_notes: str
    base_dilution: str
    target_temp_c: float
    steps: tuple[FormulaStep, ...]  # Al menos 1 paso obligatorio
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 2: Inventario de Equipo Propio
# ============================================================================

@dataclass(frozen=True, slots=True)
class FixedLensSpec:
    focal_length_mm: float
    max_aperture: float


@dataclass(frozen=True, slots=True)
class CameraBody:
    id: EntityId
    brand: str
    model: str
    nickname: str
    serial_number: str
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: tuple[EntityId, ...]  # >= 1 formato coherente con technology
    interchangeable_lens: bool
    mount_id: EntityId | None                    # Obligatoria si interchangeable_lens; None si False
    fixed_lens: FixedLensSpec | None             # Obligatorio si not interchangeable_lens; None si True
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Lens:
    id: EntityId
    brand: str
    model: str
    focal_length_min_mm: float
    focal_length_max_mm: float
    max_aperture: float
    min_aperture: float | None
    mount_id: EntityId
    focus_type: FocusType
    filter_diameter_mm: float | None
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Accessory:
    id: EntityId
    name: str
    accessory_type_id: EntityId
    compatible_body_ids: tuple[EntityId, ...]  # Relación M:N explícita; vacía = sin compatibilidad
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 3: Kits
# ============================================================================

@dataclass(frozen=True, slots=True)
class Kit:
    id: EntityId
    name: str
    body_id: EntityId
    default_lens_id: EntityId | None           # Obligatorio si cuerpo intercambiable; None si lente fijo
    additional_lens_ids: tuple[EntityId, ...]  # Vacío si lente fijo; sin duplicados ni default_lens_id
    accessory_ids: tuple[EntityId, ...]        # Todos deben listar body_id en compatible_body_ids
    notes: str
    status: RecordStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 4: Rollos / Placas y Secuencias de Código (INV-01, INV-02, INV-03)
# ============================================================================

@dataclass(frozen=True, slots=True)
class CodeSequence:
    key: str          # "{prefix}:{year}" (ej. "35:2026", "4X5:2026")
    prefix: str
    year: int
    last_number: int


@dataclass(frozen=True, slots=True)
class FilmRoll:
    id: EntityId
    code: str                            # Inmutable "{PREFIJO}-{AÑO}-{NNN}"
    film_stock_id: EntityId
    format_id: EntityId
    format_category: AnalogFormatCategory
    modality: FilmModality
    expected_exposures: int              # Estrictamente 1 si Placa/Chasis; positivo si Rollo
    planned_effective_iso: int
    holder_label: str
    status: FilmRollStatus
    session_id: EntityId | None          # 1:1 con PhotoSession analógica
    dev_session_id: EntityId | None      # Vínculo a DevSession activa o completada
    archive_reason: str
    notes: str
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 5: Sesiones Fotográficas y Exposiciones
# ============================================================================

@dataclass(frozen=True, slots=True)
class PhotoSession:
    id: EntityId
    title: str
    type: BodyTechnology
    kit_id: EntityId
    body_id: EntityId
    film_roll_id: EntityId | None        # Obligatorio 1:1 en Analógica; None en Digital (INV-06)
    frame_format_id: EntityId | None     # Obligatorio en Analógica; opcional en Digital
    location: str
    notes: str
    status: SessionStatus
    started_at: IsoTimestamp
    finished_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class Exposure:
    id: EntityId
    session_id: EntityId
    frame_number: int                    # 1-based estrictamente creciente; jamás se renumera
    taken_at: IsoTimestamp
    lens_id: EntityId | None             # Lente del Kit si intercambiable; None si lente fijo
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str
    status: ExposureStatus
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


# ============================================================================
# Módulo 6: Revelado Casero y Temporizador Determinista (INV-08)
# ============================================================================

@dataclass(frozen=True, slots=True)
class DevSessionStep:
    id: EntityId
    order: int
    name: str
    planned_duration_seconds: int
    actual_duration_ms: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    status: DevStepStatus


@dataclass(frozen=True, slots=True)
class DevTimerState:
    active_step_index: int
    segment_started_at_ms: int | None       # Epoch ms donde inició el segmento; None si pausado
    accumulated_before_segment_ms: int
    last_updated_at_ms: int


@dataclass(frozen=True, slots=True)
class DevSession:
    id: EntityId
    mode: DevRecordMode
    status: DevSessionStatus
    film_roll_ids: tuple[EntityId, ...]     # >= 1 rollos/placas en la tanda
    process_id: EntityId
    formula_id: EntityId
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    chemistry_prep_notes: str
    cross_process_confirmed: bool
    steps: tuple[DevSessionStep, ...]
    timer_state: DevTimerState | None       # No nulo mientras Temporizador y != Completada
    result_notes: str
    started_at: IsoTimestamp
    completed_at: IsoTimestamp | None
    created_at: IsoTimestamp
    updated_at: IsoTimestamp


@dataclass(frozen=True, slots=True)
class AgitationStatus:
    is_agitating: bool
    phase: AgitationPhase
    seconds_until_next_transition: int | None


@dataclass(frozen=True, slots=True)
class TimerSnapshot:
    active_step_index: int
    step_name: str
    planned_duration_ms: int
    elapsed_ms: int
    remaining_ms: int
    is_step_overtime: bool
    is_running: bool
    agitation: AgitationStatus


# ============================================================================
# Módulo 7: Dataset Completo y Respaldo JSON (INV-09)
# ============================================================================

@dataclass(frozen=True, slots=True)
class CameraStudioDataset:
    negative_formats: tuple[NegativeFormat, ...]
    lens_mounts: tuple[LensMount, ...]
    accessory_types: tuple[AccessoryType, ...]
    film_manufacturers: tuple[FilmManufacturer, ...]
    film_stocks: tuple[FilmStock, ...]
    dev_processes: tuple[DevProcess, ...]
    dev_formulas: tuple[DevFormula, ...]
    camera_bodies: tuple[CameraBody, ...]
    lenses: tuple[Lens, ...]
    accessories: tuple[Accessory, ...]
    kits: tuple[Kit, ...]
    code_sequences: tuple[CodeSequence, ...]
    film_rolls: tuple[FilmRoll, ...]
    photo_sessions: tuple[PhotoSession, ...]
    exposures: tuple[Exposure, ...]
    dev_sessions: tuple[DevSession, ...]


@dataclass(frozen=True, slots=True)
class BackupFile:
    schema_version: int
    app_name: Literal["Camera Studio"]
    exported_at: IsoTimestamp
    data: CameraStudioDataset


@dataclass(frozen=True, slots=True)
class BackupValidationSummary:
    schema_version: int
    exported_at: IsoTimestamp
    counts: dict[DatasetEntityKey, int]
    total_records: int


@dataclass(frozen=True, slots=True)
class BackupValidationResult:
    valid: bool
    errors: tuple[str, ...]
    summary: BackupValidationSummary | None
    backup: BackupFile | None
```

---

## 4. Jerarquía de Errores de Dominio (`src/camera_studio/domain/errors.py`)

Todos los errores heredan de `DomainError` con código discriminado `DomainErrorCode`, mensaje en español listo para UI/API y diccionario `details` opcional.

```python
# src/camera_studio/domain/errors.py
from __future__ import annotations

from enum import StrEnum
from typing import Literal


class DomainErrorCode(StrEnum):
    VALIDATION_ERROR = "VALIDATION_ERROR"
    DUPLICATE_NAME = "DUPLICATE_NAME"
    NOT_FOUND = "NOT_FOUND"
    PHYSICAL_DELETE_FORBIDDEN = "PHYSICAL_DELETE_FORBIDDEN"
    STRUCTURAL_EDIT_LOCKED = "STRUCTURAL_EDIT_LOCKED"
    KIT_COMPATIBILITY_ERROR = "KIT_COMPATIBILITY_ERROR"
    INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION"
    ROLL_ALREADY_ASSIGNED = "ROLL_ALREADY_ASSIGNED"
    EXPOSURE_LIMIT_EXCEEDED = "EXPOSURE_LIMIT_EXCEEDED"
    LENS_NOT_IN_KIT = "LENS_NOT_IN_KIT"
    DIGITAL_FILM_FORBIDDEN = "DIGITAL_FILM_FORBIDDEN"
    CROSS_PROCESS_CONFIRMATION_REQUIRED = "CROSS_PROCESS_CONFIRMATION_REQUIRED"
    ROLL_IN_ACTIVE_DEV_SESSION = "ROLL_IN_ACTIVE_DEV_SESSION"
    INVALID_BACKUP_FILE = "INVALID_BACKUP_FILE"
    STORAGE_TRANSACTION_ERROR = "STORAGE_TRANSACTION_ERROR"


class DomainError(Exception):
    code: DomainErrorCode
    message: str
    details: dict[str, object]

    def __init__(
        self,
        code: DomainErrorCode,
        message: str,
        details: dict[str, object] | None = None,
    ) -> None: ...


class ValidationError(DomainError):
    def __init__(self, message: str, details: dict[str, object] | None = None) -> None: ...


class DuplicateNameError(DomainError):
    def __init__(self, catalog_name: str, duplicate_value: str) -> None: ...


class EntityNotFoundError(DomainError):
    def __init__(self, entity_name: str, entity_id: str) -> None: ...


class PhysicalDeleteForbiddenError(DomainError):
    def __init__(self, entity_name: str) -> None: ...


class StructuralEditLockedError(DomainError):
    def __init__(self, message: str, details: dict[str, object] | None = None) -> None: ...


class KitCompatibilityError(DomainError):
    def __init__(self, message: str, details: dict[str, object] | None = None) -> None: ...


class InvalidStateTransitionError(DomainError):
    def __init__(self, from_state: str, to_state: str, reason: str | None = None) -> None: ...


class RollAssignmentError(DomainError):
    def __init__(
        self,
        code: Literal[
            DomainErrorCode.ROLL_ALREADY_ASSIGNED,
            DomainErrorCode.ROLL_IN_ACTIVE_DEV_SESSION,
            DomainErrorCode.DIGITAL_FILM_FORBIDDEN,
        ],
        message: str,
        details: dict[str, object] | None = None,
    ) -> None: ...


class ExposureRuleError(DomainError):
    def __init__(
        self,
        code: Literal[
            DomainErrorCode.EXPOSURE_LIMIT_EXCEEDED,
            DomainErrorCode.LENS_NOT_IN_KIT,
        ],
        message: str,
        details: dict[str, object] | None = None,
    ) -> None: ...


class CrossProcessConfirmationError(DomainError):
    mismatched_roll_codes: tuple[str, ...]
    target_process_name: str

    def __init__(self, mismatched_roll_codes: tuple[str, ...], target_process_name: str) -> None: ...


class BackupValidationError(DomainError):
    validation_errors: tuple[str, ...]

    def __init__(self, validation_errors: tuple[str, ...]) -> None: ...


class StorageTransactionError(DomainError):
    def __init__(self, message: str, details: dict[str, object] | None = None) -> None: ...
```

---

## 5. Contratos de Funciones Puras de Dominio (`src/camera_studio/domain/`)

### 5.1 Datos Semilla (`src/camera_studio/domain/seed_data.py`) — `REQ-001`
- `def create_empty_dataset() -> CameraStudioDataset`
- `def create_seed_dataset(now_iso: IsoTimestamp) -> CameraStudioDataset`
  - IDs deterministas (`seed-*`) en estado `RecordStatus.ACTIVE`:
    - **Formatos (`16`):** `35mm Full Frame (24×36)` (`35`, cap `36`), `35mm Half-Frame (18×24)` (`35`, cap `72`), `35mm Panorámico (24×65)` (`35`, cap `20`), `120 6×4.5` (`120`, cap `16`), `120 6×6` (`120`, cap `12`), `120 6×7` (`120`, cap `10`), `120 6×8` (`120`, cap `9`), `120 6×9` (`120`, cap `8`), `120 6×17` (`120`, cap `4`), `Gran Formato 4×5"` (`4X5`, cap `1`), `Gran Formato 5×7"` (`5X7`, cap `1`), `Gran Formato 8×10"` (`8X10`, cap `1`), `Digital Full Frame`, `Digital APS-C`, `Digital Micro Cuatro Tercios`, `Digital Formato Medio`.
    - **Monturas (`12`):** Nikon F, Canon FD, Canon EF, M42, Leica M, Pentax K, Olympus OM, Sony E, Fujifilm X, Hasselblad V, Mamiya RB/RZ, Copal / Lensboard.
    - **Tipos de Accesorios (`8`):** Prismas/Visores, Respaldos/Magazines de película, Motores/Winders, Flash, Brackets/Empuñaduras, Chasis/Portaplacas, Filtros, Disparadores/Cables.
    - **Fabricantes (`10`):** Kodak, Ilford, Fujifilm, Foma, CineStill, Harman, Adox, Rollei, Lomography, Bergger.
    - **Procesos (`4`):** `B&N`, `C-41`, `E-6`, `ECN-2`.
    - **Tipos de Película (`13`):** Kodak Tri-X 400, Kodak Portra 400, Kodak Gold 200, Kodak Ektar 100, Ilford HP5 Plus 400, Ilford FP4 Plus 125, Ilford Delta 100, Ilford Delta 400, Fomapan 100 Classic, Fomapan 400 Action, Fujifilm Provia 100F, Fujifilm Velvia 50, CineStill 800T.
    - **Fórmulas Base (`5`):** Kodak D-76 (`1+1`, `20 °C`, 5 pasos con agitación estructurada), Rodinal (`1+50`, `20 °C`), Kodak HC-110 (`Dilución B`, `20 °C`), Kodak XTOL (`Stock`, `20 °C`), C-41 Estándar (`38 °C`).

### 5.2 Generador de Códigos de Rollo/Placa (`src/camera_studio/domain/roll_code.py`) — `INV-01`, `REQ-002`, `REQ-020`
```python
def normalize_code_prefix(raw_prefix: str) -> str: ...
def build_sequence_key(prefix: str, year: int) -> str: ...
def format_roll_code(prefix: str, year: int, sequence_number: int) -> str: ...
def allocate_next_roll_code(
    prefix: str,
    year: int,
    existing_sequences: Sequence[CodeSequence],
) -> tuple[str, CodeSequence]: ...
```

### 5.3 Motor de Temporizador Determinista (`src/camera_studio/domain/timer_engine.py`) — `INV-08`, `REQ-037`–`REQ-039`, `NFR-003`
```python
def compute_agitation_status(
    elapsed_ms: int,
    planned_duration_ms: int,
    config: AgitationConfig | None,
) -> AgitationStatus: ...

def compute_timer_snapshot(session: DevSession, now_ms: int) -> TimerSnapshot: ...
def start_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession: ...
def pause_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession: ...
def resume_dev_timer(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession: ...
def advance_dev_timer_step(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession: ...
def skip_dev_timer_step(session: DevSession, now_ms: int, now_iso: IsoTimestamp) -> DevSession: ...
```

### 5.4 Reglas de Catálogos Maestros (`src/camera_studio/domain/catalog_rules.py`) — `REQ-002`–`REQ-007`
```python
@dataclass(frozen=True, slots=True)
class NegativeFormatInput:
    name: str
    category: FormatCategory
    code_prefix: str | None
    dimensions: str
    standard_capacity: int | None

@dataclass(frozen=True, slots=True)
class SimpleCatalogInput:
    name: str
    notes_or_description: str

@dataclass(frozen=True, slots=True)
class FilmStockInput:
    name: str
    manufacturer_id: EntityId
    nominal_iso: int
    recommended_process_id: EntityId
    available_categories: tuple[AnalogFormatCategory, ...]
    notes: str

@dataclass(frozen=True, slots=True)
class FormulaStepInput:
    name: str
    duration_seconds: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    id: EntityId | None = None

@dataclass(frozen=True, slots=True)
class DevFormulaInput:
    name: str
    process_id: EntityId
    preparation_notes: str
    base_dilution: str
    target_temp_c: float
    steps: tuple[FormulaStepInput, ...]

def create_negative_format(id: EntityId, data: NegativeFormatInput, existing: Sequence[NegativeFormat], now_iso: IsoTimestamp) -> NegativeFormat: ...
def update_negative_format(current: NegativeFormat, data: NegativeFormatInput, existing: Sequence[NegativeFormat], now_iso: IsoTimestamp) -> NegativeFormat: ...
def create_lens_mount(id: EntityId, data: SimpleCatalogInput, existing: Sequence[LensMount], now_iso: IsoTimestamp) -> LensMount: ...
def update_lens_mount(current: LensMount, data: SimpleCatalogInput, existing: Sequence[LensMount], now_iso: IsoTimestamp) -> LensMount: ...
def create_accessory_type(id: EntityId, data: SimpleCatalogInput, existing: Sequence[AccessoryType], now_iso: IsoTimestamp) -> AccessoryType: ...
def update_accessory_type(current: AccessoryType, data: SimpleCatalogInput, existing: Sequence[AccessoryType], now_iso: IsoTimestamp) -> AccessoryType: ...
def create_film_manufacturer(id: EntityId, data: SimpleCatalogInput, existing: Sequence[FilmManufacturer], now_iso: IsoTimestamp) -> FilmManufacturer: ...
def update_film_manufacturer(current: FilmManufacturer, data: SimpleCatalogInput, existing: Sequence[FilmManufacturer], now_iso: IsoTimestamp) -> FilmManufacturer: ...
def create_film_stock(
    id: EntityId,
    data: FilmStockInput,
    existing_stocks: Sequence[FilmStock],
    manufacturers: Sequence[FilmManufacturer],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> FilmStock: ...
def update_film_stock(
    current: FilmStock,
    data: FilmStockInput,
    existing_stocks: Sequence[FilmStock],
    manufacturers: Sequence[FilmManufacturer],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> FilmStock: ...
def create_dev_process(id: EntityId, data: SimpleCatalogInput, existing: Sequence[DevProcess], now_iso: IsoTimestamp) -> DevProcess: ...
def update_dev_process(current: DevProcess, data: SimpleCatalogInput, existing: Sequence[DevProcess], now_iso: IsoTimestamp) -> DevProcess: ...
def create_dev_formula(
    id: EntityId,
    data: DevFormulaInput,
    step_ids: Sequence[EntityId],
    existing_formulas: Sequence[DevFormula],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevFormula: ...
def update_dev_formula(
    current: DevFormula,
    data: DevFormulaInput,
    step_ids: Sequence[EntityId],
    existing_formulas: Sequence[DevFormula],
    processes: Sequence[DevProcess],
    now_iso: IsoTimestamp,
) -> DevFormula: ...
def set_master_record_status[T](record: T, status: RecordStatus, now_iso: IsoTimestamp) -> T: ...
def forbid_physical_delete(entity_name: str) -> NoReturn: ...
```

### 5.5 Reglas de Equipo Propio (`src/camera_studio/domain/gear_rules.py`) — `REQ-008`–`REQ-013`
```python
@dataclass(frozen=True, slots=True)
class CameraBodyInput:
    brand: str
    model: str
    nickname: str
    serial_number: str
    camera_type: CameraType
    technology: BodyTechnology
    compatible_format_ids: tuple[EntityId, ...]
    interchangeable_lens: bool
    mount_id: EntityId | None
    fixed_lens: FixedLensSpec | None
    notes: str

@dataclass(frozen=True, slots=True)
class LensInput:
    brand: str
    model: str
    focal_length_min_mm: float
    focal_length_max_mm: float
    max_aperture: float
    min_aperture: float | None
    mount_id: EntityId
    focus_type: FocusType
    filter_diameter_mm: float | None
    notes: str

@dataclass(frozen=True, slots=True)
class AccessoryInput:
    name: str
    accessory_type_id: EntityId
    compatible_body_ids: tuple[EntityId, ...]
    notes: str

def is_body_structurally_locked(body_id: EntityId, kits: Sequence[Kit], sessions: Sequence[PhotoSession]) -> bool: ...
def is_lens_structurally_locked(lens_id: EntityId, kits: Sequence[Kit], exposures: Sequence[Exposure]) -> bool: ...
def create_camera_body(id: EntityId, data: CameraBodyInput, formats: Sequence[NegativeFormat], mounts: Sequence[LensMount], now_iso: IsoTimestamp) -> CameraBody: ...
def update_camera_body(
    current: CameraBody,
    data: CameraBodyInput,
    formats: Sequence[NegativeFormat],
    mounts: Sequence[LensMount],
    kits: Sequence[Kit],
    sessions: Sequence[PhotoSession],
    now_iso: IsoTimestamp,
) -> CameraBody: ...
def create_lens(id: EntityId, data: LensInput, mounts: Sequence[LensMount], now_iso: IsoTimestamp) -> Lens: ...
def update_lens(
    current: Lens,
    data: LensInput,
    mounts: Sequence[LensMount],
    kits: Sequence[Kit],
    exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> Lens: ...
def create_accessory(id: EntityId, data: AccessoryInput, accessory_types: Sequence[AccessoryType], bodies: Sequence[CameraBody], now_iso: IsoTimestamp) -> Accessory: ...
def update_accessory(current: Accessory, data: AccessoryInput, accessory_types: Sequence[AccessoryType], bodies: Sequence[CameraBody], now_iso: IsoTimestamp) -> Accessory: ...
```

### 5.6 Reglas de Kits (`src/camera_studio/domain/kit_rules.py`) — `INV-04`, `REQ-014`–`REQ-018`
```python
@dataclass(frozen=True, slots=True)
class KitInput:
    name: str
    body_id: EntityId
    default_lens_id: EntityId | None
    additional_lens_ids: tuple[EntityId, ...]
    accessory_ids: tuple[EntityId, ...]
    notes: str

@dataclass(frozen=True, slots=True)
class ValidatedKitComposition:
    body: CameraBody
    normalized_additional_lens_ids: tuple[EntityId, ...]
    normalized_accessory_ids: tuple[EntityId, ...]

def get_kit_lens_ids(kit: Kit) -> tuple[EntityId, ...]: ...
def validate_kit_composition(
    data: KitInput,
    bodies: Sequence[CameraBody],
    lenses: Sequence[Lens],
    accessories: Sequence[Accessory],
    *,
    require_active_entities: bool,
) -> ValidatedKitComposition: ...
def create_kit(id: EntityId, data: KitInput, bodies: Sequence[CameraBody], lenses: Sequence[Lens], accessories: Sequence[Accessory], now_iso: IsoTimestamp) -> Kit: ...
def update_kit(
    current: Kit,
    data: KitInput,
    bodies: Sequence[CameraBody],
    lenses: Sequence[Lens],
    accessories: Sequence[Accessory],
    sessions: Sequence[PhotoSession],
    exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> Kit: ...
```

### 5.7 Reglas de Rollos y Placas (`src/camera_studio/domain/film_roll_rules.py`) — `INV-01`..`INV-03`, `REQ-019`–`REQ-024`
```python
@dataclass(frozen=True, slots=True)
class FilmRollInput:
    film_stock_id: EntityId
    format_id: EntityId
    expected_exposures: int
    planned_effective_iso: int
    holder_label: str
    notes: str

def is_valid_film_roll_transition(from_status: FilmRollStatus, to_status: FilmRollStatus) -> bool: ...
def assert_valid_film_roll_transition(from_status: FilmRollStatus, to_status: FilmRollStatus) -> None: ...
def is_roll_compatible_with_frame_format(roll: FilmRoll, frame_format: NegativeFormat) -> bool: ...
def create_film_roll(
    id: EntityId,
    data: FilmRollInput,
    film_stocks: Sequence[FilmStock],
    formats: Sequence[NegativeFormat],
    sequences: Sequence[CodeSequence],
    year: int,
    now_iso: IsoTimestamp,
) -> tuple[FilmRoll, CodeSequence]: ...
def archive_film_roll(roll: FilmRoll, reason: str, now_iso: IsoTimestamp) -> FilmRoll: ...
```

### 5.8 Reglas de Sesiones Fotográficas y Exposiciones (`src/camera_studio/domain/session_rules.py`) — `INV-02`..`INV-07`, `REQ-025`–`REQ-033`
```python
@dataclass(frozen=True, slots=True)
class StartPhotoSessionInput:
    title: str
    kit_id: EntityId
    film_roll_id: EntityId | None
    frame_format_id: EntityId | None
    location: str
    notes: str
    override_expected_exposures: int | None = None

@dataclass(frozen=True, slots=True)
class CreateExposureInput:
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
    lens_id: EntityId | None
    effective_iso: int
    shutter_speed: str
    aperture: str
    exposure_compensation: str
    filter: str
    notes: str

def start_photo_session(
    session_id: EntityId,
    data: StartPhotoSessionInput,
    kits: Sequence[Kit],
    bodies: Sequence[CameraBody],
    formats: Sequence[NegativeFormat],
    film_rolls: Sequence[FilmRoll],
    now_iso: IsoTimestamp,
) -> tuple[PhotoSession, FilmRoll | None]: ...

def finish_photo_session(
    session: PhotoSession,
    roll: FilmRoll | None,
    now_iso: IsoTimestamp,
) -> tuple[PhotoSession, FilmRoll | None]: ...

def set_photo_session_archive_state(
    session: PhotoSession,
    archived: bool,
    now_iso: IsoTimestamp,
) -> PhotoSession: ...

def create_exposure(
    exposure_id: EntityId,
    session: PhotoSession,
    data: CreateExposureInput,
    kit: Kit,
    body: CameraBody,
    roll: FilmRoll | None,
    existing_exposures: Sequence[Exposure],
    now_iso: IsoTimestamp,
) -> tuple[Exposure, bool]:  # (exposure, exceeded_expected_warning)
    ...

def update_exposure(
    current: Exposure,
    data: UpdateExposureInput,
    kit: Kit,
    body: CameraBody,
    now_iso: IsoTimestamp,
) -> Exposure: ...

def annul_exposure(current: Exposure, now_iso: IsoTimestamp) -> Exposure: ...
```

### 5.9 Reglas de Sesiones de Revelado (`src/camera_studio/domain/dev_session_rules.py`) — `INV-02`, `REQ-034`–`REQ-041`
```python
@dataclass(frozen=True, slots=True)
class DevSessionStepInput:
    name: str
    planned_duration_seconds: int
    agitation_notes: str
    agitation_config: AgitationConfig | None
    actual_duration_seconds: int | None = None
    id: EntityId | None = None

@dataclass(frozen=True, slots=True)
class CreateDevSessionInput:
    mode: DevRecordMode
    film_roll_ids: tuple[EntityId, ...]
    process_id: EntityId
    formula_id: EntityId
    dilution: str
    actual_temp_c: float
    push_pull_stops: float
    chemistry_prep_notes: str
    cross_process_confirmed: bool
    steps: tuple[DevSessionStepInput, ...]
    result_notes: str

def detect_cross_process_rolls(
    roll_ids: Sequence[EntityId],
    target_process_id: EntityId,
    film_rolls: Sequence[FilmRoll],
    film_stocks: Sequence[FilmStock],
) -> tuple[FilmRoll, ...]: ...

def create_dev_session(
    dev_session_id: EntityId,
    data: CreateDevSessionInput,
    step_ids: Sequence[EntityId],
    film_rolls: Sequence[FilmRoll],
    film_stocks: Sequence[FilmStock],
    processes: Sequence[DevProcess],
    formulas: Sequence[DevFormula],
    existing_dev_sessions: Sequence[DevSession],
    now_ms: int,
    now_iso: IsoTimestamp,
) -> tuple[DevSession, tuple[FilmRoll, ...]]: ...

def complete_dev_session(
    dev_session: DevSession,
    result_notes: str,
    rolls: Sequence[FilmRoll],
    now_ms: int,
    now_iso: IsoTimestamp,
) -> tuple[DevSession, tuple[FilmRoll, ...]]: ...
```

### 5.10 Serialización y Validación de Respaldo JSON (`src/camera_studio/domain/backup_validator.py`) — `INV-09`, `REQ-042`–`REQ-044`
```python
def create_backup_file(dataset: CameraStudioDataset, exported_at: IsoTimestamp) -> BackupFile: ...
def serialize_backup_file(backup: BackupFile) -> str: ...
def parse_and_validate_backup_json(raw_json: str) -> BackupValidationResult: ...
```
- **Formato JSON Portable Canónico (v1):** El archivo `.json` exportado/importado usa claves raíz `schemaVersion` (`1`), `appName` (`"Camera Studio"`), `exportedAt` (ISO 8601 UTC) y `data` con las `16` colecciones en `camelCase` (`negativeFormats`, `lensMounts`, `accessoryTypes`, `filmManufacturers`, `filmStocks`, `devProcesses`, `devFormulas`, `cameraBodies`, `lenses`, `accessories`, `kits`, `codeSequences`, `filmRolls`, `photoSessions`, `exposures`, `devSessions`) y campos internos en `camelCase`, garantizando interoperabilidad total con respaldos v1 de Camera Studio.
- **Validaciones obligatorias en `parse_and_validate_backup_json`:**
  1. Sintaxis JSON válida, `appName == "Camera Studio"`, `schemaVersion == 1`, `exportedAt` ISO 8601 válido y las `16` colecciones presentes como listas.
  2. Unicidad de `id` por colección, unicidad de `code` en `filmRolls`, unicidad de `key` en `codeSequences`, unicidad de `(sessionId, frameNumber)` en `exposures`.
  3. Integridad referencial completa en todas las claves foráneas y enumeraciones válidas.
  4. Invariantes críticos: `INV-01` (consecutivos >= máximo código emitido por `(prefix, year)`), `INV-02` (vínculos `sessionId`/`devSessionId` coherentes con estado), `INV-03` (`Placa/Chasis` con `expectedExposures == 1` y `<= 1` exposición `Activa`), `INV-04` (Kits con montura exacta y accesorios compatibles), `INV-05` (lentes de exposición dentro del Kit), `INV-06` (sesiones digitales sin `filmRollId`).

---

## 6. Esquema SQLite / SQLAlchemy 2.0 y Puertos de Infraestructura (`src/camera_studio/infrastructure/`)

### 6.1 Puertos Hexagonales (`src/camera_studio/infrastructure/ports.py`)

```python
# src/camera_studio/infrastructure/ports.py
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
    def ensure_seeded(self, seed_dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> bool: ...
    def load_dataset(self) -> CameraStudioDataset: ...
    def commit_batch(self, batch: WriteBatch) -> None: ...
    def replace_all_data(self, dataset: CameraStudioDataset, now_iso: IsoTimestamp) -> None: ...
    def close(self) -> None: ...


class ClockPort(Protocol):
    def now_ms(self) -> int: ...
    def now_iso(self) -> IsoTimestamp: ...
    def current_local_year(self) -> int: ...


class IdGeneratorPort(Protocol):
    def generate_id(self) -> EntityId: ...
```

> **Invariante estructural (`INV-07`):** `StorageRepositoryPort` **no expone** ningún método `delete_record` ni `remove_by_id`. El único borrado de filas permitido en el repositorio ocurre dentro de `replace_all_data` para restauración atómica de un respaldo JSON validado (`REQ-043`) y en la sincronización de tablas hijas/asociativas de un agregado editado (ej. pasos de una fórmula o lista de accesorios de un kit) dentro de `commit_batch`.

### 6.2 Esquema Relacional SQLite / SQLAlchemy 2.0 (`src/camera_studio/infrastructure/db/models.py`)

- **Base Declarativa:** `class Base(DeclarativeBase): pass`
- **Total de tablas SQLite:** `24` tablas (`1` metadato + `16` entidades principales + `7` tablas normalizadas hijas/asociativas M:N).
- **Integridad referencial:** `PRAGMA foreign_keys = ON` activo en toda conexión; las FK potencialmente cíclicas `film_rolls.session_id -> photo_sessions.id` y `film_rolls.dev_session_id -> dev_sessions.id` se definen `deferrable=True, initially="DEFERRED"` y cada transacción ejecuta `PRAGMA defer_foreign_keys = ON` para validación atómica al `COMMIT`.

| # | Tabla SQLite | Clase ORM | Clave Primaria y Restricciones Clave | Índices Dedicados |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `app_meta` | `AppMetaRow` | `key` (PK, ej. `'seedInitialized'`), `value_bool`, `initialized_at` | — |
| 2 | `negative_formats` | `NegativeFormatRow` | `id` (PK), `category`, `code_prefix` (NULLABLE), `standard_capacity` (NULLABLE) | `status`, `category` |
| 3 | `lens_mounts` | `LensMountRow` | `id` (PK), `name`, `notes`, `status` | `status` |
| 4 | `accessory_types` | `AccessoryTypeRow` | `id` (PK), `name`, `description`, `status` | `status` |
| 5 | `film_manufacturers` | `FilmManufacturerRow` | `id` (PK), `name`, `country_or_notes`, `status` | `status` |
| 6 | `dev_processes` | `DevProcessRow` | `id` (PK), `name`, `description`, `status` | `status` |
| 7 | `film_stocks` | `FilmStockRow` | `id` (PK), `manufacturer_id` FK, `recommended_process_id` FK, `nominal_iso > 0`, `available_categories_json` | `status`, `manufacturer_id`, `recommended_process_id` |
| 8 | `dev_formulas` | `DevFormulaRow` | `id` (PK), `process_id` FK, `base_dilution`, `target_temp_c`, `status` | `status`, `process_id` |
| 9 | `dev_formula_steps` | `DevFormulaStepRow` | `id` (PK), `formula_id` FK, `UNIQUE(formula_id, step_order)`, `duration_seconds > 0` | `formula_id` |
| 10 | `camera_bodies` | `CameraBodyRow` | `id` (PK), `mount_id` NULLABLE FK, `interchangeable_lens`, `fixed_lens_*` | `status`, `technology`, `mount_id` |
| 11 | `camera_body_formats` | `CameraBodyFormatRow` | `(body_id, format_id)` PK compuesta + FKs a `camera_bodies` y `negative_formats` | `format_id` |
| 12 | `lenses` | `LensRow` | `id` (PK), `mount_id` FK, `focal_length_min_mm <= focal_length_max_mm` | `status`, `mount_id` |
| 13 | `accessories` | `AccessoryRow` | `id` (PK), `accessory_type_id` FK, `status` | `status`, `accessory_type_id` |
| 14 | `accessory_compatible_bodies` | `AccessoryCompatibleBodyRow` | `(accessory_id, body_id)` PK compuesta + FKs (`REQ-012` M:N explícito) | `body_id` |
| 15 | `kits` | `KitRow` | `id` (PK), `body_id` FK, `default_lens_id` NULLABLE FK | `status`, `body_id` |
| 16 | `kit_additional_lenses` | `KitAdditionalLensRow` | `(kit_id, lens_id)` PK compuesta + FKs | `lens_id` |
| 17 | `kit_accessories` | `KitAccessoryRow` | `(kit_id, accessory_id)` PK compuesta + FKs | `accessory_id` |
| 18 | `code_sequences` | `CodeSequenceRow` | `key` (PK), `UNIQUE(prefix, year)`, `last_number >= 0` | — |
| 19 | `film_rolls` | `FilmRollRow` | `id` (PK), `code` `UNIQUE`, `film_stock_id` FK, `format_id` FK, `session_id` `UNIQUE` NULLABLE FK (deferred), `dev_session_id` NULLABLE FK (deferred) | `code`, `status`, `film_stock_id`, `format_category`, `session_id` |
| 20 | `photo_sessions` | `PhotoSessionRow` | `id` (PK), `kit_id` FK, `body_id` FK, `film_roll_id` `UNIQUE` NULLABLE FK, `frame_format_id` NULLABLE FK | `(status, started_at)`, `type`, `kit_id` |
| 21 | `exposures` | `ExposureRow` | `id` (PK), `session_id` FK, `lens_id` NULLABLE FK, `UNIQUE(session_id, frame_number)` | `session_id`, `lens_id` |
| 22 | `dev_sessions` | `DevSessionRow` | `id` (PK), `process_id` FK, `formula_id` FK, columnas `timer_*` NULLABLE (`INV-08`) | `status`, `process_id`, `started_at` |
| 23 | `dev_session_rolls` | `DevSessionRollRow` | `(dev_session_id, film_roll_id)` PK compuesta + `position` INT + FKs | `film_roll_id` |
| 24 | `dev_session_steps` | `DevSessionStepRow` | `id` (PK), `dev_session_id` FK, `UNIQUE(dev_session_id, step_order)`, `actual_duration_ms >= 0` | `dev_session_id` |

### 6.3 Motor SQLite y Repositorio (`engine.py`, `repository.py`, `system_adapters.py`)
- **`src/camera_studio/infrastructure/db/engine.py`:**
  - `def create_sqlite_engine(database_url: str) -> Engine` (registra listener `connect` con `PRAGMA foreign_keys=ON`, `busy_timeout=5000`, `WAL` + `synchronous=NORMAL` para archivos; usa `StaticPool` si `":memory:"`).
  - `def init_database(engine: Engine) -> None` (`Base.metadata.create_all(engine)`).
- **`src/camera_studio/infrastructure/db/repository.py`:**
  - `class SqlAlchemyRepository:` implementa `StorageRepositoryPort` con `enable_cache: bool = True`, `invalidate_cache() -> None`, bloqueo `threading.RLock`, transacciones explícitas `BEGIN IMMEDIATE` + `PRAGMA defer_foreign_keys = ON`, captura de `SQLAlchemyError` traducida a `StorageTransactionError`.
- **`src/camera_studio/infrastructure/system_adapters.py`:**
  - `class SystemClock:` (`now_ms()`, `now_iso()` en UTC con milisegundos `'...Z'`, `current_local_year()`).
  - `class UuidGenerator:` (`generate_id()` vía `str(uuid.uuid4())`).

---

## 7. Capa de Aplicación (`src/camera_studio/application/`)

### 7.1 Contenedor de Servicios (`src/camera_studio/application/services.py`)
```python
@dataclass(frozen=True, slots=True)
class AppDependencies:
    repository: StorageRepositoryPort
    clock: ClockPort
    id_generator: IdGeneratorPort

def create_runtime_dependencies(database_url: str, *, enable_cache: bool = True) -> AppDependencies: ...
def initialize_application_storage(deps: AppDependencies) -> bool: ...
```
- `initialize_application_storage(deps)` ejecuta `deps.repository.ensure_seeded(create_seed_dataset(deps.clock.now_iso()), deps.clock.now_iso())` durante el `lifespan` de FastAPI (`REQ-001`).

### 7.2 Casos de Uso Modulares (Sin dependencias web ni ORM)
Cada función carga `dataset = deps.repository.load_dataset()`, valida y construye la mutación con funciones puras de `domain/`, persiste atómicamente con `deps.repository.commit_batch(...)` (o `replace_all_data`) y retorna el resultado tipado:

- **`catalog_use_cases.py`:** `save_negative_format`, `save_lens_mount`, `save_accessory_type`, `save_film_manufacturer`, `save_film_stock`, `save_dev_process`, `save_dev_formula`, `set_catalog_record_status`.
- **`gear_use_cases.py`:** `save_camera_body`, `save_lens`, `save_accessory`, `save_kit`, `set_gear_or_kit_status`.
- **`session_use_cases.py`:** `create_film_roll_use_case`, `archive_film_roll_use_case`, `start_photo_session_use_case`, `finish_photo_session_use_case`, `set_photo_session_archive_use_case`, `add_exposure_use_case`, `update_exposure_use_case`, `annul_exposure_use_case`.
- **`dev_session_use_cases.py`:** `create_dev_session_use_case`, `start_dev_timer_use_case`, `pause_dev_timer_use_case`, `resume_dev_timer_use_case`, `advance_dev_timer_step_use_case`, `skip_dev_timer_step_use_case`, `complete_dev_session_use_case`.
- **`backup_use_cases.py`:** `export_backup_use_case`, `inspect_backup_json_use_case`, `restore_backup_use_case`.

### 7.3 Selectores Derivados (`src/camera_studio/application/selectors.py`)
- `select_sorted_sessions(dataset, *, query="", session_type=None, status=None, kit_id=None, include_archived=False)` — `En curso` primero, luego `Finalizada` por `started_at` descendente; `Archivada` oculta por defecto (`REQ-025`).
- `select_session_exposures(dataset, session_id)` — Ordenadas por `frame_number` ascendente + conteo `(active_count, annulled_count)` (`REQ-031`).
- `select_eligible_rolls_for_body(dataset, body_id)` — Solo `En Stock` compatibles con los formatos del cuerpo (`REQ-022`, `REQ-026`).
- `select_pending_dev_rolls(dataset)` — Solo `Expuesto (Por revelar)` libres de cualquier `DevSession` `En curso`/`Pausada`, excluyendo siempre sesiones digitales (`REQ-034`, `REQ-036`).
- `select_active_dev_session(dataset)` — Retorna la `DevSession` en `En curso` o `Pausada` (`REQ-039`).
- `select_filtered_rolls(dataset, *, query="", status=None, film_stock_id=None, category=None, modality=None)` (`REQ-024`).
- `select_filtered_gear(dataset, *, query="", include_archived=False, technology=None, mount_id=None, accessory_type_id=None, compatible_body_id=None)` (`REQ-013`).
- `select_compatible_lenses_for_body(dataset, body_id, *, include_archived=False)` y `select_compatible_accessories_for_body(dataset, body_id, *, include_archived=False)` (`REQ-015`, `REQ-016`).

---

## 8. Contratos de la API REST (`/api/v1/*` — FastAPI + Pydantic v2)

### 8.1 Manejo Unificado de Errores (`src/camera_studio/api/dependencies.py`)
- `def get_app_dependencies(request: Request) -> AppDependencies`
- `def map_domain_error_to_http_status(error: DomainError) -> int`:
  - `NOT_FOUND` → `404`
  - `PHYSICAL_DELETE_FORBIDDEN` → `405`
  - `DUPLICATE_NAME`, `STRUCTURAL_EDIT_LOCKED`, `INVALID_STATE_TRANSITION`, `ROLL_ALREADY_ASSIGNED`, `ROLL_IN_ACTIVE_DEV_SESSION`, `DIGITAL_FILM_FORBIDDEN`, `CROSS_PROCESS_CONFIRMATION_REQUIRED` → `409`
  - `VALIDATION_ERROR`, `KIT_COMPATIBILITY_ERROR`, `EXPOSURE_LIMIT_EXCEEDED`, `LENS_NOT_IN_KIT`, `INVALID_BACKUP_FILE` → `422`
  - `STORAGE_TRANSACTION_ERROR` → `500`
- `def register_domain_exception_handlers(app: FastAPI) -> None` — Devuelve JSON uniforme `{ "code": str, "message": str, "details": dict }`.
- **Prohibición de borrado físico en HTTP (`INV-07`):** Ningún router expone rutas `DELETE`; las peticiones `DELETE` sobre recursos responden `405 Method Not Allowed`.

### 8.2 Catálogo de Endpoints REST Congelados

| Router (`src/camera_studio/api/routers/`) | Endpoints | Códigos Éxito | Requisitos |
| :--- | :--- | :--- | :--- |
| **`catalogs.py`** | `GET/POST /api/v1/catalogs/{formats,mounts,accessory-types,manufacturers,film-stocks,processes,formulas}`, `PUT .../{id}`, `PATCH .../{id}/status` | `200`, `201` | `REQ-001`–`REQ-007` |
| **`gear.py`** | `GET/POST /api/v1/{bodies,lenses,accessories,kits}`, `PUT .../{id}`, `PATCH .../{id}/status` | `200`, `201` | `REQ-008`–`REQ-018` |
| **`rolls.py`** | `GET /api/v1/rolls`, `POST /api/v1/rolls`, `POST /api/v1/rolls/{id}/archive` | `200`, `201` | `REQ-019`–`REQ-024` |
| **`sessions.py`** | `GET/POST /api/v1/sessions`, `GET /api/v1/sessions/{id}`, `POST /api/v1/sessions/{id}/finish`, `PATCH /api/v1/sessions/{id}/archive`, `GET/POST /api/v1/sessions/{id}/exposures`, `PUT /api/v1/sessions/{id}/exposures/{exp_id}`, `POST /api/v1/sessions/{id}/exposures/{exp_id}/annul` | `200`, `201` | `REQ-025`–`REQ-033` |
| **`developing.py`** | `GET /api/v1/developing/pending-rolls`, `GET /api/v1/developing/sessions`, `GET /api/v1/developing/active`, `POST /api/v1/developing/sessions`, `GET /api/v1/developing/sessions/{id}`, `POST /api/v1/developing/sessions/{id}/timer/{start,pause,resume,advance,skip}`, `POST /api/v1/developing/sessions/{id}/complete` | `200`, `201` | `REQ-034`–`REQ-041` |
| **`backup.py`** | `GET /api/v1/backup/export`, `POST /api/v1/backup/validate`, `POST /api/v1/backup/restore` (requiere `confirm=true`) | `200` | `REQ-042`–`REQ-044` |
| **`main.py`** | `GET /api/v1/health` | `200` | Operación |

---

## 9. Capa Web Full-Stack SSR (`src/camera_studio/ui/` — Jinja2 + HTMX + Tailwind + `timer.js`)

### 9.1 Rutas de Vistas y Ergonomía (`NFR-004`, `NFR-008`)
- **Idioma:** `100 %` español en navegación, encabezados, etiquetas, estados y errores de validación.
- **Vista Principal (`REQ-025`):** `GET /` (y alias `/sesiones`) renderiza `sessions.html` con las sesiones `En curso` al inicio y `Finalizadas` en orden descendente.
- **Mapa completo de rutas SSR:**
  - `GET /`, `POST /sesiones`, `POST /sesiones/{id}/archivar`, `GET /sesiones/modal-inicio`, `POST /sesiones/kit-rapido`, `POST /sesiones/rollo-rapido` → `sessions_pages.py` + `sessions.html`
  - `GET /sesiones/{id}`, `POST /sesiones/{id}/exposiciones`, `POST /sesiones/{id}/exposiciones/{exp_id}/editar`, `POST /sesiones/{id}/exposiciones/{exp_id}/anular`, `POST /sesiones/{id}/finalizar` → `session_detail_pages.py` + `session_detail.html`
  - `GET /revelado`, `POST /revelado/sesiones`, `GET /revelado/formula-pasos/{formula_id}` → `developing_pages.py` + `developing.html`
  - `GET /revelado/{id}/temporizador`, `POST /revelado/{id}/temporizador/{start,pause,resume,advance,skip,complete}` → `dev_timer_pages.py` + `dev_timer.html`
  - `GET /rollos`, `POST /rollos`, `POST /rollos/{id}/archivar` → `rolls_pages.py` + `rolls.html`
  - `GET /kits`, `GET /kits/campos-equipo`, `POST /kits`, `POST /kits/{id}/editar`, `POST /kits/{id}/estado` → `kits_pages.py` + `kits.html`
  - `GET /equipo`, `POST /equipo/{cuerpos,lentes,accesorios}`, `POST /equipo/{cuerpos,lentes,accesorios}/{id}/{editar,estado}` → `gear_pages.py` + `gear.html`
  - `GET /catalogos`, `POST /catalogos/{tipo}`, `POST /catalogos/{tipo}/{id}/{editar,estado}` → `catalogs_pages.py` + `catalogs.html`
  - `GET /respaldo`, `GET /respaldo/exportar`, `POST /respaldo/validar`, `POST /respaldo/restaurar`, `POST /respaldo/cancelar` → `backup_pages.py` + `backup.html`

### 9.2 Patrón de Fragmentos HTMX, Temporizador en Vivo y Confirmación de Respaldo
1. **Fragmentos HTMX sin duplicar archivos:** Cada router SSR detecta `request.headers.get("HX-Request") == "true"` y pasa `hx_partial: str | None` a su plantilla Jinja2 para retornar solo el bloque actualizado (lista filtrada, campos dinámicos de compatibilidad de Kit o tabla de exposiciones), manteniendo compatibilidad progresiva si se recarga la página completa.
2. **Diseño Responsive (`NFR-004`, `NFR-008`):** `base.html` + `app.css` definen tema de cuarto oscuro con contraste `>= 4.5:1` (texto normal) y `>= 3:1` (números grandes del temporizador), barra lateral fija en escritorio (`>= 1024 px`), navegación inferior accesible con pulgar en móvil (`360 px–1023 px`), `0 px` de desbordamiento horizontal y botones principales con `min-height: 44px; min-width: 44px;`.
3. **Banner Persistente y Sincronización del Temporizador (`INV-08`, `REQ-037`–`REQ-039`, `NFR-003`):**
   - `template_engine.py` inyecta en el contexto global `pending_dev_count` y `active_dev_session` para que `base.html` muestre siempre el contador de pendientes y el banner de recuperación inmediata tras recargar o reabrir el navegador (`AC-039.1`).
   - `static/js/timer.js` recibe el estado JSON del paso activo y `serverNowMs` embebidos en atributos `data-*` de `dev_timer.html`, calcula `clockOffsetMs = Date.now() - serverNowMs`, refresca el DOM cada `200 ms` y en el evento `visibilitychange` usando exactamente la fórmula de `INV-08`, dispara alertas con **Web Audio API** (`OscillatorNode`) y `navigator.vibrate` (con botón de silencio inmediato) y solicita **Screen Wake Lock API** con degradación segura. Cada botón (`Iniciar`, `Pausar`, `Reanudar`, `Siguiente paso`, `Saltar paso`, `Finalizar`) persiste primero en SQLite vía `POST` y rehidrata la vista.
4. **Flujo Seguro de Restauración JSON (`REQ-043`, `REQ-044`):**
   - `POST /respaldo/validar` valida el archivo cargado sin tocar SQLite; si es válido, guarda el `BackupFile` validado en `app.state.pending_restores[token]` (diccionario en memoria protegido por lock, descartado al confirmar o cancelar) y renderiza el resumen cuantitativo con un formulario de confirmación explícita (`confirm=true`, `restore_token`). Cancelar elimina el token dejando SQLite `100 %` intacto.

---

## 10. Matriz de Trazabilidad Diseño → Requisitos

| Módulo / Archivo | Requisitos Cubiertos | Invariantes / NFRs |
| :--- | :--- | :--- |
| `domain/types.py`, `errors.py`, `seed_data.py` | `REQ-001`, `REQ-007` | `INV-07`, `NFR-008`, `NFR-009` |
| `domain/roll_code.py` | `REQ-002`, `REQ-020` | `INV-01` |
| `domain/catalog_rules.py` | `REQ-002`–`REQ-007` | `INV-07` |
| `domain/gear_rules.py` | `REQ-008`–`REQ-013` | `INV-07` |
| `domain/kit_rules.py` | `REQ-014`–`REQ-018` | `INV-04`, `INV-07` |
| `domain/film_roll_rules.py` | `REQ-019`–`REQ-024` | `INV-01`, `INV-02`, `INV-03`, `INV-07` |
| `domain/session_rules.py` | `REQ-025`–`REQ-033` | `INV-02`, `INV-03`, `INV-05`, `INV-06`, `INV-07` |
| `domain/timer_engine.py` | `REQ-037`–`REQ-039` | `INV-08`, `NFR-003` |
| `domain/dev_session_rules.py` | `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` | `INV-02`, `INV-03`, `INV-06` |
| `domain/backup_validator.py` | `REQ-042`–`REQ-044` | `INV-09`, `NFR-007`, `NFR-009` |
| `infrastructure/db/*` + `system_adapters.py` | `REQ-001`, `REQ-039`, `REQ-043`, `REQ-044` | `INV-07`, `INV-09`, `NFR-001`, `NFR-002`, `NFR-005`, `NFR-006` |
| `application/*` | `REQ-001`–`REQ-044` | `NFR-002`, `NFR-005`, `NFR-007` |
| `api/*` (`/api/v1/*`) | `REQ-001`–`REQ-044` | `INV-07`, `NFR-005`, `NFR-006`, `NFR-008`, `NFR-009` |
| `ui/*` (Jinja2 + HTMX + `app.css` + `timer.js`) | `REQ-001`–`REQ-044` | `INV-08`, `NFR-001`, `NFR-003`, `NFR-004`, `NFR-008` |
| `main.py` (FastAPI App Factory + Middleware) | `REQ-001`, `REQ-025`, `REQ-039` | `NFR-001`, `NFR-006`, `EXC-001`–`EXC-007` |
