// src/application/store.ts

import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type {
  DevFormulaInput,
  FilmStockInput,
  NegativeFormatInput,
  SimpleCatalogInput,
  SupplierInput,
} from '../domain/catalogRules';
import type { CreateDevSessionInput } from '../domain/devSessionRules';
import type { FilmRollInput } from '../domain/filmRollRules';
import type {
  AccessoryInput,
  CameraBodyInput,
  LensInput,
} from '../domain/gearRules';
import type { KitInput } from '../domain/kitRules';
import { createEmptyDataset, createSeedDataset } from '../domain/seedData';
import type {
  CreateExposureInput,
  StartPhotoSessionInput,
  UpdateExposureInput,
} from '../domain/sessionRules';
import type {
  Accessory,
  BackupValidationResult,
  CameraBody,
  CameraStudioDataset,
  CodeSequence,
  DevSession,
  EntityId,
  Exposure,
  FilmRoll,
  Kit,
  Lens,
  PhotoSession,
  RecordStatus,
  Supplier,
} from '../domain/types';
import { createBrowserDependencies, type AppDependencies } from './appServices';
import {
  exportBackupUseCase,
  inspectBackupFileUseCase,
  restoreBackupUseCase,
  type ExportBackupResult,
} from './backupUseCases';
import {
  saveAccessoryType as saveAccessoryTypeUseCase,
  saveDevFormula as saveDevFormulaUseCase,
  saveDevProcess as saveDevProcessUseCase,
  saveFilmManufacturer as saveFilmManufacturerUseCase,
  saveFilmStock as saveFilmStockUseCase,
  saveLensMount as saveLensMountUseCase,
  saveNegativeFormat as saveNegativeFormatUseCase,
  saveSupplier as saveSupplierUseCase,
  toggleMasterCatalogStatus as toggleMasterCatalogStatusUseCase,
  type MasterCatalogKey,
  type MasterCatalogRecord,
  type SaveResult,
} from './catalogUseCases';
import {
  advanceDevSessionStepUseCase,
  completeDevSessionUseCase,
  createDevSessionUseCase,
  pauseDevSessionTimerUseCase,
  resumeDevSessionTimerUseCase,
  skipDevSessionStepUseCase,
  startDevSessionTimerUseCase,
} from './devSessionUseCases';
import {
  saveAccessory as saveAccessoryUseCase,
  saveCameraBody as saveCameraBodyUseCase,
  saveKit as saveKitUseCase,
  saveLens as saveLensUseCase,
  toggleGearOrKitStatus as toggleGearOrKitStatusUseCase,
  type GearOrKitKey,
  type GearSaveResult,
} from './gearUseCases';
import { selectActiveDevSession } from './selectors';
import {
  addExposureUseCase,
  annulExposureUseCase,
  archiveFilmRollUseCase,
  archivePhotoSessionUseCase,
  createFilmRollUseCase,
  finishPhotoSessionUseCase,
  startPhotoSessionUseCase,
  updateExposureUseCase,
} from './sessionUseCases';

/**
 * Pestañas principales de navegación de Camera Studio.
 * @see REQ-001, REQ-025, REQ-039, NFR-005
 */
export type AppTab =
  | 'sessions'
  | 'developing'
  | 'rolls'
  | 'kits'
  | 'gear'
  | 'catalogs'
  | 'backup';

/**
 * Estado global reactivo de la aplicación respaldado por Zustand (write-through
 * hidratado con estrategia Atomic-Write-First sobre IndexedDB).
 * @see REQ-001, REQ-025, REQ-039, NFR-005
 */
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

  // Catálogos maestros
  saveNegativeFormat(
    input: NegativeFormatInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['negativeFormats'][number]>>;
  saveLensMount(
    input: SimpleCatalogInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['lensMounts'][number]>>;
  saveAccessoryType(
    input: SimpleCatalogInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['accessoryTypes'][number]>>;
  saveFilmManufacturer(
    input: SimpleCatalogInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['filmManufacturers'][number]>>;
  saveFilmStock(
    input: FilmStockInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['filmStocks'][number]>>;
  saveDevProcess(
    input: SimpleCatalogInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['devProcesses'][number]>>;
  saveDevFormula(
    input: DevFormulaInput,
    existingId?: EntityId,
  ): Promise<SaveResult<CameraStudioDataset['devFormulas'][number]>>;
  /**
   * Crea o actualiza un proveedor en el catálogo maestro.
   * @see REQ-045 (AC-045.1, AC-045.2)
   */
  saveSupplier(
    input: SupplierInput,
    existingId?: EntityId,
  ): Promise<SaveResult<Supplier>>;
  toggleMasterCatalogStatus(
    catalogKey: MasterCatalogKey,
    id: EntityId,
    nextStatus: RecordStatus,
  ): Promise<SaveResult<MasterCatalogRecord>>;

  // Equipo y Kits
  saveCameraBody(
    input: CameraBodyInput,
    existingId?: EntityId,
  ): Promise<GearSaveResult<CameraBody>>;
  saveLens(
    input: LensInput,
    existingId?: EntityId,
  ): Promise<GearSaveResult<Lens>>;
  saveAccessory(
    input: AccessoryInput,
    existingId?: EntityId,
  ): Promise<GearSaveResult<Accessory>>;
  saveKit(
    input: KitInput,
    existingId?: EntityId,
  ): Promise<GearSaveResult<Kit>>;
  toggleGearOrKitStatus(
    key: GearOrKitKey,
    id: EntityId,
    nextStatus: RecordStatus,
  ): Promise<GearSaveResult<CameraBody | Lens | Accessory | Kit>>;

  // Rollos, sesiones y exposiciones
  createFilmRoll(input: FilmRollInput): Promise<{
    readonly roll: FilmRoll;
    readonly updatedSequence: CodeSequence;
    readonly dataset: CameraStudioDataset;
  }>;
  archiveFilmRoll(
    rollId: EntityId,
    reason: string,
  ): Promise<{
    readonly roll: FilmRoll;
    readonly dataset: CameraStudioDataset;
  }>;
  startPhotoSession(input: StartPhotoSessionInput): Promise<{
    readonly session: PhotoSession;
    readonly updatedRoll: FilmRoll | null;
    readonly dataset: CameraStudioDataset;
  }>;
  finishPhotoSession(sessionId: EntityId): Promise<{
    readonly session: PhotoSession;
    readonly updatedRoll: FilmRoll | null;
    readonly dataset: CameraStudioDataset;
  }>;
  archivePhotoSession(
    sessionId: EntityId,
    archived: boolean,
  ): Promise<{
    readonly session: PhotoSession;
    readonly dataset: CameraStudioDataset;
  }>;
  addExposure(
    sessionId: EntityId,
    input: CreateExposureInput,
  ): Promise<{
    readonly exposure: Exposure;
    readonly exceededExpectedWarning: boolean;
    readonly dataset: CameraStudioDataset;
  }>;
  updateExposure(
    exposureId: EntityId,
    input: UpdateExposureInput,
  ): Promise<{
    readonly exposure: Exposure;
    readonly dataset: CameraStudioDataset;
  }>;
  annulExposure(exposureId: EntityId): Promise<{
    readonly exposure: Exposure;
    readonly dataset: CameraStudioDataset;
  }>;

  // Revelado casero y temporizador
  createDevSession(input: CreateDevSessionInput): Promise<{
    readonly devSession: DevSession;
    readonly updatedRolls: readonly FilmRoll[];
    readonly dataset: CameraStudioDataset;
  }>;
  startDevTimer(devSessionId: EntityId): Promise<{
    readonly devSession: DevSession;
    readonly dataset: CameraStudioDataset;
  }>;
  pauseDevTimer(devSessionId: EntityId): Promise<{
    readonly devSession: DevSession;
    readonly dataset: CameraStudioDataset;
  }>;
  resumeDevTimer(devSessionId: EntityId): Promise<{
    readonly devSession: DevSession;
    readonly dataset: CameraStudioDataset;
  }>;
  advanceDevTimerStep(devSessionId: EntityId): Promise<{
    readonly devSession: DevSession;
    readonly dataset: CameraStudioDataset;
  }>;
  skipDevTimerStep(devSessionId: EntityId): Promise<{
    readonly devSession: DevSession;
    readonly dataset: CameraStudioDataset;
  }>;
  completeDevSession(
    devSessionId: EntityId,
    resultNotes: string,
  ): Promise<{
    readonly devSession: DevSession;
    readonly updatedRolls: readonly FilmRoll[];
    readonly dataset: CameraStudioDataset;
  }>;

  // Respaldo y restauración JSON
  exportBackup(): ExportBackupResult;
  inspectBackupFile(file: File): Promise<BackupValidationResult>;
  restoreBackup(
    rawJsonOrValidation: string | BackupValidationResult,
  ): Promise<CameraStudioDataset>;
}

function formatErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Crea una instancia aislada del store Zustand de Camera Studio inyectando las
 * dependencias hexagonales deseadas (sin abrir IndexedDB de forma anticipada).
 * @see REQ-001, REQ-025, REQ-039, NFR-005
 */
export function createCameraStudioStore(
  initialDeps?: AppDependencies,
): UseBoundStore<StoreApi<CameraStudioState>> {
  const defaultDeps = initialDeps ?? createBrowserDependencies();

  return create<CameraStudioState>()((set, get) => {
    const runMutation = async <T>(
      fallbackMessage: string,
      operation: () => Promise<T>,
      mapState: (result: T) => Partial<CameraStudioState>,
    ): Promise<T> => {
      try {
        const result = await operation();
        set({
          ...mapState(result),
          errorMessage: null,
        });
        return result;
      } catch (error) {
        set({
          errorMessage: formatErrorMessage(error, fallbackMessage),
        });
        throw error;
      }
    };

    return {
      initialized: false,
      loading: false,
      errorMessage: null,
      activeTab: 'sessions',
      selectedSessionId: null,
      activeDevSessionId: null,
      audioMuted: false,
      dataset: createEmptyDataset(),
      deps: defaultDeps,

      initialize: async (customDeps) => {
        set({ loading: true, errorMessage: null });
        const deps = customDeps ?? get().deps;
        try {
          const nowIso = deps.clock.nowIso();
          await deps.repository.ensureSeeded(createSeedDataset(nowIso), nowIso);
          const dataset = await deps.repository.loadDataset();
          const activeDev = selectActiveDevSession(dataset);
          set({
            deps,
            dataset,
            initialized: true,
            loading: false,
            errorMessage: null,
            activeTab: 'sessions',
            activeDevSessionId: activeDev?.id ?? null,
            audioMuted: deps.audioAlert.isMuted(),
          });
        } catch (error) {
          set({
            loading: false,
            initialized: false,
            errorMessage: formatErrorMessage(
              error,
              'Error al inicializar los datos locales de Camera Studio.',
            ),
          });
        }
      },

      setActiveTab: (tab) => {
        set((state) => ({
          activeTab: tab,
          selectedSessionId: tab === 'sessions' ? state.selectedSessionId : null,
        }));
      },

      openSessionDetail: (sessionId) => {
        set((state) => ({
          selectedSessionId: sessionId,
          activeTab: sessionId !== null ? 'sessions' : state.activeTab,
        }));
      },

      openDevTimer: (devSessionId) => {
        set((state) => ({
          activeDevSessionId: devSessionId,
          activeTab: devSessionId !== null ? 'developing' : state.activeTab,
        }));
      },

      setAudioMuted: (muted) => {
        get().deps.audioAlert.setMuted(muted);
        set({ audioMuted: muted });
      },

      clearError: () => {
        set({ errorMessage: null });
      },

      // Catálogos maestros
      saveNegativeFormat: (input, existingId) =>
        runMutation(
          'No se pudo guardar el formato de negativo o sensor.',
          () => saveNegativeFormatUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveLensMount: (input, existingId) =>
        runMutation(
          'No se pudo guardar la montura de lente.',
          () => saveLensMountUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveAccessoryType: (input, existingId) =>
        runMutation(
          'No se pudo guardar el tipo de accesorio.',
          () => saveAccessoryTypeUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveFilmManufacturer: (input, existingId) =>
        runMutation(
          'No se pudo guardar el fabricante de película.',
          () =>
            saveFilmManufacturerUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveFilmStock: (input, existingId) =>
        runMutation(
          'No se pudo guardar el tipo de película.',
          () => saveFilmStockUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveDevProcess: (input, existingId) =>
        runMutation(
          'No se pudo guardar el proceso de revelado.',
          () => saveDevProcessUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveDevFormula: (input, existingId) =>
        runMutation(
          'No se pudo guardar la fórmula de revelado.',
          () => saveDevFormulaUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveSupplier: (input, existingId) =>
        runMutation(
          'No se pudo guardar el proveedor.',
          () => saveSupplierUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      toggleMasterCatalogStatus: (catalogKey, id, nextStatus) =>
        runMutation(
          'No se pudo actualizar el estado del registro de catálogo.',
          () =>
            toggleMasterCatalogStatusUseCase(
              get().dataset,
              get().deps,
              catalogKey,
              id,
              nextStatus,
            ),
          (result) => ({ dataset: result.dataset }),
        ),

      // Equipo y Kits
      saveCameraBody: (input, existingId) =>
        runMutation(
          'No se pudo guardar el cuerpo o cámara.',
          () => saveCameraBodyUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveLens: (input, existingId) =>
        runMutation(
          'No se pudo guardar el lente.',
          () => saveLensUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveAccessory: (input, existingId) =>
        runMutation(
          'No se pudo guardar el accesorio.',
          () => saveAccessoryUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      saveKit: (input, existingId) =>
        runMutation(
          'No se pudo guardar el Kit.',
          () => saveKitUseCase(get().dataset, get().deps, input, existingId),
          (result) => ({ dataset: result.dataset }),
        ),

      toggleGearOrKitStatus: (key, id, nextStatus) =>
        runMutation(
          'No se pudo actualizar el estado del equipo o Kit.',
          () => toggleGearOrKitStatusUseCase(get().dataset, get().deps, key, id, nextStatus),
          (result) => ({ dataset: result.dataset }),
        ),

      // Rollos, sesiones y exposiciones
      createFilmRoll: (input) =>
        runMutation(
          'No se pudo dar de alta el rollo o placa.',
          () => createFilmRollUseCase(get().dataset, get().deps, input),
          (result) => ({ dataset: result.dataset }),
        ),

      archiveFilmRoll: (rollId, reason) =>
        runMutation(
          'No se pudo archivar el rollo o placa.',
          () => archiveFilmRollUseCase(get().dataset, get().deps, rollId, reason),
          (result) => ({ dataset: result.dataset }),
        ),

      startPhotoSession: (input) =>
        runMutation(
          'No se pudo iniciar la sesión fotográfica.',
          () => startPhotoSessionUseCase(get().dataset, get().deps, input),
          (result) => ({ dataset: result.dataset }),
        ),

      finishPhotoSession: (sessionId) =>
        runMutation(
          'No se pudo finalizar la sesión fotográfica.',
          () => finishPhotoSessionUseCase(get().dataset, get().deps, sessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      archivePhotoSession: (sessionId, archived) =>
        runMutation(
          'No se pudo actualizar el estado de archivo de la sesión.',
          () =>
            archivePhotoSessionUseCase(get().dataset, get().deps, sessionId, archived),
          (result) => ({ dataset: result.dataset }),
        ),

      addExposure: (sessionId, input) =>
        runMutation(
          'No se pudo registrar la exposición.',
          () => addExposureUseCase(get().dataset, get().deps, sessionId, input),
          (result) => ({ dataset: result.dataset }),
        ),

      updateExposure: (exposureId, input) =>
        runMutation(
          'No se pudo actualizar la exposición.',
          () => updateExposureUseCase(get().dataset, get().deps, exposureId, input),
          (result) => ({ dataset: result.dataset }),
        ),

      annulExposure: (exposureId) =>
        runMutation(
          'No se pudo anular la exposición.',
          () => annulExposureUseCase(get().dataset, get().deps, exposureId),
          (result) => ({ dataset: result.dataset }),
        ),

      // Revelado casero y temporizador
      createDevSession: (input) =>
        runMutation(
          'No se pudo crear la sesión de revelado.',
          () => createDevSessionUseCase(get().dataset, get().deps, input),
          (result) => ({
            dataset: result.dataset,
            activeDevSessionId:
              result.devSession.mode === 'Temporizador'
                ? result.devSession.id
                : get().activeDevSessionId,
          }),
        ),

      startDevTimer: (devSessionId) =>
        runMutation(
          'No se pudo iniciar el temporizador de revelado.',
          () => startDevSessionTimerUseCase(get().dataset, get().deps, devSessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      pauseDevTimer: (devSessionId) =>
        runMutation(
          'No se pudo pausar el temporizador de revelado.',
          () => pauseDevSessionTimerUseCase(get().dataset, get().deps, devSessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      resumeDevTimer: (devSessionId) =>
        runMutation(
          'No se pudo reanudar el temporizador de revelado.',
          () => resumeDevSessionTimerUseCase(get().dataset, get().deps, devSessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      advanceDevTimerStep: (devSessionId) =>
        runMutation(
          'No se pudo avanzar al siguiente paso de revelado.',
          () => advanceDevSessionStepUseCase(get().dataset, get().deps, devSessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      skipDevTimerStep: (devSessionId) =>
        runMutation(
          'No se pudo saltar el paso actual de revelado.',
          () => skipDevSessionStepUseCase(get().dataset, get().deps, devSessionId),
          (result) => ({ dataset: result.dataset }),
        ),

      completeDevSession: (devSessionId, resultNotes) =>
        runMutation(
          'No se pudo completar la sesión de revelado.',
          () =>
            completeDevSessionUseCase(
              get().dataset,
              get().deps,
              devSessionId,
              resultNotes,
            ),
          (result) => ({
            dataset: result.dataset,
            activeDevSessionId:
              get().activeDevSessionId === devSessionId
                ? null
                : get().activeDevSessionId,
          }),
        ),

      // Respaldo y restauración JSON
      exportBackup: () => {
        try {
          return exportBackupUseCase(get().dataset, get().deps);
        } catch (error) {
          set({
            errorMessage: formatErrorMessage(
              error,
              'No se pudo exportar el respaldo JSON.',
            ),
          });
          throw error;
        }
      },

      inspectBackupFile: async (file) => {
        try {
          return await inspectBackupFileUseCase(file, get().deps);
        } catch (error) {
          set({
            errorMessage: formatErrorMessage(
              error,
              'No se pudo leer o validar el archivo de respaldo.',
            ),
          });
          throw error;
        }
      },

      restoreBackup: (rawJsonOrValidation) =>
        runMutation(
          'No se pudo restaurar el respaldo JSON.',
          () => restoreBackupUseCase(rawJsonOrValidation, get().deps),
          (dataset) => ({
            dataset,
            activeDevSessionId: selectActiveDevSession(dataset)?.id ?? null,
            selectedSessionId: null,
          }),
        ),
    };
  });
}

/**
 * Instancia global singleton del store de Camera Studio para la UI.
 * @see REQ-001, REQ-025, REQ-039, NFR-005
 */
export const useCameraStudioStore: UseBoundStore<StoreApi<CameraStudioState>> =
  createCameraStudioStore();
