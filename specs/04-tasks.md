# Camera Studio — DAG de Tareas Atómicas (Fase 3 SDD — Full-Stack Python)

- **Proyecto:** Camera Studio v1.0 (MVP — FastAPI + SQLite/SQLAlchemy 2.0 + Jinja2 + HTMX)
- **Fuentes de verdad:** `GEMINI.md`, `specs/02-requirements.md`, `specs/03-design.md`
- **Total de tareas:** `49` tareas atómicas (`TASK-01` a `TASK-49`)
- **Comando global de verificación:** `uv run mypy src tests && uv run ruff check src tests && uv run pytest`
- **Reglas del DAG:**
  - Orden estricto *bottom-up*: Scaffolding → Tipos/Errores/Semilla → Utilidades Puras → Dominio → Infraestructura SQLite/SQLAlchemy → Aplicación/Casos de Uso → API REST FastAPI → Vistas SSR Jinja2/HTMX → Integración App y E2E.
  - Cada `TASK-XX` crea o modifica **estrictamente 1 o 2 archivos** (propiedad disjunta `100 %` libre de colisiones para `/swarm`; sin archivos `__init__.py` en subpaquetes PEP 420).
  - Leyenda de estado: `[ ]` Pendiente · `[~]` En progreso · `[x]` Completada y verificada.

---

## Mapa de Oleadas Paralelas Sugeridas (`/swarm`)

| Oleada | Tareas Disjuntas | Propósito |
| :--- | :--- | :--- |
| **Wave 0A (Proyecto)** | `TASK-01` | `pyproject.toml`, `uv` + herramientas estrictas (`mypy`, `ruff`, `pytest`) y `tests/conftest.py` |
| **Wave 0B (Base Paralela)** | `TASK-02`, `TASK-03`, `TASK-04`, `TASK-36` | Config/paquete raíz, CSS local WCAG AA, tipos congelados del dominio y activos HTMX/SVG |
| **Wave 0C (Contratos Base)** | `TASK-05`, `TASK-06`, `TASK-16`, `TASK-18`, `TASK-28` | Errores de dominio, semilla, puertos hexagonales, motor SQLite y schemas Pydantic v2 |
| **Wave 1 (Dominio A + ORM)** | `TASK-07`, `TASK-08`, `TASK-10`, `TASK-11`, `TASK-17`, `TASK-19` | Códigos rollo, motor temporizador, reglas equipo, reglas kits, adaptadores sistema y 24 modelos ORM SQLAlchemy |
| **Wave 2 (Dominio B + Repo)** | `TASK-09`, `TASK-12`, `TASK-20` | Reglas de catálogos, reglas de rollos/placas y `SqlAlchemyRepository` atómico |
| **Wave 3 (Dominio C + DI)** | `TASK-13`, `TASK-14`, `TASK-15`, `TASK-21`, `TASK-22` | Reglas sesiones/exposiciones, revelado, validador JSON, contenedor DI y selectores derivados |
| **Wave 4 (Casos de Uso + HTTP/UI Base)** | `TASK-23`, `TASK-24`, `TASK-25`, `TASK-26`, `TASK-27`, `TASK-29`, `TASK-37` | 5 módulos de casos de uso, manejo de errores FastAPI y motor Jinja2 + `timer.js` |
| **Wave 5 (API REST + Shell UI)** | `TASK-30`, `TASK-31`, `TASK-32`, `TASK-33`, `TASK-34`, `TASK-35`, `TASK-38` | 6 routers REST `/api/v1/*` con tests y `base.html`/`macros.html` responsive |
| **Wave 6 (Vistas SSR Paralelas)** | `TASK-39`, `TASK-40`, `TASK-41`, `TASK-42`, `TASK-43`, `TASK-44`, `TASK-45`, `TASK-46`, `TASK-47` | Todas las pantallas Jinja2 + HTMX de los Módulos 1 a 7 (`100 %` disjuntas) |
| **Wave 7 (Integración Final)** | `TASK-48` → `TASK-49` | Ensamblado `main.py` + middleware seguridad + tests de rutas UI y suite E2E completa |

---

## Capa 0: Scaffolding, Configuración y Activos Estáticos Offline

- [x] **TASK-01 — Configuración de proyecto Python (`pyproject.toml`) y fixtures base de pruebas**
  - **Archivos (`2`):** `pyproject.toml`, `tests/conftest.py`
  - **Descripción:** Configurar `pyproject.toml` con `hatchling` (`packages = ["src/camera_studio"]`), dependencias runtime (`fastapi`, `uvicorn[standard]`, `sqlalchemy`, `pydantic`, `jinja2`, `python-multipart`), grupo dev (`pytest`, `httpx`, `mypy`, `ruff`), `mypy` estricto (`strict = true`, `mypy_path = "src"`, `namespace_packages = true`, `explicit_package_bases = true`), `ruff` y `pytest` (`pythonpath = ["src"]`). Crear `tests/conftest.py` con fixtures puros de reloj fijo (`fixed_now_iso`, `fixed_now_ms`) y URL SQLite temporal (`tmp_sqlite_url`).
  - **Depende de:** `[]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-006`
  - **Verificación:** `uv sync && uv run mypy src tests && uv run ruff check src tests`

- [x] **TASK-02 — Paquete raíz y configuración de entorno local**
  - **Archivos (`2`):** `src/camera_studio/__init__.py`, `src/camera_studio/config.py`
  - **Descripción:** Crear el marcador raíz del paquete (`__version__ = "1.0.0"`) y `AppSettings` congelado (`database_url`, `host`, `port`, `enable_cache`) con carga desde variables de entorno (`CAMERA_STUDIO_DB_PATH`, `CAMERA_STUDIO_HOST`, `CAMERA_STUDIO_PORT`) apuntando por defecto al archivo local `sqlite:///data/camera_studio.db`.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-03, TASK-04, TASK-36]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-006`
  - **Verificación:** `uv run mypy src/camera_studio/config.py && uv run ruff check src/camera_studio/config.py`

- [x] **TASK-03 — Hoja de estilos local WCAG 2.1 AA y responsive sin CDN**
  - **Archivos (`2`):** `src/camera_studio/ui/static/css/input.css`, `src/camera_studio/ui/static/css/app.css`
  - **Descripción:** Definir los tokens visuales de cuarto oscuro (contraste `>= 4.5:1` texto normal y `>= 3:1` texto grande/temporizador), utilidades responsive `360px`–`1920px+` con `0 px` de desbordamiento horizontal y targets táctiles `>= 44×44 px` en `input.css`, generando `app.css` listo para servirse localmente sin llamadas a internet.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-02, TASK-04, TASK-36]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-004`, `NFR-008`
  - **Verificación:** `test -s src/camera_studio/ui/static/css/app.css`

---

## Capa 1: Contratos Congelados, Jerarquía de Errores y Datos Semilla (`src/camera_studio/domain/`)

- [x] **TASK-04 — Contratos Python congelados del dominio**
  - **Archivos (`1`):** `src/camera_studio/domain/types.py`
  - **Descripción:** Implementar exactamente todas las enumeraciones `StrEnum`, dataclasses `frozen=True, slots=True`, `TimerSnapshot`, `CameraStudioDataset`, `BackupFile`, `BackupValidationSummary` y `BackupValidationResult` definidos en `specs/03-design.md §3`. Solo stdlib Python.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-02, TASK-03, TASK-36]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-044`, `NFR-009`
  - **Verificación:** `uv run mypy src/camera_studio/domain/types.py && uv run ruff check src/camera_studio/domain/types.py`

- [x] **TASK-05 — Jerarquía de errores de dominio y pruebas unitarias**
  - **Archivos (`2`):** `src/camera_studio/domain/errors.py`, `tests/domain/test_errors.py`
  - **Descripción:** Implementar `DomainErrorCode`, `DomainError` y todas las subclases congeladas (`ValidationError`, `DuplicateNameError`, `EntityNotFoundError`, `PhysicalDeleteForbiddenError`, `StructuralEditLockedError`, `KitCompatibilityError`, `InvalidStateTransitionError`, `RollAssignmentError`, `ExposureRuleError`, `CrossProcessConfirmationError`, `BackupValidationError`, `StorageTransactionError`) con mensajes en español y pruebas unitarias.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-06, TASK-16, TASK-18, TASK-28]`
  - **Requisitos / Criterios:** `REQ-007`, `REQ-010`, `REQ-016`, `REQ-021`, `REQ-036`, `REQ-044`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/domain/errors.py tests/domain/test_errors.py && uv run pytest tests/domain/test_errors.py`

- [x] **TASK-06 — Datos semilla iniciales de los 7 catálogos maestros y pruebas**
  - **Archivos (`2`):** `src/camera_studio/domain/seed_data.py`, `tests/domain/test_seed_data.py`
  - **Descripción:** Implementar `create_empty_dataset()` y `create_seed_dataset(now_iso)` con los `16` formatos (`35mm`, `120`, `Gran Formato`, `Digital`), `12` monturas, `8` tipos de accesorios, `10` fabricantes, `4` procesos (`B&N`, `C-41`, `E-6`, `ECN-2`), `13` tipos de película y `5` fórmulas con pasos y agitación estructurada de `specs/03-design.md §5.1`, validando integridad referencial en pruebas.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-05, TASK-16, TASK-18, TASK-28]`
  - **Requisitos / Criterios:** `REQ-001` (`AC-001.1`, `AC-001.2`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/seed_data.py tests/domain/test_seed_data.py && uv run pytest tests/domain/test_seed_data.py`

---

## Capa 2: Utilidades Puras y Motores de Cálculo (`src/camera_studio/domain/`)

- [x] **TASK-07 — Generador determinista de códigos de Rollo/Placa (`INV-01`)**
  - **Archivos (`2`):** `src/camera_studio/domain/roll_code.py`, `tests/domain/test_roll_code.py`
  - **Descripción:** Implementar `normalize_code_prefix`, `build_sequence_key`, `format_roll_code` y `allocate_next_roll_code` con ceros a la izquierda a mínimo 3 dígitos (`001`…`999`, `1000`), secuencias independientes por `(PREFIJO, AÑO)` y sin reutilización.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-08, TASK-10, TASK-11, TASK-17, TASK-19]`
  - **Requisitos / Criterios:** `REQ-002` (`AC-002.2`), `REQ-020` (`AC-019.1`, `AC-019.2`, `AC-020.1`, `AC-020.2`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/roll_code.py tests/domain/test_roll_code.py && uv run pytest tests/domain/test_roll_code.py`

- [x] **TASK-08 — Motor determinista del temporizador de revelado y agitación (`INV-08`)**
  - **Archivos (`2`):** `src/camera_studio/domain/timer_engine.py`, `tests/domain/test_timer_engine.py`
  - **Descripción:** Implementar `compute_agitation_status`, `compute_timer_snapshot`, `start_dev_timer`, `pause_dev_timer`, `resume_dev_timer`, `advance_dev_timer_step` y `skip_dev_timer_step` basados exclusivamente en `now_ms` y acumulados de pausa, verificando pausas múltiples, ventanas de agitación inicial/recurrente y suspensión de `60 min` con deriva `0 ms`.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-10, TASK-11, TASK-17, TASK-19]`
  - **Requisitos / Criterios:** `REQ-037` (`AC-037.1`, `AC-037.2`), `REQ-038` (`AC-038.1`), `REQ-039` (`AC-039.1`), `NFR-003`
  - **Verificación:** `uv run mypy src/camera_studio/domain/timer_engine.py tests/domain/test_timer_engine.py && uv run pytest tests/domain/test_timer_engine.py`

---

## Capa 3: Reglas de Dominio Puras (`src/camera_studio/domain/`)

- [x] **TASK-09 — Reglas puras de los 7 Catálogos Maestros**
  - **Archivos (`2`):** `src/camera_studio/domain/catalog_rules.py`, `tests/domain/test_catalog_rules.py`
  - **Descripción:** Implementar creación, edición, unicidad insensible a mayúsculas entre activos, validación de ISO positivo y categorías analógicas en `FilmStock`, validación de pasos positivos en `DevFormula`, cambio de estado `Activo`/`Archivado` y `forbid_physical_delete`.
  - **Depende de:** `[TASK-04, TASK-05, TASK-07]`
  - **Paralelizable con:** `[TASK-12, TASK-20]`
  - **Requisitos / Criterios:** `REQ-002`–`REQ-007` (`AC-002.1`–`AC-007.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/catalog_rules.py tests/domain/test_catalog_rules.py && uv run pytest tests/domain/test_catalog_rules.py`

- [x] **TASK-10 — Reglas puras de Inventario de Equipo Propio (Cuerpos, Lentes, Accesorios)**
  - **Archivos (`2`):** `src/camera_studio/domain/gear_rules.py`, `tests/domain/test_gear_rules.py`
  - **Descripción:** Implementar reglas de `CameraBody` (coherencia tecnología-formato, condicional montura vs. lente fijo), `Lens` (`focal_length_min_mm <= focal_length_max_mm`, aperturas), `Accessory` (M:N explícito) y bloqueos estructurales cuando existen referencias en Kits/Sesiones/Exposiciones (`REQ-010`).
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-11, TASK-17, TASK-19]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-013` (`AC-008.1`–`AC-013.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/gear_rules.py tests/domain/test_gear_rules.py && uv run pytest tests/domain/test_gear_rules.py`

- [x] **TASK-11 — Reglas puras de Gestión y Validación Estricta de Kits (`INV-04`)**
  - **Archivos (`2`):** `src/camera_studio/domain/kit_rules.py`, `tests/domain/test_kit_rules.py`
  - **Descripción:** Implementar `get_kit_lens_ids`, `validate_kit_composition`, `create_kit` y `update_kit` exigiendo coincidencia exacta de montura, prohibiendo lentes externos en cuerpos de lente fijo, exigiendo compatibilidad explícita de accesorios y bloqueando cambio de cuerpo o retiro de lentes usados en sesiones `En curso`.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-10, TASK-17, TASK-19]`
  - **Requisitos / Criterios:** `REQ-014`–`REQ-018` (`AC-014.1`–`AC-018.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/kit_rules.py tests/domain/test_kit_rules.py && uv run pytest tests/domain/test_kit_rules.py`

- [x] **TASK-12 — Reglas puras de Rollos/Placas y Máquina de Estados (`INV-02`, `INV-03`)**
  - **Archivos (`2`):** `src/camera_studio/domain/film_roll_rules.py`, `tests/domain/test_film_roll_rules.py`
  - **Descripción:** Implementar `is_valid_film_roll_transition`, `assert_valid_film_roll_transition`, `is_roll_compatible_with_frame_format`, `create_film_roll` (código `INV-01`, capacidad forzada `1` en `Placa/Chasis`) y `archive_film_roll` (irreversible desde `En Stock` o `Revelado` con motivo opcional).
  - **Depende de:** `[TASK-04, TASK-05, TASK-07]`
  - **Paralelizable con:** `[TASK-09, TASK-20]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-024` (`AC-019.1`–`AC-024.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/film_roll_rules.py tests/domain/test_film_roll_rules.py && uv run pytest tests/domain/test_film_roll_rules.py`

- [ ] **TASK-13 — Reglas puras de Sesiones Fotográficas y Exposiciones (`INV-03`, `INV-05`, `INV-06`)**
  - **Archivos (`2`):** `src/camera_studio/domain/session_rules.py`, `tests/domain/test_session_rules.py`
  - **Descripción:** Implementar `start_photo_session` (analógica `1:1` a `Cargado` y digital sin película), `finish_photo_session` (`Expuesto (Por revelar)` incluso con `0` fotos), `set_photo_session_archive_state`, `create_exposure` (lente del Kit, tope duro `1` activa en Gran Formato, advertencia suave en rollo), `update_exposure` y `annul_exposure` sin renumerar.
  - **Depende de:** `[TASK-04, TASK-05, TASK-11, TASK-12]`
  - **Paralelizable con:** `[TASK-14, TASK-15, TASK-21, TASK-22]`
  - **Requisitos / Criterios:** `REQ-025`–`REQ-033` (`AC-026.1`–`AC-033.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/session_rules.py tests/domain/test_session_rules.py && uv run pytest tests/domain/test_session_rules.py`

- [ ] **TASK-14 — Reglas puras de Sesiones de Revelado Casero**
  - **Archivos (`2`):** `src/camera_studio/domain/dev_session_rules.py`, `tests/domain/test_dev_session_rules.py`
  - **Descripción:** Implementar `detect_cross_process_rolls`, `create_dev_session` (modos `Temporizador` y `Manual`, mezcla multi-formato, bloqueo de rollos en revelado activo, exigencia de confirmación en proceso cruzado) y `complete_dev_session` (transición atómica de todos los rollos a `Revelado`).
  - **Depende de:** `[TASK-04, TASK-05, TASK-08, TASK-12]`
  - **Paralelizable con:** `[TASK-13, TASK-15, TASK-21, TASK-22]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` (`AC-035.1`, `AC-036.1`, `AC-036.2`, `AC-040.1`, `AC-041.1`)
  - **Verificación:** `uv run mypy src/camera_studio/domain/dev_session_rules.py tests/domain/test_dev_session_rules.py && uv run pytest tests/domain/test_dev_session_rules.py`

- [ ] **TASK-15 — Serializador y Validador Integral de Respaldos JSON (`INV-09`)**
  - **Archivos (`2`):** `src/camera_studio/domain/backup_validator.py`, `tests/domain/test_backup_validator.py`
  - **Descripción:** Implementar `create_backup_file`, `serialize_backup_file` (formato JSON v1 `camelCase` portátil) y `parse_and_validate_backup_json` validando sintaxis, esquema v1, unicidad de IDs/códigos/claves, integridad referencial completa e invariantes `INV-01`..`INV-06` y `NFR-009`.
  - **Depende de:** `[TASK-04, TASK-05, TASK-11, TASK-12]`
  - **Paralelizable con:** `[TASK-13, TASK-14, TASK-21, TASK-22]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`, `AC-043.1`, `AC-044.1`), `NFR-007`, `NFR-009`
  - **Verificación:** `uv run mypy src/camera_studio/domain/backup_validator.py tests/domain/test_backup_validator.py && uv run pytest tests/domain/test_backup_validator.py`

---

## Capa 4: Infraestructura — Puertos, SQLite y SQLAlchemy 2.0 (`src/camera_studio/infrastructure/`)

- [x] **TASK-16 — Puertos hexagonales y `WriteBatch`**
  - **Archivos (`1`):** `src/camera_studio/infrastructure/ports.py`
  - **Descripción:** Declarar `WriteBatch`, `StorageRepositoryPort` (sin métodos de borrado físico individual por `INV-07`), `ClockPort` e `IdGeneratorPort` exactamente según `specs/03-design.md §6.1`.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-05, TASK-06, TASK-18, TASK-28]`
  - **Requisitos / Criterios:** `REQ-007`, `REQ-042`, `REQ-043`, `NFR-005`
  - **Verificación:** `uv run mypy src/camera_studio/infrastructure/ports.py && uv run ruff check src/camera_studio/infrastructure/ports.py`

- [x] **TASK-17 — Adaptadores de sistema (`SystemClock` y `UuidGenerator`)**
  - **Archivos (`2`):** `src/camera_studio/infrastructure/system_adapters.py`, `tests/infrastructure/test_system_adapters.py`
  - **Descripción:** Implementar `SystemClock` (timestamps ISO 8601 UTC con sufijo `Z`, milisegundos epoch y año calendario local) y `UuidGenerator` (`uuid4`), verificando formato temporal ISO 8601 UTC (`NFR-009`).
  - **Depende de:** `[TASK-16]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-10, TASK-11, TASK-19]`
  - **Requisitos / Criterios:** `REQ-020`, `NFR-003`, `NFR-009`
  - **Verificación:** `uv run mypy src/camera_studio/infrastructure/system_adapters.py tests/infrastructure/test_system_adapters.py && uv run pytest tests/infrastructure/test_system_adapters.py`

- [x] **TASK-18 — Motor SQLite con PRAGMAs ACID/WAL y pruebas**
  - **Archivos (`2`):** `src/camera_studio/infrastructure/db/engine.py`, `tests/infrastructure/test_engine.py`
  - **Descripción:** Implementar `create_sqlite_engine(database_url)` configurando `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`, `journal_mode = WAL` y `synchronous = NORMAL` (en archivo) más creación automática del directorio padre y `StaticPool` para `:memory:`. Verificar PRAGMAs en pruebas.
  - **Depende de:** `[TASK-02]`
  - **Paralelizable con:** `[TASK-05, TASK-06, TASK-16, TASK-28]`
  - **Requisitos / Criterios:** `NFR-002`, `NFR-005`, `NFR-006`
  - **Verificación:** `uv run mypy src/camera_studio/infrastructure/db/engine.py tests/infrastructure/test_engine.py && uv run pytest tests/infrastructure/test_engine.py`

- [x] **TASK-19 — Esquema ORM SQLAlchemy 2.0 (`24` tablas normalizadas) y pruebas**
  - **Archivos (`2`):** `src/camera_studio/infrastructure/db/models.py`, `tests/infrastructure/test_models.py`
  - **Descripción:** Implementar `Base(DeclarativeBase)` y las `24` clases ORM tipadas con `Mapped`/`mapped_column`, claves foráneas reales (con `deferrable=True, initially="DEFERRED"` en `film_rolls.session_id` y `film_rolls.dev_session_id`), restricciones `UNIQUE` (`code`, `(session_id, frame_number)`, `(prefix, year)`) e índices de `specs/03-design.md §6.2`, más `init_database(engine)`. Verificar creación y restricciones en SQLite real.
  - **Depende de:** `[TASK-04, TASK-18]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-10, TASK-11, TASK-17]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-012`, `REQ-020`, `NFR-002`, `NFR-005`
  - **Verificación:** `uv run mypy src/camera_studio/infrastructure/db/models.py tests/infrastructure/test_models.py && uv run pytest tests/infrastructure/test_models.py`

- [x] **TASK-20 — Implementación atómica de `SqlAlchemyRepository` (write-through + bulk)**
  - **Archivos (`2`):** `src/camera_studio/infrastructure/db/repository.py`, `tests/infrastructure/test_repository.py`
  - **Descripción:** Implementar `SqlAlchemyRepository` cumpliendo `StorageRepositoryPort`: `ensure_seeded` idempotente, `load_dataset` con lectura Core rápida y caché *write-through* segura por hilo (`RLock`), `commit_batch` en transacción atómica `BEGIN IMMEDIATE` + `PRAGMA defer_foreign_keys = ON` y `replace_all_data` con inserción masiva Core. Probar idempotencia de semillas, rollback atómico ante error, persistencia entre reinicios y rendimiento bulk (`NFR-005`, `NFR-007`).
  - **Depende de:** `[TASK-05, TASK-06, TASK-16, TASK-19]`
  - **Paralelizable con:** `[TASK-09, TASK-12]`
  - **Requisitos / Criterios:** `REQ-001` (`AC-001.1`, `AC-001.2`), `REQ-007` (`AC-007.1`), `REQ-043` (`AC-043.1`), `NFR-005`, `NFR-007`
  - **Verificación:** `uv run mypy src/camera_studio/infrastructure/db/repository.py tests/infrastructure/test_repository.py && uv run pytest tests/infrastructure/test_repository.py`

---

## Capa 5: Capa de Aplicación — DI, Selectores y Casos de Uso (`src/camera_studio/application/`)

- [ ] **TASK-21 — Contenedor de dependencias e inicialización de almacenamiento**
  - **Archivos (`1`):** `src/camera_studio/application/services.py`
  - **Descripción:** Implementar `AppDependencies`, `create_runtime_dependencies(database_url, enable_cache=True)` e `initialize_application_storage(deps)` ensamblando `SqlAlchemyRepository`, `SystemClock` y `UuidGenerator`.
  - **Depende de:** `[TASK-02, TASK-16, TASK-17, TASK-18, TASK-20]`
  - **Paralelizable con:** `[TASK-13, TASK-14, TASK-15, TASK-22]`
  - **Requisitos / Criterios:** `REQ-001`, `NFR-001`, `NFR-006`
  - **Verificación:** `uv run mypy src/camera_studio/application/services.py && uv run ruff check src/camera_studio/application/services.py`

- [ ] **TASK-22 — Selectores derivados, búsqueda, filtros y prueba de rendimiento (`NFR-002`)**
  - **Archivos (`2`):** `src/camera_studio/application/selectors.py`, `tests/application/test_selectors.py`
  - **Descripción:** Implementar todos los selectores de `specs/03-design.md §7.3` (ordenamiento prioritario de sesiones, exposiciones por sesión, rollos elegibles por cuerpo, cola de revelado sin digitales, revelado activo, filtros de rollos/equipo y compatibilidad para Kits) e incluir prueba de rendimiento `p95 <= 150 ms` sobre `1,000` sesiones y `20,000` exposiciones.
  - **Depende de:** `[TASK-04, TASK-08, TASK-12]`
  - **Paralelizable con:** `[TASK-13, TASK-14, TASK-15, TASK-21]`
  - **Requisitos / Criterios:** `REQ-013`, `REQ-024`, `REQ-025` (`AC-025.1`), `REQ-034` (`AC-034.1`), `REQ-039`, `NFR-002`
  - **Verificación:** `uv run mypy src/camera_studio/application/selectors.py tests/application/test_selectors.py && uv run pytest tests/application/test_selectors.py`

- [ ] **TASK-23 — Casos de uso de los 7 Catálogos Maestros**
  - **Archivos (`2`):** `src/camera_studio/application/catalog_use_cases.py`, `tests/application/test_catalog_use_cases.py`
  - **Descripción:** Orquestar alta, edición y archivo/reactivación de Formatos, Monturas, Tipos de Accesorios, Fabricantes, Tipos de Película, Procesos y Fórmulas validando con `catalog_rules.py` y persistiendo en `SqlAlchemyRepository`.
  - **Depende de:** `[TASK-09, TASK-16, TASK-21]`
  - **Paralelizable con:** `[TASK-24, TASK-25, TASK-26, TASK-27, TASK-29, TASK-37]`
  - **Requisitos / Criterios:** `REQ-002`–`REQ-007` (`AC-002.1`–`AC-007.1`)
  - **Verificación:** `uv run mypy src/camera_studio/application/catalog_use_cases.py tests/application/test_catalog_use_cases.py && uv run pytest tests/application/test_catalog_use_cases.py`

- [ ] **TASK-24 — Casos de uso de Equipo Propio y Kits**
  - **Archivos (`2`):** `src/camera_studio/application/gear_use_cases.py`, `tests/application/test_gear_use_cases.py`
  - **Descripción:** Orquestar alta, edición y archivo/reactivación de Cuerpos, Lentes, Accesorios y Kits (incluyendo creación al vuelo) validando con `gear_rules.py` y `kit_rules.py` sobre SQLite real.
  - **Depende de:** `[TASK-10, TASK-11, TASK-16, TASK-21]`
  - **Paralelizable con:** `[TASK-23, TASK-25, TASK-26, TASK-27, TASK-29, TASK-37]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-018` (`AC-008.1`–`AC-018.1`)
  - **Verificación:** `uv run mypy src/camera_studio/application/gear_use_cases.py tests/application/test_gear_use_cases.py && uv run pytest tests/application/test_gear_use_cases.py`

- [ ] **TASK-25 — Casos de uso de Rollos/Placas, Sesiones Fotográficas y Exposiciones**
  - **Archivos (`2`):** `src/camera_studio/application/session_use_cases.py`, `tests/application/test_session_use_cases.py`
  - **Descripción:** Orquestar alta/archivo de Rollos y Placas, inicio/finalización/archivo de Sesiones (con transición atómica sesión + rollo en una sola transacción SQLite) y alta/edición/anulación de Exposiciones.
  - **Depende de:** `[TASK-12, TASK-13, TASK-16, TASK-21]`
  - **Paralelizable con:** `[TASK-23, TASK-24, TASK-26, TASK-27, TASK-29, TASK-37]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-033` (`AC-019.1`–`AC-033.1`), `NFR-005`
  - **Verificación:** `uv run mypy src/camera_studio/application/session_use_cases.py tests/application/test_session_use_cases.py && uv run pytest tests/application/test_session_use_cases.py`

- [ ] **TASK-26 — Casos de uso de Revelado Casero y Persistencia del Temporizador**
  - **Archivos (`2`):** `src/camera_studio/application/dev_session_use_cases.py`, `tests/application/test_dev_session_use_cases.py`
  - **Descripción:** Orquestar creación de tandas (`Temporizador` y `Manual`), controles del temporizador con persistencia inmediata en SQLite en cada transición (`REQ-039`) y cierre atómico transicionando todos los rollos de la tanda a `Revelado`.
  - **Depende de:** `[TASK-14, TASK-16, TASK-21]`
  - **Paralelizable con:** `[TASK-23, TASK-24, TASK-25, TASK-27, TASK-29, TASK-37]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-041` (`AC-034.1`–`AC-041.1`), `NFR-003`, `NFR-005`
  - **Verificación:** `uv run mypy src/camera_studio/application/dev_session_use_cases.py tests/application/test_dev_session_use_cases.py && uv run pytest tests/application/test_dev_session_use_cases.py`

- [ ] **TASK-27 — Casos de uso de Respaldo y Restauración JSON**
  - **Archivos (`2`):** `src/camera_studio/application/backup_use_cases.py`, `tests/application/test_backup_use_cases.py`
  - **Descripción:** Implementar `export_backup_use_case`, `inspect_backup_json_use_case` (sin alterar SQLite) y `restore_backup_use_case` (validación previa + reemplazo atómico `replace_all_data` preservando consecutivos `INV-01` y dejando intacta la base si falla).
  - **Depende de:** `[TASK-15, TASK-16, TASK-21]`
  - **Paralelizable con:** `[TASK-23, TASK-24, TASK-25, TASK-26, TASK-29, TASK-37]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`, `AC-043.1`, `AC-043.2`, `AC-044.1`), `NFR-007`
  - **Verificación:** `uv run mypy src/camera_studio/application/backup_use_cases.py tests/application/test_backup_use_cases.py && uv run pytest tests/application/test_backup_use_cases.py`

---

## Capa 6: API REST FastAPI (`/api/v1/*`) (`src/camera_studio/api/`)

- [x] **TASK-28 — Schemas Pydantic v2 congelados de entrada y salida HTTP**
  - **Archivos (`1`):** `src/camera_studio/api/schemas.py`
  - **Descripción:** Definir todos los modelos Pydantic v2 (`ConfigDict(extra="forbid")`) para requests, responses, `ErrorResponse`, `ExposureCreateResponse`, `DevSessionDetailResponse` (con `TimerSnapshot`) y `BackupValidateResponse` mapeando 1:1 los dataclasses de `domain/types.py`.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-05, TASK-06, TASK-16, TASK-18]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-044`, `NFR-009`
  - **Verificación:** `uv run mypy src/camera_studio/api/schemas.py && uv run ruff check src/camera_studio/api/schemas.py`

- [ ] **TASK-29 — Dependencias FastAPI y mapeo de errores de dominio a HTTP**
  - **Archivos (`2`):** `src/camera_studio/api/dependencies.py`, `tests/api/test_error_handlers.py`
  - **Descripción:** Implementar `get_app_dependencies`, `map_domain_error_to_http_status`, `register_domain_exception_handlers(app)` y el almacén en memoria seguro por hilo `PendingRestoreStore` para confirmaciones de respaldo; verificar códigos `404`/`405`/`409`/`422`/`500` con `TestClient`.
  - **Depende de:** `[TASK-05, TASK-21]`
  - **Paralelizable con:** `[TASK-23, TASK-24, TASK-25, TASK-26, TASK-27, TASK-37]`
  - **Requisitos / Criterios:** `REQ-007`, `REQ-036`, `REQ-044`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/api/dependencies.py tests/api/test_error_handlers.py && uv run pytest tests/api/test_error_handlers.py`

- [ ] **TASK-30 — Router REST de Catálogos Maestros (`/api/v1/catalogs/*`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/catalogs.py`, `tests/api/test_catalogs_api.py`
  - **Descripción:** Implementar los endpoints `GET`/`POST`/`PUT`/`PATCH status` para los 7 catálogos maestros sin endpoints `DELETE` (`INV-07`) y verificar flujos de alta, edición, duplicado (`409`), archivo/reactivación y rechazo `405` a `DELETE` con `TestClient`.
  - **Depende de:** `[TASK-23, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-38]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-007` (`AC-001.1`–`AC-007.1`)
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/catalogs.py tests/api/test_catalogs_api.py && uv run pytest tests/api/test_catalogs_api.py`

- [ ] **TASK-31 — Router REST de Equipo Propio y Kits (`/api/v1/{bodies,lenses,accessories,kits}`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/gear.py`, `tests/api/test_gear_api.py`
  - **Descripción:** Implementar endpoints de Cuerpos, Lentes, Accesorios y Kits con validación estricta `INV-04`, bloqueo estructural (`409`) y filtros por consulta, probados con `TestClient`.
  - **Depende de:** `[TASK-24, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-30, TASK-32, TASK-33, TASK-34, TASK-35, TASK-38]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-018` (`AC-008.1`–`AC-018.1`)
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/gear.py tests/api/test_gear_api.py && uv run pytest tests/api/test_gear_api.py`

- [ ] **TASK-32 — Router REST de Rollos y Placas (`/api/v1/rolls`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/rolls.py`, `tests/api/test_rolls_api.py`
  - **Descripción:** Implementar listado/filtros (incluyendo `eligible_for_body_id`), alta con código determinista `{PREFIJO}-{AÑO}-{NNN}` y archivo irreversible (`POST /api/v1/rolls/{id}/archive`), verificando `INV-01`–`INV-03` con `TestClient`.
  - **Depende de:** `[TASK-22, TASK-25, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-33, TASK-34, TASK-35, TASK-38]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-024` (`AC-019.1`–`AC-024.1`)
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/rolls.py tests/api/test_rolls_api.py && uv run pytest tests/api/test_rolls_api.py`

- [ ] **TASK-33 — Router REST de Sesiones Fotográficas y Exposiciones (`/api/v1/sessions`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/sessions.py`, `tests/api/test_sessions_api.py`
  - **Descripción:** Implementar listado prioritario, inicio analógico/digital, detalle, finalización, archivo/restauración y ciclo completo de exposiciones (alta con advertencia suave, bloqueo de 2ª foto en Gran Formato, edición y anulación sin renumerar), probados con `TestClient`.
  - **Depende de:** `[TASK-22, TASK-25, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-32, TASK-34, TASK-35, TASK-38]`
  - **Requisitos / Criterios:** `REQ-025`–`REQ-033` (`AC-025.1`–`AC-033.1`)
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/sessions.py tests/api/test_sessions_api.py && uv run pytest tests/api/test_sessions_api.py`

- [ ] **TASK-34 — Router REST de Revelado Casero y Temporizador (`/api/v1/developing`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/developing.py`, `tests/api/test_developing_api.py`
  - **Descripción:** Implementar cola de pendientes, creación de tanda (`Temporizador`/`Manual`), manejo de confirmación de proceso cruzado (`409`), controles del temporizador (`/timer/{start,pause,resume,advance,skip}`), consulta de sesión activa con `TimerSnapshot` y cierre atómico (`/complete`), probados con `TestClient`.
  - **Depende de:** `[TASK-22, TASK-26, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-32, TASK-33, TASK-35, TASK-38]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-041` (`AC-034.1`–`AC-041.1`)
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/developing.py tests/api/test_developing_api.py && uv run pytest tests/api/test_developing_api.py`

- [ ] **TASK-35 — Router REST de Respaldo y Restauración JSON (`/api/v1/backup`)**
  - **Archivos (`2`):** `src/camera_studio/api/routers/backup.py`, `tests/api/test_backup_api.py`
  - **Descripción:** Implementar descarga `.json` (`GET /api/v1/backup/export`), pre-validación sin efectos secundarios (`POST /api/v1/backup/validate`) y restauración atómica con `confirm=true` obligatorio (`POST /api/v1/backup/restore`), verificando rechazo seguro de respaldos corruptos con `TestClient`.
  - **Depende de:** `[TASK-27, TASK-28, TASK-29]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-38]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`–`AC-044.1`), `NFR-007`, `NFR-009`
  - **Verificación:** `uv run mypy src/camera_studio/api/routers/backup.py tests/api/test_backup_api.py && uv run pytest tests/api/test_backup_api.py`

---

## Capa 7: Interfaz Web Full-Stack SSR (`src/camera_studio/ui/` — Jinja2 + HTMX + `timer.js`)

- [x] **TASK-36 — Activos estáticos vendored locales (HTMX 2.x e ícono SVG)**
  - **Archivos (`2`):** `src/camera_studio/ui/static/js/htmx.min.js`, `src/camera_studio/ui/static/icon.svg`
  - **Descripción:** Incorporar localmente el script de HTMX 2.x (cero dependencias de CDN externas) y el ícono vectorial SVG de Camera Studio servidos desde `/static/`.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-02, TASK-03, TASK-04]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-008`
  - **Verificación:** `test -s src/camera_studio/ui/static/js/htmx.min.js && test -s src/camera_studio/ui/static/icon.svg`

- [ ] **TASK-37 — Motor de plantillas Jinja2 y script determinista del temporizador (`timer.js`)**
  - **Archivos (`2`):** `src/camera_studio/ui/template_engine.py`, `src/camera_studio/ui/static/js/timer.js`
  - **Descripción:** Configurar `Jinja2Templates`, filtros de formato (duración `MM:SS`, fecha local legible desde ISO UTC), helper `render_page(request, template, context, deps)` que inyecta `pending_dev_count` y `active_dev_session`; implementar `timer.js` con cálculo por *timestamps* (`INV-08`), refresco cada `200 ms` + `visibilitychange`, tonos sintetizados Web Audio API (`OscillatorNode`), `navigator.vibrate`, botón de silencio inmediato y `Screen Wake Lock API` con degradación segura.
  - **Depende de:** `[TASK-08, TASK-22]`
  - **Paralelizable con:** `[TASK-23, TASK-24, TASK-25, TASK-26, TASK-27, TASK-29]`
  - **Requisitos / Criterios:** `REQ-037`–`REQ-039` (`AC-037.2`, `AC-038.1`, `AC-039.1`), `NFR-001`, `NFR-003`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/template_engine.py && uv run ruff check src/camera_studio/ui/template_engine.py`

- [ ] **TASK-38 — `AppShell` responsive (`base.html`) y macros UI accesibles (`macros.html`)**
  - **Archivos (`2`):** `src/camera_studio/ui/templates/base.html`, `src/camera_studio/ui/templates/macros.html`
  - **Descripción:** Crear layout base `lang="es"` con sidebar de escritorio (`>= 1024 px`), barra de navegación inferior táctil para móvil (`360 px–1023 px`, `0 px` desbordamiento horizontal), carga exclusivamente local de `/static/css/app.css` y `/static/js/htmx.min.js`, badge de rollos pendientes y banner persistente de temporizador activo; definir macros reutilizables (`status_badge`, `error_banner`, `success_banner`, `empty_state`, `touch_button`).
  - **Depende de:** `[TASK-03, TASK-36, TASK-37]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35]`
  - **Requisitos / Criterios:** `REQ-025`, `REQ-039`, `NFR-001`, `NFR-004`, `NFR-008`
  - **Verificación:** `uv run python -c "from camera_studio.ui.template_engine import templates; templates.get_template('base.html'); templates.get_template('macros.html')"`

- [ ] **TASK-39 — Vista SSR de los 7 Catálogos Maestros y editor de fórmulas**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/catalogs_pages.py`, `src/camera_studio/ui/templates/catalogs.html`
  - **Descripción:** Implementar rutas HTML/HTMX y plantilla con pestañas para los 7 catálogos (búsqueda, filtro Activo/Archivado, creación, edición, archivo/reactivación sin borrado físico) y editor interactivo de pasos y parámetros de agitación estructurada para Fórmulas de Revelado.
  - **Depende de:** `[TASK-23, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-40, TASK-41, TASK-42, TASK-43, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-007` (`AC-002.1`–`AC-007.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/catalogs_pages.py && uv run ruff check src/camera_studio/ui/routers/catalogs_pages.py`

- [ ] **TASK-40 — Vista SSR de Inventario de Equipo Propio (Cuerpos, Lentes, Accesorios)**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/gear_pages.py`, `src/camera_studio/ui/templates/gear.html`
  - **Descripción:** Implementar rutas HTML/HTMX y plantilla para Cuerpos (campos condicionales montura vs. lente fijo y bloqueo visual de campos estructurales cuando están referenciados), Lentes y Accesorios (selección múltiple de cuerpos compatibles), con filtros y archivo/reactivación.
  - **Depende de:** `[TASK-22, TASK-24, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-41, TASK-42, TASK-43, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-013` (`AC-008.1`–`AC-013.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/gear_pages.py && uv run ruff check src/camera_studio/ui/routers/gear_pages.py`

- [ ] **TASK-41 — Vista SSR de Gestión de Kits con compatibilidad dinámica HTMX**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/kits_pages.py`, `src/camera_studio/ui/templates/kits.html`
  - **Descripción:** Implementar listado, filtros y formulario HTMX (`/kits/campos-equipo`) que filtra automáticamente lentes compatibles por montura del Cuerpo (ocultando lentes en cuerpos de lente fijo), permite designar lente por defecto + adicionales y filtra accesorios explícitamente compatibles (`INV-04`), mostrando mensajes claros ante bloqueos de edición.
  - **Depende de:** `[TASK-24, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-42, TASK-43, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-014`–`REQ-018` (`AC-014.1`–`AC-018.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/kits_pages.py && uv run ruff check src/camera_studio/ui/routers/kits_pages.py`

- [ ] **TASK-42 — Vista SSR de Inventario y Ciclo de Vida de Rollos y Placas**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/rolls_pages.py`, `src/camera_studio/ui/templates/rolls.html`
  - **Descripción:** Implementar alta de Rollos y Placas/Chasis mostrando el código autogenerado, búsqueda por código, filtros por estado/película/categoría/modalidad, archivo manual irreversible con motivo opcional y enlaces directos a la Sesión Fotográfica y de Revelado.
  - **Depende de:** `[TASK-22, TASK-25, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-43, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-024` (`AC-019.1`–`AC-024.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/rolls_pages.py && uv run ruff check src/camera_studio/ui/routers/rolls_pages.py`

- [ ] **TASK-43 — Vista Principal SSR de Sesiones Fotográficas e Inicio (con alta al vuelo)**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/sessions_pages.py`, `src/camera_studio/ui/templates/sessions.html`
  - **Descripción:** Implementar la ruta principal `GET /` (y `/sesiones`) mostrando `En curso` al inicio y `Finalizadas` descendentes, búsqueda/filtros HTMX, archivar/restaurar y formulario de inicio con alta al vuelo de Kit y Rollo/Placa, selección de formato de cuadro con sugerencia de exposiciones y flujo sin película para Kits digitales.
  - **Depende de:** `[TASK-22, TASK-24, TASK-25, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-42, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-018`, `REQ-019`, `REQ-025`–`REQ-028`, `REQ-033` (`AC-018.1`, `AC-025.1`–`AC-028.1`, `AC-033.1`)
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/sessions_pages.py && uv run ruff check src/camera_studio/ui/routers/sessions_pages.py`

- [ ] **TASK-44 — Vista SSR de Detalle de Sesión y Registro Rápido de Exposiciones**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/session_detail_pages.py`, `src/camera_studio/ui/templates/session_detail.html`
  - **Descripción:** Implementar bitácora de fotogramas, formulario rápido con lente por defecto preseleccionado y restringido al Kit, ISO heredado, campos técnicos opcionales, advertencia visual suave en rollos sobre capacidad, bloqueo en `1` exposición activa para Gran Formato, edición, anulación sin renumerar y botón de finalizar sesión.
  - **Depende de:** `[TASK-22, TASK-25, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-42, TASK-43, TASK-45, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-029`–`REQ-032` (`AC-029.1`–`AC-032.2`), `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/session_detail_pages.py && uv run ruff check src/camera_studio/ui/routers/session_detail_pages.py`

- [ ] **TASK-45 — Vista SSR de Revelado Casero (Cola, Historial y Configuración de Tanda)**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/developing_pages.py`, `src/camera_studio/ui/templates/developing.html`
  - **Descripción:** Implementar cola de rollos/placas en `Expuesto (Por revelar)`, historial de revelados completados y formulario de tanda (selección multi-formato, carga dinámica de pasos de la fórmula vía HTMX, advertencia confirmable de proceso cruzado y elección de modo `Temporizador` o `Manual`).
  - **Depende de:** `[TASK-22, TASK-26, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-42, TASK-43, TASK-44, TASK-46, TASK-47]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` (`AC-034.1`, `AC-035.1`, `AC-036.1`, `AC-036.2`, `AC-040.1`)
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/developing_pages.py && uv run ruff check src/camera_studio/ui/routers/developing_pages.py`

- [ ] **TASK-46 — Vista SSR del Temporizador Interactivo de Cuarto Oscuro**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/dev_timer_pages.py`, `src/camera_studio/ui/templates/dev_timer.html`
  - **Descripción:** Implementar pantalla de temporizador de alto contraste con controles `>= 44×44 px` (`Iniciar`, `Pausar`, `Reanudar`, `Siguiente paso`, `Saltar paso`, `Finalizar`), indicador visual de agitación (`Agitar ahora`/`Reposo`), botón de silencio inmediato, sincronización con `timer.js` (`data-*`) y guardado con notas de resultado que transiciona atómicamente los rollos a `Revelado`.
  - **Depende de:** `[TASK-08, TASK-22, TASK-26, TASK-29, TASK-37, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-42, TASK-43, TASK-44, TASK-45, TASK-47]`
  - **Requisitos / Criterios:** `REQ-037`–`REQ-039`, `REQ-041` (`AC-037.1`–`AC-039.1`, `AC-041.1`), `NFR-003`, `NFR-004`, `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/dev_timer_pages.py && uv run ruff check src/camera_studio/ui/routers/dev_timer_pages.py`

- [ ] **TASK-47 — Vista SSR de Respaldo y Restauración JSON**
  - **Archivos (`2`):** `src/camera_studio/ui/routers/backup_pages.py`, `src/camera_studio/ui/templates/backup.html`
  - **Descripción:** Implementar descarga `.json` (`/respaldo/exportar`), carga y pre-validación visual (`/respaldo/validar` mostrando errores detallados o resumen cuantitativo con token temporal en memoria) y confirmación/cancelación explícita (`/respaldo/restaurar`, `/respaldo/cancelar`) sin alterar SQLite hasta confirmar.
  - **Depende de:** `[TASK-27, TASK-29, TASK-38]`
  - **Paralelizable con:** `[TASK-39, TASK-40, TASK-41, TASK-42, TASK-43, TASK-44, TASK-45, TASK-46]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`–`AC-044.1`), `NFR-008`
  - **Verificación:** `uv run mypy src/camera_studio/ui/routers/backup_pages.py && uv run ruff check src/camera_studio/ui/routers/backup_pages.py`

---

## Capa 8: Integración Final y Verificación End-to-End

- [ ] **TASK-48 — Ensamblado de la aplicación FastAPI (`main.py`), cabeceras de seguridad y pruebas UI**
  - **Archivos (`2`):** `src/camera_studio/main.py`, `tests/ui/test_ui_routes.py`
  - **Descripción:** Implementar `create_app(settings=None)` con `lifespan` (inicialización SQLite + semilla idempotente `REQ-001` y cierre limpio), middleware de cabeceras de seguridad (`CSP`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), montaje de `/static`, registro de los `6` routers REST `/api/v1/*`, los `9` routers SSR y `GET /api/v1/health`. Verificar todas las vistas SSR, cabeceras de seguridad y ausencia total de URLs CDN en HTML mediante `tests/ui/test_ui_routes.py`.
  - **Depende de:** `[TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-39, TASK-40, TASK-41, TASK-42, TASK-43, TASK-44, TASK-45, TASK-46, TASK-47]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-025`, `REQ-039`, `NFR-001`, `NFR-006`, `NFR-008`
  - **Verificación:** `uv run mypy src tests && uv run pytest tests/ui/test_ui_routes.py`

- [ ] **TASK-49 — Prueba de integración End-to-End completa (API + UI + SQLite persistente)**
  - **Archivos (`1`):** `tests/test_e2e_flow.py`
  - **Descripción:** Verificar el ciclo de vida completo sobre un archivo SQLite real con reinicio de aplicación: arranque con precarga semilla idempotente, aterrizaje en `Sesiones` (`/`), alta de equipo/kit/rollo (`35-2026-001`) y placa (`4X5-2026-001`), inicio de sesión analógica y digital, registro/anulación de exposiciones, finalización, tanda de revelado con pausa/reinicio de servidor/recuperación de temporizador (`REQ-039`), cierre de revelado y exportación/restauración JSON completa.
  - **Depende de:** `[TASK-48]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-014`, `REQ-020`, `REQ-025`, `REQ-026`, `REQ-027`, `REQ-029`, `REQ-032`, `REQ-039`, `REQ-041`, `REQ-042`, `REQ-043`, `NFR-005`
  - **Verificación:** `uv run mypy src tests && uv run ruff check src tests && uv run pytest`
