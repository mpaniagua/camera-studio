# Camera Studio v1.0 — Reporte de Verificación y Auditoría QA (Fase 5 SDD)

- **Fecha de verificación:** `2026-12-30`
- **Rama auditada:** `feat/python-fastapi` (HEAD `f58f1d7` incluyendo `tests/test_sdd_5_verify.py`)
- **Stack / Entorno:** Python `3.14.4`, `uv`, `FastAPI 0.170.3`, `SQLAlchemy 2.1.10`, `Pydantic 2.14.4`, `Jinja2 3.1.6`, `pytest 9.2.0`, `mypy 2.5.0`, `ruff 0.17.8`
- **Fuentes de verdad:** `GEMINI.md`, `specs/02-requirements.md`, `specs/03-design.md`, `specs/04-tasks.md`
- **Estado del DAG (`specs/04-tasks.md`):** `49 / 49` tareas en `[x]` (`0` pendientes)
- **Suite de verificación 1:1:** `tests/test_sdd_5_verify.py` (`81` pruebas: `70` `AC-XXX.Y` + `9` `NFR-XXX` + `2` exclusiones/arquitectura)
- **Veredicto Final:** **APROBADO (con observación operativa: verificación visual en vivo con Chrome pendiente de habilitar depuración remota)**

---

## 1. Resumen Ejecutivo de Calidad

| Indicador | Resultado | Umbral / Requisito | Estado |
| :--- | :--- | :--- | :---: |
| **Tareas DAG (`specs/04-tasks.md`)** | `49 / 49` (`[x]`) | `100 %` completadas | **PASS** |
| **Tipado estático (`uv run mypy src tests`)** | `0` errores en `77` archivos | `strict = true`, `0` errores | **PASS** |
| **Linting (`uv run ruff check src tests`)** | `All checks passed!` (`0` errores) | `0` errores | **PASS** |
| **Suite global (`uv run pytest`)** | **`430 passed`**, `0 failed`, `1 warning`* (`14.80s`) | `100 %` pasando | **PASS** |
| **Suite 1:1 (`tests/test_sdd_5_verify.py`)** | **`81 / 81 passed`** (`8.28s`) | `70` AC + `9` NFR + `2` arqt. | **PASS** |
| **Aislamiento hexagonal / PEP 420** | `0` violaciones; solo `src/camera_studio/__init__.py` | `GEMINI.md §2.3` | **PASS** |
| **Prohibición de borrado físico (`INV-07`)** | `0` rutas `DELETE`, `0` `delete_record`/`remove_by_id` | `REQ-007`, `INV-07` | **PASS** |
| **Operación offline sin CDN (`NFR-001`)** | `0` URLs `http(s)://` externas (solo `xmlns` en `icon.svg`) | `0` llamadas externas | **PASS** |
| **Validación visual en navegador vivo** | Bloqueada por Chrome sin `DevToolsActivePort` (`ENOENT`) | `1280×800` y `360×800` | **PENDIENTE** |

*\*El único warning proviene de `fastapi/testclient.py` (`StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated; install httpx2 instead`).*

---

## 2. Auditoría Estática y Arquitectónica

1. **Pureza de `src/camera_studio/domain/`:** `0` imports de `fastapi`, `sqlalchemy`, `pydantic`, `jinja2`, `starlette` o `sqlite3`, y `0` llamadas a `datetime.now()`, `time.time()` o `uuid4()` (verificado por `test_hexagonal_layer_isolation_and_pep420` y `grep`).
2. **Aislamiento de `src/camera_studio/application/`:** `0` imports de `fastapi`, `pydantic`, `jinja2` o `sqlalchemy`.
3. **Convención PEP 420:** único `__init__.py` en `src/camera_studio/__init__.py`.
4. **Prohibición de borrado físico (`INV-07`):** `0` rutas `DELETE` registradas en FastAPI (`test_no_delete_routes_registered_anywhere`, `test_exclusions_exc_001_to_exc_007`) y `SqlAlchemyRepository` sin `delete_record` ni `remove_by_id` (`test_ac_007_1_no_physical_delete_in_catalogs`).
5. **Cero CDNs (`NFR-001`):** `0` URLs `http(s)://` en `.py`, `.html`, `.css`, `.js` y `.svg` dentro de `src/camera_studio/`, salvo el namespace XML estándar `http://www.w3.org/2000/svg` en `icon.svg` (`test_nfr_001_offline_zero_cdn`).

---

## 3. Matriz de Trazabilidad 1:1 — Criterios de Aceptación (`70 / 70 PASS`)

Todas las funciones listadas residen en [`tests/test_sdd_5_verify.py`](../tests/test_sdd_5_verify.py) y fueron ejecutadas en verde contra la aplicación ensamblada (`create_app`).

### Módulo 1: Catálogos Maestros (`12 / 12 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-001.1` | `test_ac_001_1_initial_seed_preload` | **PASS** |
| `AC-001.2` | `test_ac_001_2_seed_idempotent_after_restart` | **PASS** |
| `AC-002.1` | `test_ac_002_1_create_negative_format` | **PASS** |
| `AC-002.2` | `test_ac_002_2_format_prefix_change_keeps_old_codes` | **PASS** |
| `AC-003.1` | `test_ac_003_1_duplicate_catalog_name_rejected` | **PASS** |
| `AC-004.1` | `test_ac_004_1_create_film_stock` | **PASS** |
| `AC-004.2` | `test_ac_004_2_film_stock_rejects_zero_iso_and_digital` | **PASS** |
| `AC-005.1` | `test_ac_005_1_create_formula_with_agitation` | **PASS** |
| `AC-005.2` | `test_ac_005_2_formula_rejects_empty_or_zero_step` | **PASS** |
| `AC-006.1` | `test_ac_006_1_archive_catalog_hides_from_active_keeps_history` | **PASS** |
| `AC-006.2` | `test_ac_006_2_reactivate_catalog` | **PASS** |
| `AC-007.1` | `test_ac_007_1_no_physical_delete_in_catalogs` | **PASS** |

### Módulo 2: Inventario de Equipo Propio (`11 / 11 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-008.1` | `test_ac_008_1_create_interchangeable_body` | **PASS** |
| `AC-008.2` | `test_ac_008_2_reject_analog_body_with_digital_format` | **PASS** |
| `AC-009.1` | `test_ac_009_1_create_fixed_lens_body` | **PASS** |
| `AC-009.2` | `test_ac_009_2_interchangeable_body_requires_mount` | **PASS** |
| `AC-010.1` | `test_ac_010_1_block_structural_edit_on_used_body` | **PASS** |
| `AC-010.2` | `test_ac_010_2_allow_descriptive_edit_on_used_body` | **PASS** |
| `AC-010.3` | `test_ac_010_3_block_mount_change_on_used_lens` | **PASS** |
| `AC-011.1` | `test_ac_011_1_create_zoom_lens` | **PASS** |
| `AC-011.2` | `test_ac_011_2_reject_inverted_zoom_range` | **PASS** |
| `AC-012.1` | `test_ac_012_1_create_accessory_explicit_mn` | **PASS** |
| `AC-013.1` | `test_ac_013_1_archive_and_reactivate_lens` | **PASS** |

### Módulo 3: Gestión de Kits (`8 / 8 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-014.1` | `test_ac_014_1_create_valid_kit` | **PASS** |
| `AC-015.1` | `test_ac_015_1_reject_incompatible_mount_in_kit` | **PASS** |
| `AC-015.2` | `test_ac_015_2_reject_external_lens_on_fixed_body_kit` | **PASS** |
| `AC-015.3` | `test_ac_015_3_require_default_lens_for_interchangeable_kit` | **PASS** |
| `AC-016.1` | `test_ac_016_1_reject_incompatible_accessory_in_kit` | **PASS** |
| `AC-017.1` | `test_ac_017_1_block_kit_body_change_and_active_lens_removal` | **PASS** |
| `AC-017.2` | `test_ac_017_2_allow_adding_lens_to_kit_with_finished_session` | **PASS** |
| `AC-018.1` | `test_ac_018_1_on_the_fly_kit_creation_from_sessions` | **PASS** |

### Módulo 4: Rollos y Placas (`9 / 9 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-019.1` | `test_ac_019_1_create_35mm_roll_code` | **PASS** |
| `AC-019.2` | `test_ac_019_2_create_4x5_plate_forces_capacity_1` | **PASS** |
| `AC-020.1` | `test_ac_020_1_independent_sequences_no_reuse` | **PASS** |
| `AC-020.2` | `test_ac_020_2_sequence_rollover_999_to_1000` | **PASS** |
| `AC-021.1` | `test_ac_021_1_reject_invalid_roll_state_transition` | **PASS** |
| `AC-022.1` | `test_ac_022_1_reject_double_assignment_of_loaded_roll` | **PASS** |
| `AC-023.1` | `test_ac_023_1_archive_in_stock_roll_with_reason` | **PASS** |
| `AC-023.2` | `test_ac_023_2_archive_developed_roll_keeps_links` | **PASS** |
| `AC-024.1` | `test_ac_024_1_filter_rolls_by_code_and_status` | **PASS** |

### Módulo 5: Sesiones Fotográficas y Exposiciones (`16 / 16 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-025.1` | `test_ac_025_1_home_sessions_priority_ordering` | **PASS** |
| `AC-026.1` | `test_ac_026_1_start_analog_session_loads_roll` | **PASS** |
| `AC-026.2` | `test_ac_026_2_reject_incompatible_roll_format_in_session` | **PASS** |
| `AC-027.1` | `test_ac_027_1_digital_session_no_limit_not_in_developing` | **PASS** |
| `AC-027.2` | `test_ac_027_2_digital_session_rejects_film_roll` | **PASS** |
| `AC-028.1` | `test_ac_028_1_concurrent_analog_sessions_same_body` | **PASS** |
| `AC-029.1` | `test_ac_029_1_exposure_inherits_default_lens` | **PASS** |
| `AC-029.2` | `test_ac_029_2_fixed_lens_exposure_without_shutter_or_aperture` | **PASS** |
| `AC-030.1` | `test_ac_030_1_reject_lens_outside_kit` | **PASS** |
| `AC-030.2` | `test_ac_030_2_block_second_active_exposure_on_large_format` | **PASS** |
| `AC-030.3` | `test_ac_030_3_soft_warning_on_roll_over_capacity` | **PASS** |
| `AC-031.1` | `test_ac_031_1_annul_exposure_without_renumbering` | **PASS** |
| `AC-031.2` | `test_ac_031_2_replace_annulled_large_format_exposure` | **PASS** |
| `AC-032.1` | `test_ac_032_1_finish_session_moves_roll_to_exposed` | **PASS** |
| `AC-032.2` | `test_ac_032_2_finish_session_with_zero_exposures` | **PASS** |
| `AC-033.1` | `test_ac_033_1_archive_session_preserves_roll_status` | **PASS** |

### Módulo 6: Revelado Casero y Temporizador (`10 / 10 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-034.1` | `test_ac_034_1_pending_dev_queue_only_exposed_analog` | **PASS** |
| `AC-035.1` | `test_ac_035_1_multiformat_batch_creation` | **PASS** |
| `AC-036.1` | `test_ac_036_1_cross_process_requires_confirmation` | **PASS** |
| `AC-036.2` | `test_ac_036_2_reject_roll_in_active_dev_session` | **PASS** |
| `AC-037.1` | `test_ac_037_1_timer_pause_resume_excludes_paused_time` | **PASS** |
| `AC-037.2` | `test_ac_037_2_timer_background_suspension_accuracy` | **PASS** |
| `AC-038.1` | `test_ac_038_1_agitation_windows_and_mute_control` | **PASS** |
| `AC-039.1` | `test_ac_039_1_timer_recovery_after_reload` | **PASS** |
| `AC-040.1` | `test_ac_040_1_manual_developing_mode_completes_immediately` | **PASS** |
| `AC-041.1` | `test_ac_041_1_complete_timer_dev_transitions_all_rolls` | **PASS** |

### Módulo 7: Respaldo y Restauración JSON (`4 / 4 PASS`)
| Criterio | Función de Prueba 1:1 | Estado |
| :--- | :--- | :---: |
| `AC-042.1` | `test_ac_042_1_export_includes_archived_and_annulled` | **PASS** |
| `AC-043.1` | `test_ac_043_1_restore_replaces_atomically_and_keeps_sequences` | **PASS** |
| `AC-043.2` | `test_ac_043_2_cancel_restore_keeps_local_data` | **PASS** |
| `AC-044.1` | `test_ac_044_1_reject_corrupt_or_broken_backup_safely` | **PASS** |

---

## 4. Verificación de Requisitos No Funcionales (`9 / 9 PASS`)

| NFR | Requisito / Umbral | Métrica Real Medida | Prueba | Estado |
| :--- | :--- | :--- | :--- | :---: |
| **`NFR-001`** | Offline 100 %, `0` CDNs | `0` URLs externas (salvo `xmlns` SVG); activos locales `200` | `test_nfr_001_offline_zero_cdn` | **PASS** |
| **`NFR-002`** | `p95 <= 150 ms` (`1k` ses / `20k` exp / `500` rollos / `200` eq) | `sorted_sessions`: **`0.52 ms`**, `session_exposures`: **`0.83 ms`**, `filtered_rolls`: **`0.10 ms`**, `filtered_gear`: **`0.11 ms`**, `pending_dev`: **`0.20 ms`** *(carga fría SQLAlchemy Core previa `146.6 ms` en Wave 2)* | `test_nfr_002_local_performance_p95` | **PASS** |
| **`NFR-003`** | Deriva `<= 1,000 ms` tras `60 min`, refresco `<= 250 ms` | Deriva **`0 ms`** tras `3,600,000 ms`; `TICK_INTERVAL_MS = 200` en `timer.js` | `test_nfr_003_timer_precision_60min` | **PASS** |
| **`NFR-004`** | Responsive `360px`–`1920px+`, targets `>= 44×44 px` | `--touch-target: 44px`, `overflow-x: clip`, breakpoint `1024px`, `viewport` meta | `test_nfr_004_responsive_and_touch_targets` | **PASS** |
| **`NFR-005`** | Atomicidad `0` estados parciales | Rollback íntegro en DB y caché ante fallo FK en `commit_batch` y `replace_all_data` | `test_nfr_005_atomicity_rollback` | **PASS** |
| **`NFR-006`** | Privacidad local, sin auth ni telemetría | `4` cabeceras HTTP de seguridad exactas; `0` rutas `login`/`auth`/`telemetry`/`sync` | `test_nfr_006_privacy_local_headers` | **PASS** |
| **`NFR-007`** | Exportación/Importación JSON `<= 3,000 ms` (`1k` ses / `20k` exp) | Payload **`10.4 MB`** (`10,431,502` bytes): export **`72.0 ms`**, validate **`223.7 ms`**, restore **`594.7 ms`** (import total **`818.4 ms`**) | `test_nfr_007_backup_json_performance` | **PASS** |
| **`NFR-008`** | Español 100 %, contraste WCAG 2.1 AA | `lang="es"`, errores en español, contraste `#f3f4f6/#0f1115` `17.17:1`, `#b8c1cf/#171b22` `9.51:1`, `#0f1115/#f59e0b` `8.80:1`, `#fcd34d/#0b0d11` `13.49:1` | `test_nfr_008_spanish_and_wcag_aa` | **PASS** |
| **`NFR-009`** | Timestamps ISO 8601 UTC | Cumple `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$` en API y respaldo JSON | `test_nfr_009_iso_8601_utc_portability` | **PASS** |

---

## 5. Cumplimiento de Invariantes (`INV-01`–`INV-09`) y Exclusiones (`EXC-001`–`EXC-007`)

- **Invariantes (`9 / 9 PASS`):** `INV-01` (códigos inmutables y consecutivos preservados en restauración), `INV-02` (grafo acíclico de rollo `1:1`), `INV-03` (capacidad `1` activa en `Placa/Chasis`), `INV-04` (montura exacta y compatibilidad explícita en Kits), `INV-05` (lente restringido al Kit), `INV-06` (digital sin película ni revelado), `INV-07` (`0` borrados físicos), `INV-08` (temporizador por *timestamps* persistido en SQLite), `INV-09` (respaldo JSON atómico con validación integral).
- **Exclusiones (`7 / 7 PASS`):** `test_exclusions_exc_001_to_exc_007` confirma ausencia de nube/cuentas (`EXC-001`), lotes de química (`EXC-002`), subida de imágenes (`EXC-003`), fotómetro por cámara (`EXC-004`, `Permissions-Policy: camera=()`), precios/caducidad (`EXC-005`), GPS automático (`EXC-006`, `Permissions-Policy: geolocation=()`) y adaptadores de montura (`EXC-007`).

---

## 6. Incidencias Detectadas y Corregidas Durante la Auditoría

- **`0` defectos encontrados en `src/camera_studio/`.**
- **2 ajustes menores en los fixtures de `tests/test_sdd_5_verify.py`:**
  1. `test_ac_025_1_home_sessions_priority_ordering`: el título `"Fin"` coincidía con `<option value="Finalizada">` del filtro HTML; se sustituyó por títulos únicos (`Sesión-Activa-XYZ`, `Sesión-Terminada-ABC`, `Sesión-Oculta-ZZZ`).
  2. `test_nfr_007_backup_json_performance`: el dataset sintético asignaba sesiones digitales a un kit analógico; el validador `INV-06` lo rechazó correctamente y se actualizó el fixture con un cuerpo/kit digital dedicado.

---

## 7. Evidencia de Verificación Visual en Navegador (`/browser`)

- **Estado:** **PENDIENTE (bloqueo de entorno, no defecto de la aplicación).**
- **Causa exacta reportada por el subagente `browser`:**
  `Could not connect to Chrome. Cause: Could not find DevToolsActivePort for chrome at /home/marcelo-paniagua/.config/google-chrome/DevToolsActivePort (ENOENT: no such file or directory)`.
- **Validaciones SSR/CSS equivalentes ejecutadas por código (`PASS`):**
  - Las `16` vistas HTML completas responden `200`, declaran `lang="es"`, contienen `0` URLs externas y emiten las `4` cabeceras HTTP de seguridad (`tests/ui/test_ui_routes.py`, `24 passed`).
  - Los `4` activos locales (`/static/css/app.css`, `/static/js/htmx.min.js`, `/static/js/timer.js`, `/static/icon.svg`) responden `200` y no están vacíos.
  - Los parciales HTMX (`/sesiones/modal-inicio`, `/kits/campos-equipo`) responden `200` sin colisión de rutas.
- **Para completar la inspección visual manual o por `/browser`:**
  1. Abrir Google Chrome con depuración remota habilitada en `chrome://inspect/#remote-debugging`.
  2. Levantar el servidor local:
     ```bash
     uv run uvicorn camera_studio.main:create_app --factory --host 127.0.0.1 --port 8000 --workers 1
     ```
  3. Verificar visualmente `http://127.0.0.1:8000/` en escritorio (`1280×800`) y móvil (`360×800`).

---

## 8. Conclusión y Siguiente Paso

- **Veredicto Final:** **APROBADO** en verificación funcional, no funcional, arquitectónica y de invariantes (`430 / 430` pruebas en verde, `0` errores `mypy --strict`, `0` errores `ruff`, `70 / 70` criterios `AC-XXX.Y` verificados 1:1 y `9 / 9` `NFR-XXX` cumplidos con amplio margen).
- **Observación abierta:** ejecutar la pasada visual opcional con Chrome conectado cuando se habilite `chrome://inspect/#remote-debugging`.
