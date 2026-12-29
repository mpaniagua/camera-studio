# Camera Studio — DAG de Tareas Atómicas (Fase 3 SDD)

- **Proyecto:** Camera Studio v1.0 (MVP)
- **Fuentes de verdad:** `GEMINI.md`, `specs/02-requirements.md`, `specs/03-design.md`
- **Total de tareas:** `39` tareas atómicas (`TASK-01` a `TASK-39`)
- **Reglas del DAG:**
  - Orden estricto *bottom-up*: Scaffolding → Tipos/Errores/Semilla → Utilidades Puras → Dominio → Infraestructura → Aplicación/Store → Vistas UI → Integración App.
  - Cada `TASK-XX` modifica o crea **estrictamente 1 o 2 archivos** (propiedad disjunta habilitada para `/swarm`).
  - Leyenda de estado: `[ ]` Pendiente · `[~]` En progreso · `[x]` Completada y verificada.

---

## Mapa de Oleadas Paralelas Sugeridas (`/swarm`)

| Oleada | Tareas Disjuntas | Propósito |
| :--- | :--- | :--- |
| **Wave 0 (Base)** | `TASK-01` → (`TASK-02`, `TASK-04`) → (`TASK-03`, `TASK-05`, `TASK-06`, `TASK-16`, `TASK-17`) | Scaffolding, tipos congelados, errores, semilla y contratos de infraestructura |
| **Wave 1 (Dominio Puro A)** | `TASK-07`, `TASK-08`, `TASK-10`, `TASK-11`, `TASK-19` | Códigos de rollo, motor temporizador, reglas de equipo, reglas de kits y adaptadores de navegador |
| **Wave 2 (Dominio Puro B + DB)** | `TASK-09`, `TASK-12`, `TASK-18` | Reglas de catálogos, reglas de rollos/placas y repositorio IndexedDB |
| **Wave 3 (Dominio Puro C + DI)** | `TASK-13`, `TASK-14`, `TASK-15`, `TASK-20` | Reglas de sesiones/exposiciones, revelado, validador JSON y contenedor de dependencias |
| **Wave 4 (Casos de Uso + Selectores)** | `TASK-21`, `TASK-22`, `TASK-23`, `TASK-24`, `TASK-25`, `TASK-26` | Orquestación de todos los módulos y selectores derivados |
| **Wave 5 (Store + Shell UI)** | `TASK-27` → `TASK-28` | Store Zustand y primitivos/layout responsive |
| **Wave 6 (Vistas UI Paralelas)** | `TASK-29`, `TASK-30`, `TASK-31`, `TASK-32`, `TASK-33`, `TASK-34`, `TASK-35`, `TASK-36`, `TASK-37` | Todas las pantallas de los Módulos 1 a 7 (100 % disjuntas) |
| **Wave 7 (Integración Final)** | `TASK-38` → `TASK-39` | Ensamblado `App.tsx`/`main.tsx` y suite de integración end-to-end |

---

## Capa 0: Scaffolding y Configuración Base

- [x] **TASK-01 — Configuración inicial de dependencias y TypeScript estricto**
  - **Archivos (`2`):** `package.json`, `tsconfig.json`
  - **Descripción:** Configurar dependencias (`react`, `react-dom`, `zustand`, `lucide-react`) y devDependencies (`typescript`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `vite-plugin-pwa`, `vitest`, `fake-indexeddb`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/react`, `@types/react-dom`), scripts (`dev`, `build`, `typecheck`, `test`, `verify`) y `tsconfig.json` con `strict: true`, `noUncheckedIndexedAccess: true` y exclusión de `any`.
  - **Depende de:** `[]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-006`
  - **Verificación:** `npm install && npx tsc --noEmit`

- [x] **TASK-02 — Configuración Vite, Tailwind v4 y PWA offline**
  - **Archivos (`2`):** `vite.config.ts`, `index.html`
  - **Descripción:** Configurar Vite con React, Tailwind v4, Vitest (`environment: 'node'`, soporte `jsdom` por anotación) y `vite-plugin-pwa` (Workbox `generateSW`, precaché offline completo, manifest en español para Camera Studio); crear `index.html` con `lang="es"`, viewport móvil y metadatos PWA.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-04]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-03 — Tokens visuales WCAG AA, responsive y recurso de ícono PWA**
  - **Archivos (`2`):** `src/index.css`, `public/icon.svg`
  - **Descripción:** Definir estilos base con Tailwind v4, paleta de alto contraste (WCAG 2.1 AA >= 4.5:1), utilidades de targets táctiles (`>= 44×44 px`), prevención de desbordamiento horizontal en `360px` y el ícono vectorial SVG de Camera Studio para la PWA.
  - **Depende de:** `[TASK-02]`
  - **Paralelizable con:** `[TASK-05, TASK-06, TASK-16, TASK-17]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

---

## Capa 1: Tipos Congelados, Jerarquía de Errores y Datos Semilla (`src/domain/`)

- [x] **TASK-04 — Contratos TypeScript congelados del dominio**
  - **Archivos (`1`):** `src/domain/types.ts`
  - **Descripción:** Implementar exactamente todas las enumeraciones, entidades, DTOs de snapshot del temporizador, `CameraStudioDataset`, `BackupFile` y `AppMetaRecord` especificados en `specs/03-design.md §3`. Sin imports externos.
  - **Depende de:** `[TASK-01]`
  - **Paralelizable con:** `[TASK-02]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-044`, `NFR-009`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-05 — Jerarquía de errores de dominio y pruebas unitarias**
  - **Archivos (`2`):** `src/domain/errors.ts`, `src/domain/errors.test.ts`
  - **Descripción:** Implementar `DomainError` y todas las subclases congeladas (`ValidationError`, `DuplicateNameError`, `EntityNotFoundError`, `PhysicalDeleteForbiddenError`, `StructuralEditLockedError`, `KitCompatibilityError`, `InvalidStateTransitionError`, `RollAssignmentError`, `ExposureRuleError`, `CrossProcessConfirmationError`, `BackupValidationError`, `StorageTransactionError`) con mensajes en español y pruebas unitarias.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-03, TASK-06, TASK-16, TASK-17]`
  - **Requisitos / Criterios:** `REQ-007`, `REQ-010`, `REQ-016`, `REQ-021`, `REQ-036`, `REQ-044`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/errors.test.ts`

- [x] **TASK-06 — Datos semilla iniciales de catálogos maestros y pruebas**
  - **Archivos (`2`):** `src/domain/seedData.ts`, `src/domain/seedData.test.ts`
  - **Descripción:** Implementar `createEmptyDataset()` y `createSeedDataset(nowIso)` con todos los catálogos precargados de `specs/03-design.md §5.1` (Formatos 35mm/120/Gran Formato/Digital, Monturas, Tipos de Accesorios, Fabricantes, Procesos B&N/C-41/E-6/ECN-2, Películas y Fórmulas con pasos y agitación estructurada) y verificar integridad referencial en pruebas.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-03, TASK-05, TASK-16, TASK-17]`
  - **Requisitos / Criterios:** `REQ-001` (`AC-001.1`, `AC-001.2`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/seedData.test.ts`

---

## Capa 2: Utilidades Puras y Motores de Cálculo (`src/domain/`)

- [x] **TASK-07 — Generador determinista de códigos de Rollo/Placa (`INV-01`)**
  - **Archivos (`2`):** `src/domain/rollCode.ts`, `src/domain/rollCode.test.ts`
  - **Descripción:** Implementar `normalizeCodePrefix`, `buildSequenceKey`, `formatRollCode` y `allocateNextRollCode`, garantizando relleno a >= 3 dígitos (`001`…`999`, `1000`), secuencias independientes por `(PREFIJO, AÑO)` y no reutilización.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-08, TASK-10, TASK-11, TASK-19]`
  - **Requisitos / Criterios:** `REQ-002` (`AC-002.2`), `REQ-020` (`AC-019.1`, `AC-019.2`, `AC-020.1`, `AC-020.2`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/rollCode.test.ts`

- [x] **TASK-08 — Motor determinista del temporizador de revelado y agitación (`INV-08`)**
  - **Archivos (`2`):** `src/domain/timerEngine.ts`, `src/domain/timerEngine.test.ts`
  - **Descripción:** Implementar `computeAgitationStatus`, `computeTimerSnapshot`, `startDevTimer`, `pauseDevTimer`, `resumeDevTimer`, `advanceDevTimerStep` y `skipDevTimerStep` basados estrictamente en marcas temporales (`nowMs`) y acumulados, probando suspensión de 60 min y pausas múltiples con deriva `0 ms`.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-10, TASK-11, TASK-19]`
  - **Requisitos / Criterios:** `REQ-037` (`AC-037.1`, `AC-037.2`), `REQ-038` (`AC-038.1`), `REQ-039` (`AC-039.1`), `NFR-003`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/timerEngine.test.ts`

---

## Capa 3: Reglas de Dominio Puras (`src/domain/`)

- [x] **TASK-09 — Reglas puras de Catálogos Maestros**
  - **Archivos (`2`):** `src/domain/catalogRules.ts`, `src/domain/catalogRules.test.ts`
  - **Descripción:** Implementar validación, creación, edición, unicidad insensible a mayúsculas entre activos, archivo/reactivación y prohibición de borrado físico para los 7 catálogos maestros (Formatos, Monturas, Tipos de Accesorios, Fabricantes, Películas, Procesos y Fórmulas con pasos positivos).
  - **Depende de:** `[TASK-04, TASK-05, TASK-07]`
  - **Paralelizable con:** `[TASK-12, TASK-18]`
  - **Requisitos / Criterios:** `REQ-002`–`REQ-007` (`AC-002.1`, `AC-002.2`, `AC-003.1`, `AC-004.1`, `AC-004.2`, `AC-005.1`, `AC-005.2`, `AC-006.1`, `AC-006.2`, `AC-007.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/catalogRules.test.ts`

- [x] **TASK-10 — Reglas puras de Inventario de Equipo Propio (Cuerpos, Lentes, Accesorios)**
  - **Archivos (`2`):** `src/domain/gearRules.ts`, `src/domain/gearRules.test.ts`
  - **Descripción:** Implementar creación/edición de `CameraBody`, `Lens` y `Accessory`, coherencia tecnología-formato, condicional lente intercambiable vs. fijo, bloqueos estructurales cuando están referenciados en Kits/Sesiones/Exposiciones (`REQ-010`) y compatibilidad M:N explícita de accesorios.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-11, TASK-19]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-013` (`AC-008.1`, `AC-008.2`, `AC-009.1`, `AC-009.2`, `AC-010.1`, `AC-010.2`, `AC-010.3`, `AC-011.1`, `AC-011.2`, `AC-012.1`, `AC-013.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/gearRules.test.ts`

- [x] **TASK-11 — Reglas puras de Gestión y Validación Estricta de Kits (`INV-04`)**
  - **Archivos (`2`):** `src/domain/kitRules.ts`, `src/domain/kitRules.test.ts`
  - **Descripción:** Implementar `getKitLensIds`, `validateKitComposition`, `createKit` y `updateKit` haciendo cumplir coincidencia exacta de montura, prohibición de lentes externos en cuerpos de lente fijo, compatibilidad explícita de accesorios y protección contra cambio de cuerpo o retiro de lentes en uso en sesiones `En curso`.
  - **Depende de:** `[TASK-04, TASK-05]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-10, TASK-19]`
  - **Requisitos / Criterios:** `REQ-014`–`REQ-018` (`AC-014.1`, `AC-015.1`, `AC-015.2`, `AC-015.3`, `AC-016.1`, `AC-017.1`, `AC-017.2`, `AC-018.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/kitRules.test.ts`

- [x] **TASK-12 — Reglas puras de Rollos/Placas y Máquina de Estados (`INV-02`, `INV-03`)**
  - **Archivos (`2`):** `src/domain/filmRollRules.ts`, `src/domain/filmRollRules.test.ts`
  - **Descripción:** Implementar `isValidFilmRollTransition`, `assertValidFilmRollTransition`, `isRollCompatibleWithFrameFormat`, `createFilmRoll` (con asignación de código vía `rollCode.ts` y capacidad forzada `1` para `Placa/Chasis`) y `archiveFilmRoll` (irreversible desde `En Stock` o `Revelado`).
  - **Depende de:** `[TASK-04, TASK-05, TASK-07]`
  - **Paralelizable con:** `[TASK-09, TASK-18]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-024` (`AC-019.1`, `AC-019.2`, `AC-021.1`, `AC-022.1`, `AC-023.1`, `AC-023.2`, `AC-024.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/filmRollRules.test.ts`

- [x] **TASK-13 — Reglas puras de Sesiones Fotográficas y Exposiciones (`INV-03`, `INV-05`, `INV-06`)**
  - **Archivos (`2`):** `src/domain/sessionRules.ts`, `src/domain/sessionRules.test.ts`
  - **Descripción:** Implementar `startPhotoSession` (analógica 1:1 con transición a `Cargado` y digital sin película), `finishPhotoSession` (transición a `Expuesto (Por revelar)` incluso con 0 fotos), `setPhotoSessionArchiveState`, `createExposure` (lente del Kit, bloqueo de 2ª exposición activa en Gran Formato, advertencia suave en rollo), `updateExposure` y `annulExposure` sin renumeración.
  - **Depende de:** `[TASK-04, TASK-05, TASK-11, TASK-12]`
  - **Paralelizable con:** `[TASK-14, TASK-15, TASK-20]`
  - **Requisitos / Criterios:** `REQ-025`–`REQ-033` (`AC-026.1`, `AC-026.2`, `AC-027.1`, `AC-027.2`, `AC-028.1`, `AC-029.1`, `AC-029.2`, `AC-030.1`, `AC-030.2`, `AC-030.3`, `AC-031.1`, `AC-031.2`, `AC-032.1`, `AC-032.2`, `AC-033.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/sessionRules.test.ts`

- [x] **TASK-14 — Reglas puras de Sesiones de Revelado Casero**
  - **Archivos (`2`):** `src/domain/devSessionRules.ts`, `src/domain/devSessionRules.test.ts`
  - **Descripción:** Implementar `detectCrossProcessRolls`, `createDevSession` (modos `Temporizador` y `Manual`, mezcla de formatos, bloqueo de rollos ya en revelado activo y exigencia de confirmación en proceso cruzado) y `completeDevSession` (transición atómica de todos los rollos a `Revelado`).
  - **Depende de:** `[TASK-04, TASK-05, TASK-08, TASK-12]`
  - **Paralelizable con:** `[TASK-13, TASK-15, TASK-20]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` (`AC-035.1`, `AC-036.1`, `AC-036.2`, `AC-040.1`, `AC-041.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/devSessionRules.test.ts`

- [x] **TASK-15 — Serializador y Validador Integral de Respaldos JSON (`INV-09`)**
  - **Archivos (`2`):** `src/domain/backupValidator.ts`, `src/domain/backupValidator.test.ts`
  - **Descripción:** Implementar `createBackupFile`, `serializeBackupFile` y `parseAndValidateBackupJson` verificando esquema v1, sintaxis, unicidad de IDs/códigos, integridad referencial total e invariantes (`INV-01`, `INV-03`, `INV-04`, `INV-05`, `INV-06`, `NFR-009`).
  - **Depende de:** `[TASK-04, TASK-05, TASK-11, TASK-12]`
  - **Paralelizable con:** `[TASK-13, TASK-14, TASK-20]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`, `AC-043.1`, `AC-044.1`), `NFR-007`, `NFR-009`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/domain/backupValidator.test.ts`

---

## Capa 4: Infraestructura — Puertos, IndexedDB y Adaptadores (`src/infrastructure/`)

- [x] **TASK-16 — Interfaces de puertos hexagonales de infraestructura**
  - **Archivos (`1`):** `src/infrastructure/ports.ts`
  - **Descripción:** Declarar `StorageRepositoryPort` (sin operaciones de borrado físico individual), `WriteBatch`, `ClockPort`, `IdGeneratorPort`, `AudioAlertPort`, `FileTransferPort` y `WakeLockPort` exactamente según `specs/03-design.md §6.2`.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-03, TASK-05, TASK-06, TASK-17]`
  - **Requisitos / Criterios:** `REQ-007`, `REQ-038`, `REQ-042`, `REQ-043`, `NFR-005`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-17 — Definición de esquema IndexedDB (`17` objectStores e índices)**
  - **Archivos (`2`):** `src/infrastructure/db/schema.ts`, `src/infrastructure/db/schema.test.ts`
  - **Descripción:** Definir `DB_NAME`, `DB_VERSION`, `STORE_NAMES`, `ENTITY_STORE_NAMES` y `upgradeCameraStudioDb(db)` creando los `17` objectStores e índices (incluyendo `by_code` unique, `by_session_frame` unique compuesto y `by_compatible_body` `multiEntry`), verificados con `fake-indexeddb`.
  - **Depende de:** `[TASK-04]`
  - **Paralelizable con:** `[TASK-03, TASK-05, TASK-06, TASK-16]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-020`, `NFR-002`, `NFR-005`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/infrastructure/db/schema.test.ts`

- [x] **TASK-18 — Implementación atómica de `IndexedDbRepository`**
  - **Archivos (`2`):** `src/infrastructure/db/indexedDbRepository.ts`, `src/infrastructure/db/indexedDbRepository.test.ts`
  - **Descripción:** Implementar `IndexedDbRepository implements StorageRepositoryPort` con `ensureSeeded` idempotente, `loadDataset`, `commitBatch` (transacción `readwrite` multi-store atómica) y `replaceAllData` (reemplazo atómico de restauración JSON), validando atomicidad y no duplicación de semillas con `fake-indexeddb`.
  - **Depende de:** `[TASK-05, TASK-06, TASK-16, TASK-17]`
  - **Paralelizable con:** `[TASK-09, TASK-12]`
  - **Requisitos / Criterios:** `REQ-001` (`AC-001.1`, `AC-001.2`), `REQ-007` (`AC-007.1`), `REQ-043` (`AC-043.1`), `NFR-005`, `NFR-006`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/infrastructure/db/indexedDbRepository.test.ts`

- [x] **TASK-19 — Adaptadores de navegador (Clock, UUID, WebAudio, Vibrate, WakeLock, FileTransfer)**
  - **Archivos (`2`):** `src/infrastructure/browser/browserAdapters.ts`, `src/infrastructure/browser/browserAdapters.test.ts`
  - **Descripción:** Implementar `SystemClock`, `CryptoIdGenerator`, `WebAudioAlertAdapter` (tonos offline con Web Audio API + `navigator.vibrate` + mute instantáneo), `BrowserFileTransferAdapter` (descarga y lectura `.json`) y `BrowserWakeLockAdapter` con degradación segura cuando las APIs no existen.
  - **Depende de:** `[TASK-16]`
  - **Paralelizable con:** `[TASK-07, TASK-08, TASK-10, TASK-11]`
  - **Requisitos / Criterios:** `REQ-038` (`AC-038.1`), `REQ-042` (`AC-042.1`), `REQ-043`, `NFR-001`, `NFR-003`, `NFR-009`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/infrastructure/browser/browserAdapters.test.ts`

---

## Capa 5: Capa de Aplicación — Casos de Uso, Selectores y Store (`src/application/`)

- [x] **TASK-20 — Contenedor de dependencias de aplicación**
  - **Archivos (`1`):** `src/application/appServices.ts`
  - **Descripción:** Definir `AppDependencies` y `createBrowserDependencies()` ensamblando `IndexedDbRepository` y los adaptadores de navegador.
  - **Depende de:** `[TASK-16, TASK-18, TASK-19]`
  - **Paralelizable con:** `[TASK-13, TASK-14, TASK-15]`
  - **Requisitos / Criterios:** `NFR-001`, `NFR-006`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-21 — Casos de uso de Catálogos Maestros**
  - **Archivos (`2`):** `src/application/catalogUseCases.ts`, `src/application/catalogUseCases.test.ts`
  - **Descripción:** Orquestar creación, edición y archivo/reactivación de los 7 catálogos maestros validando con `catalogRules.ts` y persistiendo vía `StorageRepositoryPort.commitBatch`.
  - **Depende de:** `[TASK-09, TASK-16, TASK-20]`
  - **Paralelizable con:** `[TASK-22, TASK-23, TASK-24, TASK-25, TASK-26]`
  - **Requisitos / Criterios:** `REQ-002`–`REQ-007` (`AC-002.1`–`AC-007.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/catalogUseCases.test.ts`

- [x] **TASK-22 — Casos de uso de Equipo Propio y Kits**
  - **Archivos (`2`):** `src/application/gearUseCases.ts`, `src/application/gearUseCases.test.ts`
  - **Descripción:** Orquestar CRUD y archivo/reactivación de Cuerpos, Lentes, Accesorios y Kits (incluyendo creación al vuelo de Kits) invocando `gearRules.ts` y `kitRules.ts` con persistencia atómica.
  - **Depende de:** `[TASK-10, TASK-11, TASK-16, TASK-20]`
  - **Paralelizable con:** `[TASK-21, TASK-23, TASK-24, TASK-25, TASK-26]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-018` (`AC-008.1`–`AC-018.1`)
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/gearUseCases.test.ts`

- [x] **TASK-23 — Casos de uso de Rollos/Placas, Sesiones y Exposiciones**
  - **Archivos (`2`):** `src/application/sessionUseCases.ts`, `src/application/sessionUseCases.test.ts`
  - **Descripción:** Orquestar alta/archivo de Rollos y Placas, inicio/finalización/archivo de Sesiones Fotográficas (escribiendo atómicamente sesión + rollo en una sola transacción `commitBatch`) y alta/edición/anulación de Exposiciones.
  - **Depende de:** `[TASK-12, TASK-13, TASK-16, TASK-20]`
  - **Paralelizable con:** `[TASK-21, TASK-22, TASK-24, TASK-25, TASK-26]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-033` (`AC-019.1`–`AC-033.1`), `NFR-005`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/sessionUseCases.test.ts`

- [x] **TASK-24 — Casos de uso de Revelado Casero y Persistencia del Temporizador**
  - **Archivos (`2`):** `src/application/devSessionUseCases.ts`, `src/application/devSessionUseCases.test.ts`
  - **Descripción:** Orquestar creación de tandas (Temporizador y Manual), inicio/pausa/reanudación/avance/salto con persistencia inmediata del `timerState` en IndexedDB (`REQ-039`) y cierre atómico de revelado transicionando todos los rollos a `Revelado`.
  - **Depende de:** `[TASK-14, TASK-16, TASK-20]`
  - **Paralelizable con:** `[TASK-21, TASK-22, TASK-23, TASK-25, TASK-26]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-041` (`AC-034.1`–`AC-041.1`), `NFR-003`, `NFR-005`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/devSessionUseCases.test.ts`

- [x] **TASK-25 — Casos de uso de Respaldo y Restauración JSON**
  - **Archivos (`2`):** `src/application/backupUseCases.ts`, `src/application/backupUseCases.test.ts`
  - **Descripción:** Orquestar exportación JSON (`exportBackupUseCase`), pre-validación de archivo cargado sin alterar datos locales (`inspectBackupFileUseCase`) y restauración atómica confirmada (`restoreBackupUseCase`).
  - **Depende de:** `[TASK-15, TASK-16, TASK-20]`
  - **Paralelizable con:** `[TASK-21, TASK-22, TASK-23, TASK-24, TASK-26]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`, `AC-043.1`, `AC-043.2`, `AC-044.1`), `NFR-007`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/backupUseCases.test.ts`

- [x] **TASK-26 — Selectores derivados, búsqueda, filtros e índices en memoria**
  - **Archivos (`2`):** `src/application/selectors.ts`, `src/application/selectors.test.ts`
  - **Descripción:** Implementar selectores puros para ordenamiento prioritario de sesiones (`En curso` primero), búsqueda/filtrado de sesiones/rollos/equipo, cola de revelado (excluyendo sesiones digitales), detección de revelado activo y conteo de exposiciones activas, validando rendimiento `<= 150 ms` sobre escala objetivo (`NFR-002`).
  - **Depende de:** `[TASK-04, TASK-08, TASK-12]`
  - **Paralelizable con:** `[TASK-21, TASK-22, TASK-23, TASK-24, TASK-25]`
  - **Requisitos / Criterios:** `REQ-013`, `REQ-024`, `REQ-025` (`AC-025.1`), `REQ-034` (`AC-034.1`), `REQ-039`, `NFR-002`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/selectors.test.ts`

- [x] **TASK-27 — Store reactivo global (`Zustand`)**
  - **Archivos (`2`):** `src/application/store.ts`, `src/application/store.test.ts`
  - **Descripción:** Implementar `useCameraStudioStore` hidratando semillas e IndexedDB al inicializar, manteniendo `activeTab = 'sessions'` por defecto, recuperando cualquier sesión de revelado activa y exponiendo todas las acciones tipadas hacia los casos de uso.
  - **Depende de:** `[TASK-06, TASK-20, TASK-21, TASK-22, TASK-23, TASK-24, TASK-25, TASK-26]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-025`, `REQ-039`, `NFR-005`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/application/store.test.ts`

---

## Capa 6: Interfaz de Usuario Responsive (`src/ui/`)

- [x] **TASK-28 — Primitivos UI accesibles y `AppShell` responsive**
  - **Archivos (`2`):** `src/ui/components/Primitives.tsx`, `src/ui/components/AppShell.tsx`
  - **Descripción:** Crear componentes accesibles reutilizables (`Button`, `Modal`, `StatusBadge`, `ConfirmDialog`, `ErrorBanner`, `EmptyState`) y `AppShell` (sidebar escritorio `>= 1024px`, navegación móvil `>= 360px`, contador de rollos pendientes y banner persistente de temporizador activo).
  - **Depende de:** `[TASK-03, TASK-27]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-025`, `REQ-039`, `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-29 — Vista de Catálogos Maestros y Editor de Fórmulas**
  - **Archivos (`2`):** `src/ui/views/FormulaEditorModal.tsx`, `src/ui/views/CatalogsView.tsx`
  - **Descripción:** Implementar gestión con pestañas de los 7 catálogos maestros (búsqueda, filtro Activo/Archivado, creación, edición, archivo/reactivación sin borrado físico) y editor interactivo de pasos y pautas estructuradas de agitación para Fórmulas de Revelado.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-001`–`REQ-007` (`AC-002.1`–`AC-007.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-30 — Vista de Inventario de Equipo Propio (Cuerpos, Lentes, Accesorios)**
  - **Archivos (`1`):** `src/ui/views/GearView.tsx`
  - **Descripción:** Implementar gestión de Cuerpos (formulario condicional montura vs. lente fijo y bloqueo visual de campos estructurales cuando está en uso), Lentes y Accesorios (selector múltiple de cuerpos compatibles), con búsqueda, filtros y archivo/reactivación.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-008`–`REQ-013` (`AC-008.1`–`AC-013.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-31 — Vista de Gestión de Kits con validación estricta**
  - **Archivos (`1`):** `src/ui/views/KitsView.tsx`
  - **Descripción:** Implementar listado, filtros y formulario de Kits que filtra automáticamente lentes compatibles por montura del Cuerpo (deshabilitando lentes en cuerpos de lente fijo), selecciona lente por defecto + adicionales y filtra accesorios explícitamente compatibles, mostrando avisos claros ante bloqueos de edición.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-32, TASK-33, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-014`–`REQ-018` (`AC-014.1`–`AC-018.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-32 — Vista de Inventario y Ciclo de Vida de Rollos y Placas**
  - **Archivos (`1`):** `src/ui/views/FilmRollsView.tsx`
  - **Descripción:** Implementar alta de Rollos y Placas/Chasis (con código autogenerado visible), búsqueda por código, filtros por estado/película/categoría/modalidad, archivo manual con motivo opcional (`En Stock`/`Revelado`) y accesos directos a Sesión Fotográfica y Sesión de Revelado.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-33, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-019`–`REQ-024` (`AC-019.1`–`AC-024.1`), `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-33 — Vista Principal de Sesiones Fotográficas y Modal de Inicio (con alta al vuelo)**
  - **Archivos (`2`):** `src/ui/views/SessionStartModal.tsx`, `src/ui/views/SessionsView.tsx`
  - **Descripción:** Implementar la vista principal de Sesiones (`En curso` priorizadas, búsqueda, filtros, archivar/restaurar) y el modal de inicio con soporte de creación al vuelo de Kit y de Rollo/Placa, selección de formato de cuadro con sugerencia de exposiciones y flujo sin película para Kits digitales.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-32, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-018`, `REQ-019`, `REQ-025`–`REQ-028`, `REQ-033` (`AC-018.1`, `AC-025.1`–`AC-028.1`, `AC-033.1`)
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-34 — Vista de Detalle de Sesión y Registro Rápido de Exposiciones**
  - **Archivos (`2`):** `src/ui/views/ExposureFormModal.tsx`, `src/ui/views/SessionDetailView.tsx`
  - **Descripción:** Implementar bitácora de fotogramas de una sesión, formulario rápido (lente por defecto preseleccionado y restringido al Kit, ISO heredado, campos técnicos opcionales), advertencia suave al superar capacidad en rollo, bloqueo en 1 foto activa para placas de Gran Formato, edición, anulación no destructiva y botón de finalizar sesión.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-32, TASK-33, TASK-35, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-029`–`REQ-032` (`AC-029.1`–`AC-032.2`), `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-35 — Vista de Revelado Casero (Cola de Pendientes, Historial y Setup de Tanda)**
  - **Archivos (`2`):** `src/ui/views/DevSessionSetupModal.tsx`, `src/ui/views/DevelopingView.tsx`
  - **Descripción:** Implementar cola de rollos/placas en `Expuesto (Por revelar)`, historial de revelados completados y modal de configuración de tanda (selección múltiple multi-formato, fórmula/dilución/temp/push-pull/notas, edición de pasos, confirmación explícita de proceso cruzado y elección entre modo `Temporizador` o `Manual`).
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-36, TASK-37]`
  - **Requisitos / Criterios:** `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` (`AC-034.1`, `AC-035.1`, `AC-036.1`, `AC-036.2`, `AC-040.1`)
  - **Verificación:** `npx tsc --noEmit`

- [x] **TASK-36 — Vista del Temporizador Interactivo de Revelado y prueba de componente**
  - **Archivos (`2`):** `src/ui/views/DevTimerView.tsx`, `src/ui/views/DevTimerView.test.tsx`
  - **Descripción:** Implementar pantalla de temporizador de alto contraste (`>= 44×44 px`), refresco `<= 250 ms` + `visibilitychange` sincronizado a `computeTimerSnapshot`, indicador visual de agitación (`Agitar ahora` / `Reposo`), botón de silenciar alertas sonoras/hápticas, controles `Iniciar/Pausar/Reanudar/Siguiente/Saltar/Finalizar` y guardado con notas de resultado.
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-37]`
  - **Requisitos / Criterios:** `REQ-037`–`REQ-039`, `REQ-041` (`AC-037.1`, `AC-037.2`, `AC-038.1`, `AC-039.1`, `AC-041.1`), `NFR-003`, `NFR-004`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/ui/views/DevTimerView.test.tsx`

- [x] **TASK-37 — Vista de Respaldo y Restauración JSON y prueba de componente**
  - **Archivos (`2`):** `src/ui/views/BackupView.tsx`, `src/ui/views/BackupView.test.tsx`
  - **Descripción:** Implementar pantalla de exportación `.json` e importación con pre-validación visual (listado detallado de errores si falla; resumen cuantitativo de entidades + diálogo de confirmación explícita si es válido, preservando los datos si se cancela).
  - **Depende de:** `[TASK-27, TASK-28]`
  - **Paralelizable con:** `[TASK-29, TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-36]`
  - **Requisitos / Criterios:** `REQ-042`–`REQ-044` (`AC-042.1`, `AC-043.1`, `AC-043.2`, `AC-044.1`), `NFR-008`
  - **Verificación:** `npx tsc --noEmit && npx vitest run src/ui/views/BackupView.test.tsx`

---

## Capa 7: Integración Final de Aplicación (`src/`)

- [ ] **TASK-38 — Ensamblado raíz de la aplicación y registro PWA**
  - **Archivos (`2`):** `src/App.tsx`, `src/main.tsx`
  - **Descripción:** Conectar `useCameraStudioStore.initialize()`, enrutamiento por pestañas y vistas de detalle dentro de `AppShell` (aterrizando en `SessionsView`), manejo global de errores y registro del Service Worker PWA en `main.tsx`.
  - **Depende de:** `[TASK-28, TASK-29, TASK-30, TASK-31, TASK-32, TASK-33, TASK-34, TASK-35, TASK-36, TASK-37]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-025`, `REQ-039`, `NFR-001`, `NFR-008`
  - **Verificación:** `npx tsc --noEmit && npm run build`

- [ ] **TASK-39 — Prueba de integración end-to-end del flujo principal offline**
  - **Archivos (`1`):** `src/App.test.tsx`
  - **Descripción:** Verificar flujo completo sobre `fake-indexeddb`: arranque con precarga semilla idempotente, aterrizaje en `Sesiones`, creación de equipo/kit/rollo (`35-2026-001`), inicio de sesión analógica, registro de exposición, cierre de sesión, revelado y exportación/restauración JSON.
  - **Depende de:** `[TASK-38]`
  - **Paralelizable con:** `[]`
  - **Requisitos / Criterios:** `REQ-001`, `REQ-014`, `REQ-020`, `REQ-025`, `REQ-026`, `REQ-029`, `REQ-032`, `REQ-041`, `REQ-042`, `REQ-043`
  - **Verificación:** `npm run verify`
