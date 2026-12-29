// src/domain/types.ts

/**
 * Identificador único de entidad.
 * @see REQ-001
 */
export type EntityId = string;

/** Timestamp ISO 8601 UTC (ej. "2026-12-28T20:10:22.000Z") @see NFR-009 */
export type IsoTimestamp = string;

// ============================================================================
// Enumeraciones Oficiales de Dominio (specs/02-requirements.md §1.4)
// @see REQ-001–REQ-044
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

/** @see REQ-045 */
export type SupplierCategory =
  | 'Equipo'
  | 'Película'
  | 'Química'
  | 'Laboratorio'
  | 'Servicio / Reparación'
  | 'Otro';

// ============================================================================
// Módulo 1: Catálogos Maestros
// @see REQ-001–REQ-007
// ============================================================================

/** @see REQ-002 */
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

/** @see REQ-003 */
export interface LensMount {
  readonly id: EntityId;
  readonly name: string;
  readonly notes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

/** @see REQ-004 */
export interface AccessoryType {
  readonly id: EntityId;
  readonly name: string;
  readonly description: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

/** @see REQ-005 */
export interface FilmManufacturer {
  readonly id: EntityId;
  readonly name: string;
  readonly countryOrNotes: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

/** @see REQ-006 */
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

/** @see REQ-007 */
export interface DevProcess {
  readonly id: EntityId;
  readonly name: string;
  readonly description: string;
  readonly status: RecordStatus;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

/** @see REQ-007, REQ-038 */
export interface AgitationConfig {
  /** Segundos de agitación continua inicial (>= 0) */
  readonly initialSeconds: number;
  /** Intervalo recurrente en segundos (0 si no hay agitación periódica) */
  readonly intervalSeconds: number;
  /** Duración de cada ciclo recurrente en segundos (0 si intervalSeconds === 0; <= intervalSeconds) */
  readonly durationSeconds: number;
}

/** @see REQ-007 */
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

/** @see REQ-007 */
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

/** @see REQ-045 (AC-045.1–AC-045.3) */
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
// @see REQ-008–REQ-014
// ============================================================================

/** @see REQ-008 */
export interface FixedLensSpec {
  readonly focalLengthMm: number;
  readonly maxAperture: number;
}

/** @see REQ-008–REQ-010 */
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

/** @see REQ-011–REQ-012 */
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

/** @see REQ-013–REQ-014 */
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
// @see REQ-015–REQ-019
// ============================================================================

/** @see REQ-015–REQ-019 */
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
// @see REQ-020–REQ-024
// ============================================================================

/** @see REQ-020 */
export interface CodeSequence {
  /** Clave determinista "${prefix}:${year}" (ej. "35:2026", "4X5:2026") */
  readonly key: string;
  readonly prefix: string;
  readonly year: number;
  readonly lastNumber: number;
}

/** @see REQ-020–REQ-024 */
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
// @see REQ-025–REQ-033
// ============================================================================

/** @see REQ-025–REQ-029 */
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

/** @see REQ-030–REQ-033 */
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
// @see REQ-034–REQ-041
// ============================================================================

/** @see REQ-034–REQ-040 */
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

/** @see REQ-037–REQ-039 */
export interface DevTimerState {
  readonly activeStepIndex: number;
  /** Timestamp epoch ms donde inició el segmento en ejecución; null si está pausado */
  readonly segmentStartedAtMs: number | null;
  /** Milisegundos acumulados en el paso activo antes del segmento actual */
  readonly accumulatedBeforeSegmentMs: number;
  readonly lastUpdatedAtMs: number;
}

/** @see REQ-034–REQ-041 */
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

/** @see REQ-038 */
export type AgitationPhase = 'initial' | 'recurring' | 'rest' | 'none';

/** @see REQ-038 */
export interface AgitationStatus {
  readonly isAgitating: boolean;
  readonly phase: AgitationPhase;
  /** Segundos hasta el próximo cambio de fase (inicio o fin de agitación); null si no aplica */
  readonly secondsUntilNextTransition: number | null;
}

/** @see REQ-037–REQ-039 */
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
// @see REQ-042–REQ-044, NFR-009
// ============================================================================

/** @see REQ-042–REQ-045 */
export const BACKUP_SCHEMA_VERSION = 2 as const;

/** @see REQ-042–REQ-044 */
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

/** @see REQ-042–REQ-044, NFR-009 */
export interface BackupFile {
  readonly schemaVersion: number;
  readonly appName: 'Camera Studio';
  readonly exportedAt: IsoTimestamp;
  readonly data: CameraStudioDataset;
}

/** @see REQ-043–REQ-044 */
export type DatasetEntityKey = keyof CameraStudioDataset;

/** @see REQ-043–REQ-044, NFR-009 */
export interface BackupValidationSummary {
  readonly schemaVersion: number;
  readonly exportedAt: IsoTimestamp;
  readonly counts: Readonly<Record<DatasetEntityKey, number>>;
  readonly totalRecords: number;
}

/** @see REQ-043–REQ-044 */
export interface BackupValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly summary: BackupValidationSummary | null;
  readonly backup: BackupFile | null;
}

/** @see REQ-001 */
export interface AppMetaRecord {
  readonly key: 'seedInitialized';
  readonly value: boolean;
  readonly initializedAt: IsoTimestamp;
}
