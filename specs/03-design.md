# Camera Studio — Diseño Arquitectónico Congelado e Infraestructura (Fase 3 SDD)

- **Proyecto:** Camera Studio
- **Versión objetivo:** v1.0 (MVP)
- **Fuentes de verdad:** `GEMINI.md`, `specs/01-discovery.md`, `specs/02-requirements.md`
- **Estado:** Aprobado (Compuerta Humana Fase 3 superada)

---

## 1. Propuesta de Infraestructura y Stack Tecnológico

Camera Studio v1.0 es una aplicación **100 % offline-first, monousuario y sin backend** (`EXC-001`, `NFR-001`, `NFR-006`). La infraestructura propuesta prioriza: (a) cero dependencia de red tras la primera carga, (b) transacciones atómicas locales, (c) precisión determinista del temporizador en dispositivos móviles y (d) despliegue estático HTTPS mínimo para habilitar instalación como PWA en laptop y teléfono.

### 1.1 Stack de Aplicación y Herramientas de Desarrollo

| Capa / Rol | Tecnología Propuesta | Justificación Técnica y Trazabilidad | Alternativa Descartada |
| :--- | :--- | :--- | :--- |
| **Lenguaje** | TypeScript `5.7+` (`strict: true`, `noUncheckedIndexedAccess: true`) | Cumple `GEMINI.md §2.1`, elimina `any` implícitos y valida exhaustividad de máquinas de estado en tiempo de compilación. | JavaScript / TS laxo |
| **UI y Build** | React `19` + Vite `6` (`@vitejs/plugin-react`) | HMR rápido, bundle ESM ligero y excelente rendimiento con listas filtrables (`NFR-002`). | Next.js / SSR (innecesario sin backend) |
| **Estilos y Ergonomía** | Tailwind CSS `4` (`@tailwindcss/vite`) + `lucide-react` | Tokens de alto contraste inspirados en cuarto oscuro (WCAG 2.1 AA `>= 4.5:1`, `NFR-008`), layout responsive `360px–1920px+` y targets táctiles `min-h-11 min-w-11` (`44×44 px`, `NFR-004`). | Suites CSS pesadas con runtime JS |
| **PWA / Offline** | `vite-plugin-pwa` (Workbox `generateSW`, `registerType: 'autoUpdate'`) | Precachea el `100 %` del App Shell (HTML, JS, CSS, SVG, manifest) garantizando `0` llamadas de red en operación offline (`NFR-001`). | Service Worker manual frágil |
| **Persistencia Local** | **IndexedDB nativo** encapsulado en `IndexedDbRepository` (cero dependencias runtime) | Control explícito de transacciones `readwrite` multi-store atómicas (`NFR-005`, `INV-02`, `INV-09`), índices compuestos y soporte nativo de `fake-indexeddb` en pruebas. | `localStorage` (sin atomicidad y límite ~5 MB); Dexie (abstracción innecesaria) |
| **Estado Reactivo** | `zustand` `5` | Store mínimo (~1 KB), selectores granulares sin re-renders masivos sobre `20,000` exposiciones (`NFR-002`) y desacoplamiento total respecto al árbol DOM. | Redux Toolkit (boilerplate excesivo); React Context puro (re-renders en cascada) |
| **Alertas Cuarto Oscuro** | **Web Audio API** (`OscillatorNode`) + `navigator.vibrate` + **Screen Wake Lock API** (opcional con degradación elegante) | Tonos de agitación y fin de paso sintetizados `100 %` offline sin archivos MP3 (`REQ-038`); Wake Lock ayuda en móvil mientras `INV-08` garantiza exactitud aun si la pantalla se bloquea. | Archivos MP3 externos |
| **Pruebas y Calidad** | `vitest` + `fake-indexeddb` + `@testing-library/react` + `@testing-library/user-event` + `jsdom` | Ejecución veloz en Node sin navegador para `src/domain/`, `src/infrastructure/` y `src/application/`, más pruebas de UI críticas. | Jest (fricción con ESM/Vite) |

### 1.2 Infraestructura de Despliegue y Distribución (Zero-Backend Static PWA)

Dado que el MVP prohíbe servidores backend, base de datos remota y sincronización en la nube (`EXC-001`, `NFR-006`), la única infraestructura externa requerida es un **alojamiento estático sobre HTTPS** (obligatorio para que los navegadores registren el Service Worker e instalen la PWA en iOS/Android/Desktop):

1. **Opción Recomendada — Cloudflare Pages (Static Assets):**
   - Despliegue automático desde Git (`npm run build` → `dist/`), HTTPS gestionado, red edge global, costo \$0 para uso personal y soporte nativo de `_headers` para políticas estrictas de seguridad.
2. **Alternativas Equivalentes:**
   - **GitHub Pages** o **Vercel (Static Export):** misma arquitectura de artefactos estáticos sin funciones serverless.
   - **Autoalojamiento LAN (Caddy / Nginx + HTTPS local):** viable si el usuario desea privacidad absoluta en red doméstica.
3. **Cabeceras de Seguridad Recomendadas (`NFR-006`):**
   - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self';`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy: geolocation=(), camera=(), microphone=()` (refuerza a nivel navegador `EXC-004` y `EXC-006`).

### 1.3 Estrategia de Rendimiento y Memoria (`NFR-002`, `NFR-007`)

- **Escala objetivo:** `1,000` sesiones, `20,000` exposiciones, `500` rollos/placas y `200` artículos de equipo (~5–8 MB en memoria RAM).
- **Patrón Write-Through Hidratado:** Al arrancar la app, `IndexedDbRepository.loadDataset()` hidrata el estado completo en `useCameraStudioStore` en una única transacción `readonly` multi-store. Toda consulta, búsqueda y filtrado corre en memoria mediante selectores puros con índices derivados (`Map<EntityId, ...>` y agrupación `exposuresBySessionId`), logrando latencias `p95 < 15 ms` (`<< 150 ms` de `NFR-002`).
- **Escritura Atómica Primero (Sin Estado Optimista Corruptible):** Toda mutación valida primero con funciones puras de `src/domain/`, ejecuta la transacción `readwrite` atómica en IndexedDB (todas las escrituras emitidas sincrónicamente en el mismo turno del bucle de eventos para evitar *auto-commit* prematuro de IDB) y solo tras `tx.oncomplete` actualiza el store en memoria.

---

## 2. Arquitectura Hexagonal y Mapa de Dependencias

```mermaid
flowchart TB
  subgraph UI["src/ui/ (Presentación React)"]
    App["App.tsx + AppShell.tsx"]
    Views["Views & Modals (Sessions, Developing, Timer, Rolls, Kits, Gear, Catalogs, Backup)"]
  end

  subgraph APP["src/application/ (Estado Reactivo y Casos de Uso)"]
    Store["store.ts (Zustand) + selectors.ts"]
    UseCases["catalogUseCases / gearUseCases / sessionUseCases / devSessionUseCases / backupUseCases"]
    Services["appServices.ts (DI Container)"]
  end

  subgraph DOMAIN["src/domain/ (100% TypeScript Puro)"]
    TypesErrors["types.ts / errors.ts / seedData.ts"]
    Rules["rollCode / timerEngine / catalogRules / gearRules / kitRules / filmRollRules / sessionRules / devSessionRules / backupValidator"]
  end

  subgraph INFRA["src/infrastructure/ (Puertos y Adaptadores)"]
    Ports["ports.ts (Interfaces de Puertos)"]
    IDB["db/schema.ts + db/indexedDbRepository.ts"]
    Browser["browser/browserAdapters.ts (Clock, UUID, WebAudio, Vibrate, WakeLock, FileTransfer)"]
  end

  UI --> APP
  APP --> DOMAIN
  APP --> Ports
  Services --> IDB
  Services --> Browser
  IDB --> Ports
  IDB --> TypesErrors
  Browser --> Ports
```

### Reglas Estrictas de Aislamiento
1. **`src/domain/`:** Prohibido importar `react`, `react-dom`, `zustand`, `src/application/`, `src/infrastructure/`, `src/ui/` o acceder a `window`, `document`, `indexedDB`, `localStorage`, `navigator`, `fetch` o `Date.now()` directo (el tiempo y los IDs siempre se inyectan como parámetros puros).
2. **`src/infrastructure/`:** Solo importa tipos/errores/semilla desde `src/domain/`. Encapsula toda interacción con `indexedDB`, `AudioContext`, `navigator`, `Blob`/`File`, `crypto.randomUUID()` y `Date`.
3. **`src/application/`:** Importa `src/domain/` y los puertos de `src/infrastructure/ports.ts` (más `appServices.ts` para ensamblar adaptadores por defecto). No contiene JSX ni importa `src/ui/`.
4. **`src/ui/`:** Solo importa hooks/acciones/selectores de `src/application/` y tipos de `src/domain/types.ts`. Prohibido invocar `indexedDB` o duplicar reglas de negocio.

---

## 3. Contratos TypeScript Congelados (`src/domain/types.ts`)

> **Contrato Congelado:** Todo agente en Fase 4 DEBE respetar exactamente estos nombres de tipos, interfaces, propiedades y valores literales.

```typescript
// src/domain/types.ts

export type EntityId = string;

/** Timestamp ISO 8601 UTC (ej. "2026-12-28T20:10:22.000Z") @see NFR-009 */
export type IsoTimestamp = string;

// ============================================================================
// Enumeraciones Oficiales de Dominio (specs/02-requirements.md §1.4)
// ============================================================================

export type RecordStatus = 'Activo' | 'Archivado';

export type AnalogFormatCategory = '35mm' | 'Formato Medio 120' | 'Gran Formato';
export type FormatCategory = AnalogFormatCategory | 'Digital';

export type BodyTechnology = 'Analógica' | 'Digital';

export type CameraType =
  | 'SLR'
  | 'TLR'
  | 'Rangefinder'
  | 'Point & Shoot'
  | 'DSLR'
  | 'Mirrorless'
  | 'Gran Formato'
  | 'Otra';

export type FocusType = 'MF' | 'AF';

export type FilmModality = 'Rollo' | 'Placa/Chasis';

export type FilmRollStatus =
  | 'En Stock'
  | 'Cargado'
  | 'Expuesto (Por revelar)'
  | 'Revelado'
  | 'Archivado';

export type SessionStatus = 'En curso' | 'Finalizada' | 'Archivada';

export type ExposureStatus = 'Activa' | 'Anulada';

export type DevSessionStatus = 'En curso' | 'Pausada' | 'Completada';

export type DevStepStatus = 'Pendiente' | 'En curso' | 'Completado' | 'Saltado';

export type DevRecordMode = 'Temporizador' | 'Manual';

export type SupplierCategory =
  | 'Equipo'
  | 'Película'
  | 'Química'
  | 'Laboratorio'
  | 'Servicio / Reparación'
  | 'Otro';

// ============================================================================
// Módulo 1: Catálogos Maestros
// ============================================================================

export interface NegativeFormat {
  readonly id: EntityId;
  readonly name: string;
  readonly category: FormatCategory;
  /** Obligatorio (mayúsculas alfanuméricas) en formatos analógicos; null en Digital */
  readonly codePrefix: string | null;
  readonly dimensions: string;
  /** Estrictamente 1 en Gran Formato; positivo o null en 35mm/120; null en Digital */
  readonly standardCapacity: number | null;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface LensMount {
  readonly id: EntityId;
  readonly name: string;
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface AccessoryType {
  readonly id: EntityId;
  readonly name: string;
  readonly description: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface FilmManufacturer {
  readonly id: EntityId;
  readonly name: string;
  readonly countryOrNotes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface FilmStock {
  readonly id: EntityId;
  readonly name: string;
  readonly manufacturerId: EntityId;
  /** Entero positivo > 0 */
  readonly nominalIso: number;
  readonly recommendedProcessId: EntityId;
  /** Lista no vacía y sin duplicados de categorías analógicas */
  readonly availableCategories: readonly AnalogFormatCategory[];
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface DevProcess {
  readonly id: EntityId;
  readonly name: string;
  readonly description: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface AgitationConfig {
  /** Segundos de agitación continua inicial (>= 0) */
  readonly initialSeconds: number;
  /** Intervalo recurrente en segundos (0 si no hay agitación periódica) */
  readonly intervalSeconds: number;
  /** Duración de cada ciclo recurrente en segundos (0 si intervalSeconds === 0; <= intervalSeconds) */
  readonly durationSeconds: number;
}

export interface FormulaStep {
  readonly id: EntityId;
  /** Posición 1-based estrictamente creciente */
  readonly order: number;
  readonly name: string;
  /** Entero positivo > 0 en segundos */
  readonly durationSeconds: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

export interface DevFormula {
  readonly id: EntityId;
  readonly name: string;
  readonly processId: EntityId;
  readonly preparationNotes: string;
  readonly baseDilution: string;
  readonly targetTempC: number;
  /** Al menos 1 paso obligatorio */
  readonly steps: readonly FormulaStep[];
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface Supplier {
  readonly id: EntityId;
  readonly name: string;
  /** Lista opcional (0 o más, sin duplicados) de categorías del proveedor */
  readonly categories: readonly SupplierCategory[];
  readonly contactInfo: string;
  readonly address: string;
  readonly website: string;
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

// ============================================================================
// Módulo 2: Inventario de Equipo Propio
// ============================================================================

export interface FixedLensSpec {
  readonly focalLengthMm: number;
  readonly maxAperture: number;
}

export interface CameraBody {
  readonly id: EntityId;
  readonly brand: string;
  readonly model: string;
  readonly nickname: string;
  readonly serialNumber: string;
  readonly cameraType: CameraType;
  readonly technology: BodyTechnology;
  /** Al menos 1 formato coherente con technology */
  readonly compatibleFormatIds: readonly EntityId[];
  readonly interchangeableLens: boolean;
  /** Obligatoria si interchangeableLens === true; null si false */
  readonly mountId: EntityId | null;
  /** Obligatorio si interchangeableLens === false; null si true */
  readonly fixedLens: FixedLensSpec | null;
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface Lens {
  readonly id: EntityId;
  readonly brand: string;
  readonly model: string;
  readonly focalLengthMinMm: number;
  readonly focalLengthMaxMm: number;
  readonly maxAperture: number;
  readonly minAperture: number | null;
  readonly mountId: EntityId;
  readonly focusType: FocusType;
  readonly filterDiameterMm: number | null;
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface Accessory {
  readonly id: EntityId;
  readonly name: string;
  readonly accessoryTypeId: EntityId;
  /** Lista explícita M:N de cuerpos compatibles (vacía = sin compatibilidad con ningún cuerpo) */
  readonly compatibleBodyIds: readonly EntityId[];
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

// ============================================================================
// Módulo 3: Kits
// ============================================================================

export interface Kit {
  readonly id: EntityId;
  readonly name: string;
  readonly bodyId: EntityId;
  /** Obligatorio si el cuerpo acepta lentes intercambiables; null si es de lente fijo */
  readonly defaultLensId: EntityId | null;
  /** Vacío si lente fijo; sin duplicados ni defaultLensId; misma montura que bodyId */
  readonly additionalLensIds: readonly EntityId[];
  /** Todos deben incluir bodyId en accessory.compatibleBodyIds */
  readonly accessoryIds: readonly EntityId[];
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

// ============================================================================
// Módulo 4: Rollos / Placas y Secuencias de Código (INV-01, INV-02, INV-03)
// ============================================================================

export interface CodeSequence {
  /** Clave determinista "${prefix}:${year}" (ej. "35:2026", "4X5:2026") */
  readonly key: string;
  readonly prefix: string;
  readonly year: number;
  readonly lastNumber: number;
}

export interface FilmRoll {
  readonly id: EntityId;
  /** Código inmutable "{PREFIJO}-{AÑO}-{NNN}" */
  readonly code: string;
  readonly filmStockId: EntityId;
  /** Formato analógico base seleccionado en el alta */
  readonly formatId: EntityId;
  readonly formatCategory: AnalogFormatCategory;
  readonly modality: FilmModality;
  /** Estrictamente 1 si modality === 'Placa/Chasis'; positivo si 'Rollo' */
  readonly expectedExposures: number;
  readonly plannedEffectiveIso: number;
  readonly holderLabel: string;
  readonly status: FilmRollStatus;
  /** Vínculo 1:1 con Sesión Analógica; null mientras En Stock o archivado desde En Stock */
  readonly sessionId: EntityId | null;
  /** Vínculo a la Sesión de Revelado activa o completada */
  readonly devSessionId: EntityId | null;
  readonly archiveReason: string;
  readonly notes: string;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

// ============================================================================
// Módulo 5: Sesiones Fotográficas y Exposiciones
// ============================================================================

export interface PhotoSession {
  readonly id: EntityId;
  readonly title: string;
  readonly type: BodyTechnology;
  readonly kitId: EntityId;
  readonly bodyId: EntityId;
  /** Obligatorio 1:1 en Analógica; estrictamente null en Digital (INV-06) */
  readonly filmRollId: EntityId | null;
  /** Formato de cuadro elegido del cuerpo (obligatorio en Analógica; opcional en Digital) */
  readonly frameFormatId: EntityId | null;
  readonly location: string;
  readonly notes: string;
  readonly status: SessionStatus;
  readonly startedAt: IsoTimestamp;
  readonly finishedAt: IsoTimestamp | null;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface Exposure {
  readonly id: EntityId;
  readonly sessionId: EntityId;
  /** Entero 1-based estrictamente creciente dentro de la sesión; jamás se renumera */
  readonly frameNumber: number;
  readonly takenAt: IsoTimestamp;
  /** Lente perteneciente al Kit si el cuerpo es intercambiable; null si el cuerpo es de lente fijo */
  readonly lensId: EntityId | null;
  readonly effectiveIso: number;
  readonly shutterSpeed: string;
  readonly aperture: string;
  readonly exposureCompensation: string;
  readonly filter: string;
  readonly notes: string;
  readonly status: ExposureStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

// ============================================================================
// Módulo 6: Revelado Casero y Temporizador Determinista (INV-08)
// ============================================================================

export interface DevSessionStep {
  readonly id: EntityId;
  readonly order: number;
  readonly name: string;
  readonly plannedDurationSeconds: number;
  /** Duración real ejecutada en milisegundos (>= 0) */
  readonly actualDurationMs: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
  readonly status: DevStepStatus;
}

export interface DevTimerState {
  readonly activeStepIndex: number;
  /** Timestamp epoch ms donde inició el segmento en ejecución; null si está pausado */
  readonly segmentStartedAtMs: number | null;
  /** Milisegundos acumulados en el paso activo antes del segmento actual */
  readonly accumulatedBeforeSegmentMs: number;
  readonly lastUpdatedAtMs: number;
}

export interface DevSession {
  readonly id: EntityId;
  readonly mode: DevRecordMode;
  readonly status: DevSessionStatus;
  /** 1 o más rollos/placas en la tanda */
  readonly filmRollIds: readonly EntityId[];
  readonly processId: EntityId;
  readonly formulaId: EntityId;
  readonly dilution: string;
  readonly actualTempC: number;
  readonly pushPullStops: number;
  readonly chemistryPrepNotes: string;
  readonly crossProcessConfirmed: boolean;
  readonly steps: readonly DevSessionStep[];
  /** No nulo mientras mode === 'Temporizador' y status !== 'Completada' */
  readonly timerState: DevTimerState | null;
  readonly resultNotes: string;
  readonly startedAt: IsoTimestamp;
  readonly completedAt: IsoTimestamp | null;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export type AgitationPhase = 'initial' | 'recurring' | 'rest' | 'none';

export interface AgitationStatus {
  readonly isAgitating: boolean;
  readonly phase: AgitationPhase;
  /** Segundos hasta el próximo cambio de fase (inicio o fin de agitación); null si no aplica */
  readonly secondsUntilNextTransition: number | null;
}

export interface TimerSnapshot {
  readonly activeStepIndex: number;
  readonly stepName: string;
  readonly plannedDurationMs: number;
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly isStepOvertime: boolean;
  readonly isRunning: boolean;
  readonly agitation: AgitationStatus;
}

// ============================================================================
// Módulo 7: Dataset Completo y Respaldo JSON (INV-09)
// ============================================================================

export const BACKUP_SCHEMA_VERSION = 2 as const;

export interface CameraStudioDataset {
  readonly negativeFormats: readonly NegativeFormat[];
  readonly lensMounts: readonly LensMount[];
  readonly accessoryTypes: readonly AccessoryType[];
  readonly filmManufacturers: readonly FilmManufacturer[];
  readonly filmStocks: readonly FilmStock[];
  readonly devProcesses: readonly DevProcess[];
  readonly devFormulas: readonly DevFormula[];
  readonly suppliers: readonly Supplier[];
  readonly cameraBodies: readonly CameraBody[];
  readonly lenses: readonly Lens[];
  readonly accessories: readonly Accessory[];
  readonly kits: readonly Kit[];
  readonly codeSequences: readonly CodeSequence[];
  readonly filmRolls: readonly FilmRoll[];
  readonly photoSessions: readonly PhotoSession[];
  readonly exposures: readonly Exposure[];
  readonly devSessions: readonly DevSession[];
}

export interface BackupFile {
  readonly schemaVersion: number;
  readonly appName: 'Camera Studio';
  readonly exportedAt: IsoTimestamp;
  readonly data: CameraStudioDataset;
}

export type DatasetEntityKey = keyof CameraStudioDataset;

export interface BackupValidationSummary {
  readonly schemaVersion: number;
  readonly exportedAt: IsoTimestamp;
  readonly counts: Readonly<Record<DatasetEntityKey, number>>;
  readonly totalRecords: number;
}

export interface BackupValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly summary: BackupValidationSummary | null;
  readonly backup: BackupFile | null;
}

export interface AppMetaRecord {
  readonly key: 'seedInitialized';
  readonly value: boolean;
  readonly initializedAt: IsoTimestamp;
}
```

---

## 4. Jerarquía de Errores de Dominio (`src/domain/errors.ts`)

Todos los errores extienden `DomainError` con un código discriminado `DomainErrorCode`, mensaje en español listo para UI y metadatos estructurados opcionales.

```typescript
// src/domain/errors.ts

export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'DUPLICATE_NAME'
  | 'NOT_FOUND'
  | 'PHYSICAL_DELETE_FORBIDDEN'
  | 'STRUCTURAL_EDIT_LOCKED'
  | 'KIT_COMPATIBILITY_ERROR'
  | 'INVALID_STATE_TRANSITION'
  | 'ROLL_ALREADY_ASSIGNED'
  | 'EXPOSURE_LIMIT_EXCEEDED'
  | 'LENS_NOT_IN_KIT'
  | 'DIGITAL_FILM_FORBIDDEN'
  | 'CROSS_PROCESS_CONFIRMATION_REQUIRED'
  | 'ROLL_IN_ACTIVE_DEV_SESSION'
  | 'INVALID_BACKUP_FILE'
  | 'STORAGE_TRANSACTION_ERROR';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: DomainErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  );
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>);
}

export class DuplicateNameError extends DomainError {
  constructor(catalogName: string, duplicateValue: string);
}

export class EntityNotFoundError extends DomainError {
  constructor(entityName: string, id: string);
}

export class PhysicalDeleteForbiddenError extends DomainError {
  constructor(entityName: string);
}

export class StructuralEditLockedError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>);
}

export class KitCompatibilityError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>);
}

export class InvalidStateTransitionError extends DomainError {
  constructor(fromState: string, toState: string, reason?: string);
}

export class RollAssignmentError extends DomainError {
  constructor(
    code: 'ROLL_ALREADY_ASSIGNED' | 'ROLL_IN_ACTIVE_DEV_SESSION' | 'DIGITAL_FILM_FORBIDDEN',
    message: string,
    details?: Readonly<Record<string, unknown>>,
  );
}

export class ExposureRuleError extends DomainError {
  constructor(
    code: 'EXPOSURE_LIMIT_EXCEEDED' | 'LENS_NOT_IN_KIT',
    message: string,
    details?: Readonly<Record<string, unknown>>,
  );
}

export class CrossProcessConfirmationError extends DomainError {
  readonly mismatchedRollCodes: readonly string[];
  constructor(mismatchedRollCodes: readonly string[], targetProcessName: string);
}

export class BackupValidationError extends DomainError {
  readonly validationErrors: readonly string[];
  constructor(validationErrors: readonly string[]);
}

export class StorageTransactionError extends DomainError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>);
}
```

---

## 5. Contratos de Funciones Puras de Dominio (`src/domain/`)

### 5.1 Datos Semilla (`src/domain/seedData.ts`) — `REQ-001`
- `export function createEmptyDataset(): CameraStudioDataset`
- `export function createSeedDataset(nowIso: IsoTimestamp): CameraStudioDataset`
  - Incluye IDs deterministas (`seed-*`) en estado `'Activo'`:
    - **Formatos:** `35mm Full Frame (24×36)` (`35`, cap `36`), `35mm Half-Frame (18×24)` (`35`, cap `72`), `35mm Panorámico (24×65)` (`35`, cap `20`), `120 6×4.5` (`120`, cap `16`), `120 6×6` (`120`, cap `12`), `120 6×7` (`120`, cap `10`), `120 6×8` (`120`, cap `9`), `120 6×9` (`120`, cap `8`), `120 6×17` (`120`, cap `4`), `Gran Formato 4×5"` (`4X5`, cap `1`), `Gran Formato 5×7"` (`5X7`, cap `1`), `Gran Formato 8×10"` (`8X10`, cap `1`), `Digital Full Frame`, `Digital APS-C`, `Digital Micro Cuatro Tercios`, `Digital Formato Medio`.
    - **Monturas:** Nikon F, Canon FD, Canon EF, M42, Leica M, Pentax K, Olympus OM, Sony E, Fujifilm X, Hasselblad V, Mamiya RB/RZ, Copal / Lensboard.
    - **Tipos de Accesorios:** Prismas/Visores, Respaldos/Magazines de película, Motores/Winders, Flash, Brackets/Empuñaduras, Chasis/Portaplacas, Filtros, Disparadores/Cables.
    - **Fabricantes:** Kodak, Ilford, Fujifilm, Foma, CineStill, Harman, Adox, Rollei, Lomography, Bergger.
    - **Procesos:** `B&N`, `C-41`, `E-6`, `ECN-2`.
    - **Tipos de Película:** Kodak Tri-X 400, Kodak Portra 400, Kodak Gold 200, Kodak Ektar 100, Ilford HP5 Plus 400, Ilford FP4 Plus 125, Ilford Delta 100, Ilford Delta 400, Fomapan 100 Classic, Fomapan 400 Action, Fujifilm Provia 100F, Fujifilm Velvia 50, CineStill 800T.
    - **Fórmulas Base:** Kodak D-76 (1+1, 20 °C, 5 pasos con agitación estructurada), Rodinal (1+50, 20 °C), Kodak HC-110 (Dilución B, 20 °C), Kodak XTOL (Stock, 20 °C), C-41 Estándar (38 °C).
    - **Proveedores:** Inicia vacío (`suppliers: []`) tanto en `createEmptyDataset()` como en `createSeedDataset(nowIso)` por tratarse de proveedores personales del usuario.

### 5.2 Generador de Códigos de Rollo/Placa (`src/domain/rollCode.ts`) — `INV-01`, `REQ-002`, `REQ-020`
```typescript
export function normalizeCodePrefix(rawPrefix: string): string;
export function buildSequenceKey(prefix: string, year: number): string;
export function formatRollCode(prefix: string, year: number, sequenceNumber: number): string;
export function allocateNextRollCode(
  prefix: string,
  year: number,
  existingSequences: readonly CodeSequence[],
): { readonly code: string; readonly updatedSequence: CodeSequence };
```

### 5.3 Motor de Temporizador Determinista (`src/domain/timerEngine.ts`) — `INV-08`, `REQ-037`, `REQ-038`, `REQ-039`, `NFR-003`
```typescript
export function computeAgitationStatus(
  elapsedMs: number,
  plannedDurationMs: number,
  config: AgitationConfig | null,
): AgitationStatus;

export function computeTimerSnapshot(
  session: DevSession,
  nowMs: number,
): TimerSnapshot;

export function startDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession;

export function pauseDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession;

export function resumeDevTimer(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession;

export function advanceDevTimerStep(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession;

export function skipDevTimerStep(
  session: DevSession,
  nowMs: number,
  nowIso: IsoTimestamp,
): DevSession;
```

### 5.4 Reglas de Catálogos Maestros (`src/domain/catalogRules.ts`) — `REQ-002`–`REQ-007`, `REQ-045`
```typescript
export interface NegativeFormatInput {
  readonly name: string;
  readonly category: FormatCategory;
  readonly codePrefix: string | null;
  readonly dimensions: string;
  readonly standardCapacity: number | null;
}

export interface SimpleCatalogInput {
  readonly name: string;
  readonly notesOrDescription: string;
}

export interface FilmStockInput {
  readonly name: string;
  readonly manufacturerId: EntityId;
  readonly nominalIso: number;
  readonly recommendedProcessId: EntityId;
  readonly availableCategories: readonly AnalogFormatCategory[];
  readonly notes: string;
}

export interface FormulaStepInput {
  readonly id?: EntityId;
  readonly name: string;
  readonly durationSeconds: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

export interface DevFormulaInput {
  readonly name: string;
  readonly processId: EntityId;
  readonly preparationNotes: string;
  readonly baseDilution: string;
  readonly targetTempC: number;
  readonly steps: readonly FormulaStepInput[];
}

export function createNegativeFormat(id: EntityId, input: NegativeFormatInput, existing: readonly NegativeFormat[], nowIso: IsoTimestamp): NegativeFormat;
export function updateNegativeFormat(current: NegativeFormat, input: NegativeFormatInput, existing: readonly NegativeFormat[], nowIso: IsoTimestamp): NegativeFormat;

export function createLensMount(id: EntityId, input: SimpleCatalogInput, existing: readonly LensMount[], nowIso: IsoTimestamp): LensMount;
export function updateLensMount(current: LensMount, input: SimpleCatalogInput, existing: readonly LensMount[], nowIso: IsoTimestamp): LensMount;

export function createAccessoryType(id: EntityId, input: SimpleCatalogInput, existing: readonly AccessoryType[], nowIso: IsoTimestamp): AccessoryType;
export function updateAccessoryType(current: AccessoryType, input: SimpleCatalogInput, existing: readonly AccessoryType[], nowIso: IsoTimestamp): AccessoryType;

export function createFilmManufacturer(id: EntityId, input: SimpleCatalogInput, existing: readonly FilmManufacturer[], nowIso: IsoTimestamp): FilmManufacturer;
export function updateFilmManufacturer(current: FilmManufacturer, input: SimpleCatalogInput, existing: readonly FilmManufacturer[], nowIso: IsoTimestamp): FilmManufacturer;

export function createFilmStock(
  id: EntityId,
  input: FilmStockInput,
  ctx: {
    readonly existingStocks: readonly FilmStock[];
    readonly manufacturers: readonly FilmManufacturer[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): FilmStock;

export function updateFilmStock(
  current: FilmStock,
  input: FilmStockInput,
  ctx: {
    readonly existingStocks: readonly FilmStock[];
    readonly manufacturers: readonly FilmManufacturer[];
    readonly processes: readonly DevProcess[];
  },
  nowIso: IsoTimestamp,
): FilmStock;

export function createDevProcess(id: EntityId, input: SimpleCatalogInput, existing: readonly DevProcess[], nowIso: IsoTimestamp): DevProcess;
export function updateDevProcess(current: DevProcess, input: SimpleCatalogInput, existing: readonly DevProcess[], nowIso: IsoTimestamp): DevProcess;

export function createDevFormula(
  id: EntityId,
  input: DevFormulaInput,
  stepIds: readonly EntityId[],
  ctx: { readonly existingFormulas: readonly DevFormula[]; readonly processes: readonly DevProcess[] },
  nowIso: IsoTimestamp,
): DevFormula;

export function updateDevFormula(
  current: DevFormula,
  input: DevFormulaInput,
  stepIds: readonly EntityId[],
  ctx: { readonly existingFormulas: readonly DevFormula[]; readonly processes: readonly DevProcess[] },
  nowIso: IsoTimestamp,
): DevFormula;

export interface SupplierInput {
  readonly name: string;
  readonly categories: readonly SupplierCategory[];
  readonly contactInfo: string;
  readonly address: string;
  readonly website: string;
  readonly notes: string;
}

export function createSupplier(
  id: EntityId,
  input: SupplierInput,
  existing: readonly Supplier[],
  nowIso: IsoTimestamp,
): Supplier;

export function updateSupplier(
  current: Supplier,
  input: SupplierInput,
  existing: readonly Supplier[],
  nowIso: IsoTimestamp,
): Supplier;

export function setMasterRecordStatus<T extends { readonly status: RecordStatus; readonly updatedAt: IsoTimestamp }>(
  record: T,
  status: RecordStatus,
  nowIso: IsoTimestamp,
): T;

export function forbidPhysicalDelete(entityName: string): never;
```

### 5.5 Reglas de Equipo Propio (`src/domain/gearRules.ts`) — `REQ-008`–`REQ-013`
```typescript
export interface CameraBodyInput {
  readonly brand: string;
  readonly model: string;
  readonly nickname: string;
  readonly serialNumber: string;
  readonly cameraType: CameraType;
  readonly technology: BodyTechnology;
  readonly compatibleFormatIds: readonly EntityId[];
  readonly interchangeableLens: boolean;
  readonly mountId: EntityId | null;
  readonly fixedLens: FixedLensSpec | null;
  readonly notes: string;
}

export interface LensInput {
  readonly brand: string;
  readonly model: string;
  readonly focalLengthMinMm: number;
  readonly focalLengthMaxMm: number;
  readonly maxAperture: number;
  readonly minAperture: number | null;
  readonly mountId: EntityId;
  readonly focusType: FocusType;
  readonly filterDiameterMm: number | null;
  readonly notes: string;
}

export interface AccessoryInput {
  readonly name: string;
  readonly accessoryTypeId: EntityId;
  readonly compatibleBodyIds: readonly EntityId[];
  readonly notes: string;
}

export function isBodyStructurallyLocked(
  bodyId: EntityId,
  kits: readonly Kit[],
  sessions: readonly PhotoSession[],
): boolean;

export function isLensStructurallyLocked(
  lensId: EntityId,
  kits: readonly Kit[],
  exposures: readonly Exposure[],
): boolean;

export function createCameraBody(
  id: EntityId,
  input: CameraBodyInput,
  ctx: { readonly formats: readonly NegativeFormat[]; readonly mounts: readonly LensMount[] },
  nowIso: IsoTimestamp,
): CameraBody;

export function updateCameraBody(
  current: CameraBody,
  input: CameraBodyInput,
  ctx: {
    readonly formats: readonly NegativeFormat[];
    readonly mounts: readonly LensMount[];
    readonly kits: readonly Kit[];
    readonly sessions: readonly PhotoSession[];
  },
  nowIso: IsoTimestamp,
): CameraBody;

export function createLens(
  id: EntityId,
  input: LensInput,
  ctx: { readonly mounts: readonly LensMount[] },
  nowIso: IsoTimestamp,
): Lens;

export function updateLens(
  current: Lens,
  input: LensInput,
  ctx: {
    readonly mounts: readonly LensMount[];
    readonly kits: readonly Kit[];
    readonly exposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): Lens;

export function createAccessory(
  id: EntityId,
  input: AccessoryInput,
  ctx: { readonly accessoryTypes: readonly AccessoryType[]; readonly bodies: readonly CameraBody[] },
  nowIso: IsoTimestamp,
): Accessory;

export function updateAccessory(
  current: Accessory,
  input: AccessoryInput,
  ctx: { readonly accessoryTypes: readonly AccessoryType[]; readonly bodies: readonly CameraBody[] },
  nowIso: IsoTimestamp,
): Accessory;
```

### 5.6 Reglas de Kits (`src/domain/kitRules.ts`) — `INV-04`, `REQ-014`–`REQ-018`
```typescript
export interface KitInput {
  readonly name: string;
  readonly bodyId: EntityId;
  readonly defaultLensId: EntityId | null;
  readonly additionalLensIds: readonly EntityId[];
  readonly accessoryIds: readonly EntityId[];
  readonly notes: string;
}

export function getKitLensIds(kit: Kit): readonly EntityId[];

export function validateKitComposition(
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
    readonly requireActiveEntities: boolean;
  },
): { readonly body: CameraBody; readonly normalizedAdditionalLensIds: readonly EntityId[]; readonly normalizedAccessoryIds: readonly EntityId[] };

export function createKit(
  id: EntityId,
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
  },
  nowIso: IsoTimestamp,
): Kit;

export function updateKit(
  current: Kit,
  input: KitInput,
  ctx: {
    readonly bodies: readonly CameraBody[];
    readonly lenses: readonly Lens[];
    readonly accessories: readonly Accessory[];
    readonly sessions: readonly PhotoSession[];
    readonly exposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): Kit;
```

### 5.7 Reglas de Rollos y Placas (`src/domain/filmRollRules.ts`) — `INV-01`, `INV-02`, `INV-03`, `REQ-019`–`REQ-024`
```typescript
export interface FilmRollInput {
  readonly filmStockId: EntityId;
  readonly formatId: EntityId;
  readonly expectedExposures: number;
  readonly plannedEffectiveIso: number;
  readonly holderLabel: string;
  readonly notes: string;
}

export function isValidFilmRollTransition(from: FilmRollStatus, to: FilmRollStatus): boolean;

export function assertValidFilmRollTransition(from: FilmRollStatus, to: FilmRollStatus): void;

export function isRollCompatibleWithFrameFormat(
  roll: FilmRoll,
  frameFormat: NegativeFormat,
): boolean;

export function createFilmRoll(
  id: EntityId,
  input: FilmRollInput,
  ctx: {
    readonly filmStocks: readonly FilmStock[];
    readonly formats: readonly NegativeFormat[];
    readonly sequences: readonly CodeSequence[];
    readonly year: number;
  },
  nowIso: IsoTimestamp,
): { readonly roll: FilmRoll; readonly updatedSequence: CodeSequence };

export function archiveFilmRoll(
  roll: FilmRoll,
  reason: string,
  nowIso: IsoTimestamp,
): FilmRoll;
```

### 5.8 Reglas de Sesiones Fotográficas y Exposiciones (`src/domain/sessionRules.ts`) — `INV-02`, `INV-03`, `INV-05`, `INV-06`, `INV-07`, `REQ-025`–`REQ-033`
```typescript
export interface StartPhotoSessionInput {
  readonly title: string;
  readonly kitId: EntityId;
  readonly filmRollId: EntityId | null;
  readonly frameFormatId: EntityId | null;
  /** Opcional: permite ajustar expectedExposures del rollo (35mm/120) según el formato de cuadro */
  readonly overrideExpectedExposures?: number | null;
  readonly location: string;
  readonly notes: string;
}

export interface CreateExposureInput {
  readonly lensId: EntityId | null;
  readonly effectiveIso: number;
  readonly shutterSpeed: string;
  readonly aperture: string;
  readonly exposureCompensation: string;
  readonly filter: string;
  readonly notes: string;
  readonly takenAt?: IsoTimestamp;
}

export interface UpdateExposureInput {
  readonly lensId: EntityId | null;
  readonly effectiveIso: number;
  readonly shutterSpeed: string;
  readonly aperture: string;
  readonly exposureCompensation: string;
  readonly filter: string;
  readonly notes: string;
}

export function startPhotoSession(
  sessionId: EntityId,
  input: StartPhotoSessionInput,
  ctx: {
    readonly kits: readonly Kit[];
    readonly bodies: readonly CameraBody[];
    readonly formats: readonly NegativeFormat[];
    readonly filmRolls: readonly FilmRoll[];
  },
  nowIso: IsoTimestamp,
): { readonly session: PhotoSession; readonly updatedRoll: FilmRoll | null };

export function finishPhotoSession(
  session: PhotoSession,
  roll: FilmRoll | null,
  nowIso: IsoTimestamp,
): { readonly session: PhotoSession; readonly updatedRoll: FilmRoll | null };

export function setPhotoSessionArchiveState(
  session: PhotoSession,
  archived: boolean,
  nowIso: IsoTimestamp,
): PhotoSession;

export function createExposure(
  exposureId: EntityId,
  session: PhotoSession,
  input: CreateExposureInput,
  ctx: {
    readonly kit: Kit;
    readonly body: CameraBody;
    readonly roll: FilmRoll | null;
    readonly existingExposures: readonly Exposure[];
  },
  nowIso: IsoTimestamp,
): { readonly exposure: Exposure; readonly exceededExpectedWarning: boolean };

export function updateExposure(
  current: Exposure,
  input: UpdateExposureInput,
  ctx: { readonly kit: Kit; readonly body: CameraBody },
  nowIso: IsoTimestamp,
): Exposure;

export function annulExposure(current: Exposure, nowIso: IsoTimestamp): Exposure;
```

### 5.9 Reglas de Sesiones de Revelado (`src/domain/devSessionRules.ts`) — `INV-02`, `REQ-034`–`REQ-041`
```typescript
export interface DevSessionStepInput {
  readonly id?: EntityId;
  readonly name: string;
  readonly plannedDurationSeconds: number;
  readonly actualDurationSeconds?: number;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

export interface CreateDevSessionInput {
  readonly mode: DevRecordMode;
  readonly filmRollIds: readonly EntityId[];
  readonly processId: EntityId;
  readonly formulaId: EntityId;
  readonly dilution: string;
  readonly actualTempC: number;
  readonly pushPullStops: number;
  readonly chemistryPrepNotes: string;
  readonly crossProcessConfirmed: boolean;
  readonly steps: readonly DevSessionStepInput[];
  readonly resultNotes: string;
}

export function detectCrossProcessRolls(
  rollIds: readonly EntityId[],
  targetProcessId: EntityId,
  ctx: { readonly filmRolls: readonly FilmRoll[]; readonly filmStocks: readonly FilmStock[] },
): readonly FilmRoll[];

export function createDevSession(
  devSessionId: EntityId,
  input: CreateDevSessionInput,
  stepIds: readonly EntityId[],
  ctx: {
    readonly filmRolls: readonly FilmRoll[];
    readonly filmStocks: readonly FilmStock[];
    readonly processes: readonly DevProcess[];
    readonly formulas: readonly DevFormula[];
    readonly existingDevSessions: readonly DevSession[];
  },
  nowMs: number,
  nowIso: IsoTimestamp,
): { readonly devSession: DevSession; readonly updatedRolls: readonly FilmRoll[] };

export function completeDevSession(
  devSession: DevSession,
  resultNotes: string,
  rolls: readonly FilmRoll[],
  nowMs: number,
  nowIso: IsoTimestamp,
): { readonly devSession: DevSession; readonly updatedRolls: readonly FilmRoll[] };
```

### 5.10 Serialización y Validación de Respaldo JSON (`src/domain/backupValidator.ts`) — `INV-09`, `REQ-042`–`REQ-044`
```typescript
export function createBackupFile(
  dataset: CameraStudioDataset,
  exportedAt: IsoTimestamp,
): BackupFile;

export function serializeBackupFile(backup: BackupFile): string;

export function parseAndValidateBackupJson(rawJson: string): BackupValidationResult;
```
**Validaciones obligatorias ejecutadas por `parseAndValidateBackupJson`:**
1. Sintaxis JSON válida y estructura raíz (`appName === 'Camera Studio'`, `schemaVersion` en `{1, 2}`, `exportedAt` ISO 8601 válido; en `v2` presencia obligatoria de las 17 colecciones como arreglos; en `v1` retrocompatible se normaliza `suppliers: []` si no está presente).
2. Unicidad de `id` en cada colección, unicidad de `code` en `filmRolls`, unicidad de `key` en `codeSequences`, unicidad de `(sessionId, frameNumber)` en `exposures`.
3. Integridad referencial completa en todas las claves foráneas (`manufacturerId`, `recommendedProcessId`, `processId`, `mountId`, `compatibleFormatIds`, `accessoryTypeId`, `compatibleBodyIds`, `bodyId`, `defaultLensId`, `additionalLensIds`, `accessoryIds`, `filmStockId`, `formatId`, `kitId`, `filmRollId`, `frameFormatId`, `sessionId`, `lensId`, `formulaId`, `filmRollIds`).
4. Invariantes de dominio críticos: `INV-01` (consecutivos >= máximo código existente por `(prefix, year)`), `INV-03` (placas con `expectedExposures === 1` y máximo `1` exposición `Activa`), `INV-04` (Kits con montura exacta y accesorios compatibles), `INV-05` (lentes de exposición pertenecientes al Kit), `INV-06` (sesiones digitales sin `filmRollId`).

---

## 6. Esquema IndexedDB y Puertos de Infraestructura (`src/infrastructure/`)

### 6.1 Esquema IndexedDB (`src/infrastructure/db/schema.ts`)

- **Base de datos:** `DB_NAME = 'camera-studio-db'`
- **Versión:** `DB_VERSION = 2`
- **Object Stores (`18` stores):**

| `objectStore` | `keyPath` | Índices | Notas |
| :--- | :--- | :--- | :--- |
| `appMeta` | `key` | *(ninguno)* | Bandera idempotente `seedInitialized` (`REQ-001`) |
| `negativeFormats` | `id` | `by_status` (`status`), `by_category` (`category`) | Catálogo Formatos |
| `lensMounts` | `id` | `by_status` (`status`) | Catálogo Monturas |
| `accessoryTypes` | `id` | `by_status` (`status`) | Catálogo Tipos de Accesorios |
| `filmManufacturers` | `id` | `by_status` (`status`) | Catálogo Fabricantes |
| `filmStocks` | `id` | `by_status` (`status`), `by_manufacturer` (`manufacturerId`), `by_process` (`recommendedProcessId`) | Catálogo Películas |
| `devProcesses` | `id` | `by_status` (`status`) | Catálogo Procesos |
| `devFormulas` | `id` | `by_status` (`status`), `by_process` (`processId`) | Catálogo Fórmulas |
| `suppliers` | `id` | `by_status` (`status`) | Catálogo Proveedores (`REQ-045`) |
| `cameraBodies` | `id` | `by_status` (`status`), `by_technology` (`technology`), `by_mount` (`mountId`) | Inventario Cuerpos |
| `lenses` | `id` | `by_status` (`status`), `by_mount` (`mountId`) | Inventario Lentes |
| `accessories` | `id` | `by_status` (`status`), `by_type` (`accessoryTypeId`), `by_compatible_body` (`compatibleBodyIds`, `{ multiEntry: true }`) | Inventario Accesorios |
| `kits` | `id` | `by_status` (`status`), `by_body` (`bodyId`) | Kits validados |
| `codeSequences` | `key` | *(ninguno)* | Consecutivos `INV-01` |
| `filmRolls` | `id` | `by_code` (`code`, `{ unique: true }`), `by_status` (`status`), `by_stock` (`filmStockId`), `by_category` (`formatCategory`), `by_session` (`sessionId`) | Rollos y Placas |
| `photoSessions` | `id` | `by_status` (`status`), `by_type` (`type`), `by_kit` (`kitId`), `by_started_at` (`startedAt`) | Entidad Central |
| `exposures` | `id` | `by_session` (`sessionId`), `by_session_frame` (`[sessionId, frameNumber]`, `{ unique: true }`), `by_lens` (`lensId`) | Fotogramas |
| `devSessions` | `id` | `by_status` (`status`), `by_process` (`processId`), `by_started_at` (`startedAt`) | Revelado Casero |

### 6.2 Contratos de Puertos (`src/infrastructure/ports.ts`)

```typescript
export type EntityStoreName = DatasetEntityKey;
export type StoreName = EntityStoreName | 'appMeta';

export type WriteBatch = {
  readonly [K in EntityStoreName]?: readonly CameraStudioDataset[K][number][];
};

export interface StorageRepositoryPort {
  ensureSeeded(seedDataset: CameraStudioDataset, nowIso: IsoTimestamp): Promise<boolean>;
  loadDataset(): Promise<CameraStudioDataset>;
  /** Escribe atómicamente todos los registros del lote en una única transacción readwrite */
  commitBatch(batch: WriteBatch): Promise<void>;
  /** Reemplazo atómico total exclusivo para restauración de respaldo validado (INV-09) */
  replaceAllData(dataset: CameraStudioDataset, nowIso: IsoTimestamp): Promise<void>;
  close(): void;
}

export interface ClockPort {
  nowMs(): number;
  nowIso(): IsoTimestamp;
  currentLocalYear(): number;
}

export interface IdGeneratorPort {
  generateId(): EntityId;
}

export interface AudioAlertPort {
  playAgitationStart(): void;
  playAgitationEnd(): void;
  playStepComplete(): void;
  vibrate(pattern: number | readonly number[]): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

export interface FileTransferPort {
  downloadJson(filename: string, content: string): void;
  readTextFile(file: File): Promise<string>;
}

export interface WakeLockPort {
  acquire(): Promise<void>;
  release(): Promise<void>;
}
```

> **Invariante estructural (`INV-07`):** `StorageRepositoryPort` **no expone** métodos `deleteRecord` ni `removeById`. El único vaciado permitido ocurre dentro de `replaceAllData` tras validación integral y confirmación explícita de respaldo JSON (`REQ-043`).

---

## 7. Capa de Aplicación y Store Reactivo (`src/application/`)

### 7.1 Contenedor de Servicios (`src/application/appServices.ts`)
```typescript
export interface AppDependencies {
  readonly repository: StorageRepositoryPort;
  readonly clock: ClockPort;
  readonly idGenerator: IdGeneratorPort;
  readonly audioAlert: AudioAlertPort;
  readonly fileTransfer: FileTransferPort;
  readonly wakeLock: WakeLockPort;
}

export function createBrowserDependencies(): AppDependencies;
```

### 7.2 Casos de Uso Modulares
Cada archivo exporta funciones puras-orquestadoras que reciben `(dataset: CameraStudioDataset, deps: AppDependencies, ...)`, validan mediante `src/domain/`, persisten atómicamente con `deps.repository.commitBatch(...)` y retornan las entidades actualizadas para actualizar el store:

- **`src/application/catalogUseCases.ts`:** `saveNegativeFormat`, `saveLensMount`, `saveAccessoryType`, `saveFilmManufacturer`, `saveFilmStock`, `saveDevProcess`, `saveDevFormula`, `saveSupplier`, `toggleMasterCatalogStatus` (con `MasterCatalogKey` ampliado con `'suppliers'`).
- **`src/application/gearUseCases.ts`:** `saveCameraBody`, `saveLens`, `saveAccessory`, `saveKit`, `toggleGearOrKitStatus`.
- **`src/application/sessionUseCases.ts`:** `createFilmRollUseCase`, `archiveFilmRollUseCase`, `startPhotoSessionUseCase`, `finishPhotoSessionUseCase`, `archivePhotoSessionUseCase`, `addExposureUseCase`, `updateExposureUseCase`, `annulExposureUseCase`.
- **`src/application/devSessionUseCases.ts`:** `createDevSessionUseCase`, `startDevSessionTimerUseCase`, `pauseDevSessionTimerUseCase`, `resumeDevSessionTimerUseCase`, `advanceDevSessionStepUseCase`, `skipDevSessionStepUseCase`, `completeDevSessionUseCase`.
- **`src/application/backupUseCases.ts`:** `exportBackupUseCase`, `inspectBackupFileUseCase`, `restoreBackupUseCase`.

### 7.3 Selectores Derivados (`src/application/selectors.ts`)
- `selectSortedSessions(dataset, filters)` — Prioriza `'En curso'`, luego `'Finalizada'` por `startedAt` descendente; oculta `'Archivada'` por defecto (`REQ-025`).
- `selectSessionExposures(dataset, sessionId)` — Ordenadas por `frameNumber` ascendente, junto con conteo de activas vs. anuladas (`REQ-031`).
- `selectEligibleRollsForBody(dataset, bodyId)` — Solo `'En Stock'` compatibles con los formatos del cuerpo (`REQ-022`, `REQ-026`).
- `selectPendingDevRolls(dataset)` — Solo `'Expuesto (Por revelar)'` que no pertenezcan a una `DevSession` `'En curso'`/`'Pausada'` (`REQ-034`, `REQ-036`).
- `selectActiveDevSession(dataset)` — Retorna la `DevSession` en estado `'En curso'` o `'Pausada'` para recuperación inmediata tras recarga (`REQ-039`).
- `selectFilteredRolls(dataset, filters)` y `selectFilteredGear(dataset, filters)` (`REQ-013`, `REQ-024`).

### 7.4 Store Zustand (`src/application/store.ts`)
```typescript
export type AppTab =
  | 'sessions'
  | 'developing'
  | 'rolls'
  | 'kits'
  | 'gear'
  | 'catalogs'
  | 'backup';

export interface CameraStudioState {
  readonly initialized: boolean;
  readonly loading: boolean;
  readonly errorMessage: string | null;
  readonly activeTab: AppTab;
  readonly selectedSessionId: EntityId | null;
  readonly activeDevSessionId: EntityId | null;
  readonly audioMuted: boolean;
  readonly dataset: CameraStudioDataset;
  readonly deps: AppDependencies;

  // Acciones de ciclo de vida y navegación
  initialize(customDeps?: AppDependencies): Promise<void>;
  setActiveTab(tab: AppTab): void;
  openSessionDetail(sessionId: EntityId | null): void;
  openDevTimer(devSessionId: EntityId | null): void;
  setAudioMuted(muted: boolean): void;
  clearError(): void;

  // Acciones delegadas a casos de uso (Catálogos, Equipo, Kits, Rollos, Sesiones, Exposiciones, Revelado, Respaldo)
  // ... firmas tipadas 1:1 con cada caso de uso
}

export const useCameraStudioStore: UseBoundStore<StoreApi<CameraStudioState>>;
```

---

## 8. Interfaz de Usuario y Navegación (`src/ui/`)

### 8.1 Mapa de Vistas y Ergonomía (`NFR-004`, `NFR-008`)
- **Idioma:** `100 %` español en etiquetas, badges, botones, placeholders y errores.
- **Vista por defecto al abrir (`REQ-025`):** `Sesiones`.
- **Responsive:**
  - **Escritorio (`>= 1024 px`):** Sidebar fijo lateral izquierdo + área principal con máximo legible y tablas/tarjetas con filtros inline.
  - **Móvil (`360 px – 1023 px`):** Cabecera compacta + barra de navegación inferior accesible con pulgar (y menú secundario para Catálogos/Respaldo), `0 px` de desbordamiento horizontal y botones principales `>= 44×44 px`.
- **Recuperación del Temporizador (`REQ-039`):** Si existe una `DevSession` en estado `'En curso'` o `'Pausada'`, `AppShell` muestra una barra persistente en la parte superior con el paso actual y acceso en 1 toque a `DevTimerView`.
- **Refresco del Temporizador (`NFR-003`):** `DevTimerView` ejecuta `setInterval(..., 200)` únicamente como disparador de repintado visual, calculando siempre el snapshot desde `computeTimerSnapshot(devSession, deps.clock.nowMs())` + escucha `visibilitychange` para sincronizar instantáneamente al volver del segundo plano o desbloqueo de pantalla.

---

## 9. Matriz de Trazabilidad Diseño → Requisitos

| Módulo / Archivo | Requisitos Cubiertos | Invariantes / NFRs |
| :--- | :--- | :--- |
| `src/domain/types.ts`, `errors.ts`, `seedData.ts` | `REQ-001`, `REQ-007` | `INV-07`, `NFR-008`, `NFR-009` |
| `src/domain/rollCode.ts` | `REQ-002`, `REQ-020` | `INV-01` |
| `src/domain/catalogRules.ts` | `REQ-002`–`REQ-007`, `REQ-045` | `INV-07` |
| `src/domain/gearRules.ts` | `REQ-008`–`REQ-013` | `INV-07` |
| `src/domain/kitRules.ts` | `REQ-014`–`REQ-018` | `INV-04`, `INV-07` |
| `src/domain/filmRollRules.ts` | `REQ-019`–`REQ-024` | `INV-01`, `INV-02`, `INV-03`, `INV-07` |
| `src/domain/sessionRules.ts` | `REQ-025`–`REQ-033` | `INV-02`, `INV-03`, `INV-05`, `INV-06`, `INV-07` |
| `src/domain/timerEngine.ts` | `REQ-037`–`REQ-039` | `INV-08`, `NFR-003` |
| `src/domain/devSessionRules.ts` | `REQ-034`–`REQ-036`, `REQ-040`, `REQ-041` | `INV-02`, `INV-03`, `INV-06` |
| `src/domain/backupValidator.ts` | `REQ-042`–`REQ-044` | `INV-09`, `NFR-007`, `NFR-009` |
| `src/infrastructure/db/*` | `REQ-001`, `REQ-043`, `REQ-044` | `INV-07`, `INV-09`, `NFR-001`, `NFR-005`, `NFR-006` |
| `src/infrastructure/browser/*` | `REQ-038`, `REQ-042`, `REQ-043` | `INV-08`, `NFR-001`, `NFR-003` |
| `src/application/*` | `REQ-001`–`REQ-045` | `NFR-002`, `NFR-005` |
| `src/ui/*` + `vite.config.ts` (PWA) | `REQ-001`–`REQ-045` | `NFR-001`, `NFR-004`, `NFR-006`, `NFR-008` |
