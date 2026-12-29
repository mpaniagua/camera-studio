import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  Aperture,
  Camera,
  Lock,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import { selectFilteredGear } from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import {
  isBodyStructurallyLocked,
  isLensStructurallyLocked,
  type AccessoryInput,
  type CameraBodyInput,
  type LensInput,
} from '../../domain/gearRules';
import type {
  Accessory,
  BodyTechnology,
  CameraBody,
  CameraType,
  EntityId,
  FocusType,
  Lens,
  RecordStatus,
} from '../../domain/types';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';

type GearSubTab = 'bodies' | 'lenses' | 'accessories';

const CAMERA_TYPE_OPTIONS: readonly CameraType[] = [
  'SLR',
  'TLR',
  'Rangefinder',
  'Point & Shoot',
  'DSLR',
  'Mirrorless',
  'Gran Formato',
  'Otra',
];

const FOCUS_TYPE_OPTIONS: readonly FocusType[] = ['MF', 'AF'];

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 ' +
  'placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

const LABEL_CLASS = 'block text-sm font-medium text-slate-200';

const SUBTAB_LABELS: Readonly<Record<GearSubTab, string>> = {
  bodies: 'Cuerpos',
  lenses: 'Lentes',
  accessories: 'Accesorios',
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function formatFocalLength(lens: Lens): string {
  if (lens.focalLengthMinMm === lens.focalLengthMaxMm) {
    return `${lens.focalLengthMinMm} mm`;
  }
  return `${lens.focalLengthMinMm}–${lens.focalLengthMaxMm} mm`;
}

function formatAperture(maxAperture: number, minAperture: number | null): string {
  if (minAperture !== null) {
    return `f/${maxAperture}–f/${minAperture}`;
  }
  return `f/${maxAperture}`;
}

function parsePositiveNumber(raw: string, fieldLabel: string): number {
  const trimmed = raw.trim().replace(',', '.');
  const value = Number(trimmed);
  if (trimmed.length === 0 || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${fieldLabel} debe ser un número positivo válido.`);
  }
  return value;
}

function parseOptionalPositiveNumber(
  raw: string,
  fieldLabel: string,
): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed.length === 0) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${fieldLabel} debe ser un número positivo válido.`);
  }
  return value;
}

interface ArchiveTarget {
  readonly key: 'cameraBodies' | 'lenses' | 'accessories';
  readonly id: EntityId;
  readonly label: string;
}

interface BodyFormState {
  readonly brand: string;
  readonly model: string;
  readonly nickname: string;
  readonly serialNumber: string;
  readonly cameraType: CameraType;
  readonly technology: BodyTechnology;
  readonly compatibleFormatIds: readonly EntityId[];
  readonly interchangeableLens: boolean;
  readonly mountId: EntityId;
  readonly fixedFocalLengthMm: string;
  readonly fixedMaxAperture: string;
  readonly notes: string;
}

interface LensFormState {
  readonly brand: string;
  readonly model: string;
  readonly focalLengthMinMm: string;
  readonly focalLengthMaxMm: string;
  readonly maxAperture: string;
  readonly minAperture: string;
  readonly mountId: EntityId;
  readonly focusType: FocusType;
  readonly filterDiameterMm: string;
  readonly notes: string;
}

interface AccessoryFormState {
  readonly name: string;
  readonly accessoryTypeId: EntityId;
  readonly compatibleBodyIds: readonly EntityId[];
  readonly notes: string;
}

function createInitialBodyForm(
  existing: CameraBody | null,
  defaultMountId: EntityId,
): BodyFormState {
  if (existing !== null) {
    return {
      brand: existing.brand,
      model: existing.model,
      nickname: existing.nickname,
      serialNumber: existing.serialNumber,
      cameraType: existing.cameraType,
      technology: existing.technology,
      compatibleFormatIds: existing.compatibleFormatIds,
      interchangeableLens: existing.interchangeableLens,
      mountId: existing.mountId ?? defaultMountId,
      fixedFocalLengthMm:
        existing.fixedLens !== null
          ? String(existing.fixedLens.focalLengthMm)
          : '',
      fixedMaxAperture:
        existing.fixedLens !== null
          ? String(existing.fixedLens.maxAperture)
          : '',
      notes: existing.notes,
    };
  }
  return {
    brand: '',
    model: '',
    nickname: '',
    serialNumber: '',
    cameraType: 'SLR',
    technology: 'Analógica',
    compatibleFormatIds: [],
    interchangeableLens: true,
    mountId: defaultMountId,
    fixedFocalLengthMm: '',
    fixedMaxAperture: '',
    notes: '',
  };
}

function createInitialLensForm(
  existing: Lens | null,
  defaultMountId: EntityId,
): LensFormState {
  if (existing !== null) {
    return {
      brand: existing.brand,
      model: existing.model,
      focalLengthMinMm: String(existing.focalLengthMinMm),
      focalLengthMaxMm: String(existing.focalLengthMaxMm),
      maxAperture: String(existing.maxAperture),
      minAperture:
        existing.minAperture !== null ? String(existing.minAperture) : '',
      mountId: existing.mountId,
      focusType: existing.focusType,
      filterDiameterMm:
        existing.filterDiameterMm !== null
          ? String(existing.filterDiameterMm)
          : '',
      notes: existing.notes,
    };
  }
  return {
    brand: '',
    model: '',
    focalLengthMinMm: '',
    focalLengthMaxMm: '',
    maxAperture: '',
    minAperture: '',
    mountId: defaultMountId,
    focusType: 'MF',
    filterDiameterMm: '',
    notes: '',
  };
}

function createInitialAccessoryForm(
  existing: Accessory | null,
  defaultTypeId: EntityId,
): AccessoryFormState {
  if (existing !== null) {
    return {
      name: existing.name,
      accessoryTypeId: existing.accessoryTypeId,
      compatibleBodyIds: existing.compatibleBodyIds,
      notes: existing.notes,
    };
  }
  return {
    name: '',
    accessoryTypeId: defaultTypeId,
    compatibleBodyIds: [],
    notes: '',
  };
}

/**
 * Vista de gestión del inventario personal de equipo propio (Cuerpos, Lentes y
 * Accesorios) con filtros en memoria, protección de campos estructurales y
 * archivo reversible sin borrado físico.
 * @see REQ-008..REQ-013 (AC-008.1..AC-013.1), NFR-004, NFR-008
 */
export function GearView() {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const saveCameraBody = useCameraStudioStore((state) => state.saveCameraBody);
  const saveLens = useCameraStudioStore((state) => state.saveLens);
  const saveAccessory = useCameraStudioStore((state) => state.saveAccessory);
  const toggleGearOrKitStatus = useCameraStudioStore(
    (state) => state.toggleGearOrKitStatus,
  );

  const [activeSubTab, setActiveSubTab] = useState<GearSubTab>('bodies');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RecordStatus | 'all'>('Activo');
  const [technologyFilter, setTechnologyFilter] = useState<
    BodyTechnology | 'all'
  >('all');
  const [mountFilter, setMountFilter] = useState<EntityId | 'all'>('all');
  const [accessoryTypeFilter, setAccessoryTypeFilter] = useState<
    EntityId | 'all'
  >('all');
  const [compatibleBodyFilter, setCompatibleBodyFilter] = useState<
    EntityId | 'all'
  >('all');

  const [viewError, setViewError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);

  // Estado modal de Cuerpo
  const [bodyModalOpen, setBodyModalOpen] = useState(false);
  const [editingBody, setEditingBody] = useState<CameraBody | null>(null);
  const [bodyForm, setBodyForm] = useState<BodyFormState>(() =>
    createInitialBodyForm(null, ''),
  );
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [bodySaving, setBodySaving] = useState(false);

  // Estado modal de Lente
  const [lensModalOpen, setLensModalOpen] = useState(false);
  const [editingLens, setEditingLens] = useState<Lens | null>(null);
  const [lensForm, setLensForm] = useState<LensFormState>(() =>
    createInitialLensForm(null, ''),
  );
  const [lensError, setLensError] = useState<string | null>(null);
  const [lensSaving, setLensSaving] = useState(false);

  // Estado modal de Accesorio
  const [accessoryModalOpen, setAccessoryModalOpen] = useState(false);
  const [editingAccessory, setEditingAccessory] = useState<Accessory | null>(
    null,
  );
  const [accessoryForm, setAccessoryForm] = useState<AccessoryFormState>(() =>
    createInitialAccessoryForm(null, ''),
  );
  const [accessoryError, setAccessoryError] = useState<string | null>(null);
  const [accessorySaving, setAccessorySaving] = useState(false);

  const filteredGear = useMemo(
    () =>
      selectFilteredGear(dataset, {
        query,
        status: statusFilter,
        technology: activeSubTab === 'bodies' ? technologyFilter : 'all',
        mountId: activeSubTab !== 'accessories' ? mountFilter : 'all',
        accessoryTypeId:
          activeSubTab === 'accessories' ? accessoryTypeFilter : 'all',
        compatibleBodyId:
          activeSubTab === 'accessories' ? compatibleBodyFilter : 'all',
      }),
    [
      dataset,
      query,
      statusFilter,
      activeSubTab,
      technologyFilter,
      mountFilter,
      accessoryTypeFilter,
      compatibleBodyFilter,
    ],
  );

  const mountById = useMemo(
    () => new Map(dataset.lensMounts.map((mount) => [mount.id, mount])),
    [dataset.lensMounts],
  );
  const formatById = useMemo(
    () => new Map(dataset.negativeFormats.map((format) => [format.id, format])),
    [dataset.negativeFormats],
  );
  const accessoryTypeById = useMemo(
    () =>
      new Map(dataset.accessoryTypes.map((type) => [type.id, type])),
    [dataset.accessoryTypes],
  );
  const bodyById = useMemo(
    () => new Map(dataset.cameraBodies.map((body) => [body.id, body])),
    [dataset.cameraBodies],
  );

  const activeMounts = useMemo(
    () => dataset.lensMounts.filter((mount) => mount.status === 'Activo'),
    [dataset.lensMounts],
  );
  const activeAccessoryTypes = useMemo(
    () => dataset.accessoryTypes.filter((type) => type.status === 'Activo'),
    [dataset.accessoryTypes],
  );

  const bodyLocked = useMemo(
    () =>
      editingBody !== null
        ? isBodyStructurallyLocked(
            editingBody.id,
            dataset.kits,
            dataset.photoSessions,
          )
        : false,
    [editingBody, dataset.kits, dataset.photoSessions],
  );

  const lensLocked = useMemo(
    () =>
      editingLens !== null
        ? isLensStructurallyLocked(
            editingLens.id,
            dataset.kits,
            dataset.exposures,
          )
        : false,
    [editingLens, dataset.kits, dataset.exposures],
  );

  const availableBodyFormats = useMemo(() => {
    const existingIds = new Set(editingBody?.compatibleFormatIds ?? []);
    return dataset.negativeFormats.filter((format) => {
      const coherent =
        bodyForm.technology === 'Digital'
          ? format.category === 'Digital'
          : format.category !== 'Digital';
      if (!coherent) {
        return false;
      }
      return format.status === 'Activo' || existingIds.has(format.id);
    });
  }, [dataset.negativeFormats, bodyForm.technology, editingBody]);

  const bodyMountOptions = useMemo(() => {
    const currentMountId = editingBody?.mountId ?? null;
    return dataset.lensMounts.filter(
      (mount) => mount.status === 'Activo' || mount.id === currentMountId,
    );
  }, [dataset.lensMounts, editingBody]);

  const lensMountOptions = useMemo(() => {
    const currentMountId = editingLens?.mountId ?? null;
    return dataset.lensMounts.filter(
      (mount) => mount.status === 'Activo' || mount.id === currentMountId,
    );
  }, [dataset.lensMounts, editingLens]);

  const accessoryTypeOptions = useMemo(() => {
    const currentTypeId = editingAccessory?.accessoryTypeId ?? null;
    return dataset.accessoryTypes.filter(
      (type) => type.status === 'Activo' || type.id === currentTypeId,
    );
  }, [dataset.accessoryTypes, editingAccessory]);

  const accessoryBodyOptions = useMemo(() => {
    const existingIds = new Set(editingAccessory?.compatibleBodyIds ?? []);
    return dataset.cameraBodies.filter(
      (body) => body.status === 'Activo' || existingIds.has(body.id),
    );
  }, [dataset.cameraBodies, editingAccessory]);

  // Handlers de apertura de modales
  const openCreateBody = () => {
    setEditingBody(null);
    setBodyForm(createInitialBodyForm(null, activeMounts[0]?.id ?? ''));
    setBodyError(null);
    setBodyModalOpen(true);
  };

  const openEditBody = (body: CameraBody) => {
    setEditingBody(body);
    setBodyForm(createInitialBodyForm(body, activeMounts[0]?.id ?? ''));
    setBodyError(null);
    setBodyModalOpen(true);
  };

  const openCreateLens = () => {
    setEditingLens(null);
    setLensForm(createInitialLensForm(null, activeMounts[0]?.id ?? ''));
    setLensError(null);
    setLensModalOpen(true);
  };

  const openEditLens = (lens: Lens) => {
    setEditingLens(lens);
    setLensForm(createInitialLensForm(lens, activeMounts[0]?.id ?? ''));
    setLensError(null);
    setLensModalOpen(true);
  };

  const openCreateAccessory = () => {
    setEditingAccessory(null);
    setAccessoryForm(
      createInitialAccessoryForm(null, activeAccessoryTypes[0]?.id ?? ''),
    );
    setAccessoryError(null);
    setAccessoryModalOpen(true);
  };

  const openEditAccessory = (accessory: Accessory) => {
    setEditingAccessory(accessory);
    setAccessoryForm(
      createInitialAccessoryForm(accessory, activeAccessoryTypes[0]?.id ?? ''),
    );
    setAccessoryError(null);
    setAccessoryModalOpen(true);
  };

  const handlePrimaryCreate = () => {
    if (activeSubTab === 'bodies') {
      openCreateBody();
    } else if (activeSubTab === 'lenses') {
      openCreateLens();
    } else {
      openCreateAccessory();
    }
  };

  // Guardado de Cuerpo
  const handleSaveBody = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBodyError(null);
    setBodySaving(true);
    try {
      const payload: CameraBodyInput = {
        brand: bodyForm.brand,
        model: bodyForm.model,
        nickname: bodyForm.nickname,
        serialNumber: bodyForm.serialNumber,
        cameraType: bodyForm.cameraType,
        technology: bodyForm.technology,
        compatibleFormatIds: bodyForm.compatibleFormatIds,
        interchangeableLens: bodyForm.interchangeableLens,
        mountId: bodyForm.interchangeableLens
          ? bodyForm.mountId.trim() || null
          : null,
        fixedLens: bodyForm.interchangeableLens
          ? null
          : {
              focalLengthMm: parsePositiveNumber(
                bodyForm.fixedFocalLengthMm,
                'La distancia focal del lente fijo',
              ),
              maxAperture: parsePositiveNumber(
                bodyForm.fixedMaxAperture,
                'La apertura máxima del lente fijo',
              ),
            },
        notes: bodyForm.notes,
      };
      await saveCameraBody(payload, editingBody?.id);
      setBodyModalOpen(false);
    } catch (error) {
      setBodyError(
        getErrorMessage(error, 'No se pudo guardar el cuerpo o cámara.'),
      );
    } finally {
      setBodySaving(false);
    }
  };

  // Guardado de Lente
  const handleSaveLens = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLensError(null);
    setLensSaving(true);
    try {
      const focalMin = parsePositiveNumber(
        lensForm.focalLengthMinMm,
        'La distancia focal mínima',
      );
      const focalMax = parsePositiveNumber(
        lensForm.focalLengthMaxMm,
        'La distancia focal máxima',
      );
      const payload: LensInput = {
        brand: lensForm.brand,
        model: lensForm.model,
        focalLengthMinMm: focalMin,
        focalLengthMaxMm: focalMax,
        maxAperture: parsePositiveNumber(
          lensForm.maxAperture,
          'La apertura máxima',
        ),
        minAperture: parseOptionalPositiveNumber(
          lensForm.minAperture,
          'La apertura mínima',
        ),
        mountId: lensForm.mountId,
        focusType: lensForm.focusType,
        filterDiameterMm: parseOptionalPositiveNumber(
          lensForm.filterDiameterMm,
          'El diámetro de filtro',
        ),
        notes: lensForm.notes,
      };
      await saveLens(payload, editingLens?.id);
      setLensModalOpen(false);
    } catch (error) {
      setLensError(getErrorMessage(error, 'No se pudo guardar el lente.'));
    } finally {
      setLensSaving(false);
    }
  };

  // Guardado de Accesorio
  const handleSaveAccessory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccessoryError(null);
    setAccessorySaving(true);
    try {
      const payload: AccessoryInput = {
        name: accessoryForm.name,
        accessoryTypeId: accessoryForm.accessoryTypeId,
        compatibleBodyIds: accessoryForm.compatibleBodyIds,
        notes: accessoryForm.notes,
      };
      await saveAccessory(payload, editingAccessory?.id);
      setAccessoryModalOpen(false);
    } catch (error) {
      setAccessoryError(
        getErrorMessage(error, 'No se pudo guardar el accesorio.'),
      );
    } finally {
      setAccessorySaving(false);
    }
  };

  // Archivo y reactivación (INV-07: sin borrado físico)
  const handleConfirmArchive = async () => {
    if (archiveTarget === null) {
      return;
    }
    setArchiveBusy(true);
    setViewError(null);
    try {
      await toggleGearOrKitStatus(
        archiveTarget.key,
        archiveTarget.id,
        'Archivado',
      );
      setArchiveTarget(null);
    } catch (error) {
      setViewError(
        getErrorMessage(error, 'No se pudo archivar el registro seleccionado.'),
      );
      setArchiveTarget(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleReactivate = async (
    key: 'cameraBodies' | 'lenses' | 'accessories',
    id: EntityId,
  ) => {
    setViewError(null);
    try {
      await toggleGearOrKitStatus(key, id, 'Activo');
    } catch (error) {
      setViewError(
        getErrorMessage(
          error,
          'No se pudo reactivar el registro seleccionado.',
        ),
      );
    }
  };

  const toggleBodyFormat = (formatId: EntityId) => {
    setBodyForm((prev) => {
      const exists = prev.compatibleFormatIds.includes(formatId);
      return {
        ...prev,
        compatibleFormatIds: exists
          ? prev.compatibleFormatIds.filter((id) => id !== formatId)
          : [...prev.compatibleFormatIds, formatId],
      };
    });
  };

  const toggleAccessoryCompatibleBody = (bodyId: EntityId) => {
    setAccessoryForm((prev) => {
      const exists = prev.compatibleBodyIds.includes(bodyId);
      return {
        ...prev,
        compatibleBodyIds: exists
          ? prev.compatibleBodyIds.filter((id) => id !== bodyId)
          : [...prev.compatibleBodyIds, bodyId],
      };
    });
  };

  const primaryCreateLabel =
    activeSubTab === 'bodies'
      ? 'Nuevo cuerpo'
      : activeSubTab === 'lenses'
        ? 'Nuevo lente'
        : 'Nuevo accesorio';

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('Activo');
    setTechnologyFilter('all');
    setMountFilter('all');
    setAccessoryTypeFilter('all');
    setCompatibleBodyFilter('all');
  };

  const hasActiveFilters =
    query.trim().length > 0 ||
    statusFilter !== 'Activo' ||
    (activeSubTab === 'bodies' && technologyFilter !== 'all') ||
    (activeSubTab !== 'accessories' && mountFilter !== 'all') ||
    (activeSubTab === 'accessories' &&
      (accessoryTypeFilter !== 'all' || compatibleBodyFilter !== 'all'));

  return (
    <section
      aria-label="Inventario de equipo propio"
      className="mx-auto w-full max-w-6xl space-y-5 min-w-0"
    >
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-50 sm:text-2xl">
            Inventario de equipo
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Administra tus cuerpos, lentes y accesorios con compatibilidad
            explícita y archivo sin borrado físico.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={handlePrimaryCreate}
          className="shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{primaryCreateLabel}</span>
        </Button>
      </div>

      {viewError ? (
        <ErrorBanner message={viewError} onDismiss={() => setViewError(null)} />
      ) : null}

      {/* Subpestañas */}
      <div
        role="tablist"
        aria-label="Categorías de equipo"
        className="flex flex-wrap gap-2 border-b border-slate-800 pb-3"
      >
        {(['bodies', 'lenses', 'accessories'] as const).map((tab) => {
          const isActive = activeSubTab === tab;
          const count =
            tab === 'bodies'
              ? filteredGear.bodies.length
              : tab === 'lenses'
                ? filteredGear.lenses.length
                : filteredGear.accessories.length;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveSubTab(tab)}
              className={[
                'inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                isActive
                  ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-slate-100',
              ].join(' ')}
            >
              {tab === 'bodies' ? (
                <Camera className="h-4 w-4" aria-hidden="true" />
              ) : tab === 'lenses' ? (
                <Aperture className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Package className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{SUBTAB_LABELS[tab]}</span>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-200">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filtros */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 sm:col-span-2 lg:col-span-1">
            <label htmlFor="gear-search" className={LABEL_CLASS}>
              Buscar
            </label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="gear-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Marca, modelo, serie o nota…"
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>
          </div>

          <div className="min-w-0">
            <label htmlFor="gear-status-filter" className={LABEL_CLASS}>
              Estado
            </label>
            <select
              id="gear-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as RecordStatus | 'all')
              }
              className={`${INPUT_CLASS} mt-1`}
            >
              <option value="Activo">Activos</option>
              <option value="Archivado">Archivados</option>
              <option value="all">Todos</option>
            </select>
          </div>

          {activeSubTab === 'bodies' ? (
            <div className="min-w-0">
              <label htmlFor="gear-technology-filter" className={LABEL_CLASS}>
                Tecnología
              </label>
              <select
                id="gear-technology-filter"
                value={technologyFilter}
                onChange={(event) =>
                  setTechnologyFilter(
                    event.target.value as BodyTechnology | 'all',
                  )
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="all">Todas</option>
                <option value="Analógica">Analógica</option>
                <option value="Digital">Digital</option>
              </select>
            </div>
          ) : null}

          {activeSubTab !== 'accessories' ? (
            <div className="min-w-0">
              <label htmlFor="gear-mount-filter" className={LABEL_CLASS}>
                Montura
              </label>
              <select
                id="gear-mount-filter"
                value={mountFilter}
                onChange={(event) => setMountFilter(event.target.value)}
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="all">Todas</option>
                {dataset.lensMounts.map((mount) => (
                  <option key={mount.id} value={mount.id}>
                    {mount.name}
                    {mount.status === 'Archivado' ? ' (Archivada)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {activeSubTab === 'accessories' ? (
            <>
              <div className="min-w-0">
                <label htmlFor="gear-acctypes-filter" className={LABEL_CLASS}>
                  Tipo de accesorio
                </label>
                <select
                  id="gear-acctypes-filter"
                  value={accessoryTypeFilter}
                  onChange={(event) =>
                    setAccessoryTypeFilter(event.target.value)
                  }
                  className={`${INPUT_CLASS} mt-1`}
                >
                  <option value="all">Todos</option>
                  {dataset.accessoryTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}
                      {type.status === 'Archivado' ? ' (Archivado)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="gear-compat-body-filter" className={LABEL_CLASS}>
                  Compatible con cuerpo
                </label>
                <select
                  id="gear-compat-body-filter"
                  value={compatibleBodyFilter}
                  onChange={(event) =>
                    setCompatibleBodyFilter(event.target.value)
                  }
                  className={`${INPUT_CLASS} mt-1`}
                >
                  <option value="all">Todos</option>
                  {dataset.cameraBodies.map((body) => (
                    <option key={body.id} value={body.id}>
                      {body.brand} {body.model}
                      {body.nickname ? ` (${body.nickname})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
        </div>

        {hasActiveFilters ? (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" onClick={resetFilters}>
              Limpiar filtros
            </Button>
          </div>
        ) : null}
      </div>

      {/* Listado de Cuerpos */}
      {activeSubTab === 'bodies' ? (
        filteredGear.bodies.length === 0 ? (
          <EmptyState
            icon={<Camera className="h-6 w-6" aria-hidden="true" />}
            title="No se encontraron cuerpos"
            description={
              hasActiveFilters
                ? 'Ajusta los filtros de búsqueda para ver otros resultados.'
                : 'Registra tu primera cámara analógica o digital para armar Kits y sesiones.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="secondary" onClick={resetFilters}>
                  Limpiar filtros
                </Button>
              ) : (
                <Button variant="primary" onClick={openCreateBody}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Nuevo cuerpo</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredGear.bodies.map((body) => {
              const locked = isBodyStructurallyLocked(
                body.id,
                dataset.kits,
                dataset.photoSessions,
              );
              const mountName =
                body.mountId !== null
                  ? (mountById.get(body.mountId)?.name ?? 'Montura desconocida')
                  : null;
              const formatNames = body.compatibleFormatIds
                .map((id) => formatById.get(id)?.name ?? id)
                .join(', ');

              return (
                <article
                  key={body.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-900 p-4 min-w-0"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-slate-50 break-words">
                          {body.brand} {body.model}
                        </h2>
                        {body.nickname ? (
                          <p className="text-sm text-amber-300 break-words">
                            “{body.nickname}”
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={body.technology} />
                        <StatusBadge status={body.status} />
                      </div>
                    </div>

                    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-slate-400">Tipo</dt>
                        <dd className="text-slate-100">{body.cameraType}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Óptica</dt>
                        <dd className="text-slate-100 break-words">
                          {body.interchangeableLens
                            ? `Intercambiable (${mountName ?? '—'})`
                            : body.fixedLens !== null
                              ? `Fijo ${body.fixedLens.focalLengthMm} mm f/${body.fixedLens.maxAperture}`
                              : 'Lente fijo'}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-slate-400">Formatos compatibles</dt>
                        <dd className="text-slate-100 break-words">
                          {formatNames || '—'}
                        </dd>
                      </div>
                      {body.serialNumber ? (
                        <div>
                          <dt className="text-slate-400">N.º de serie</dt>
                          <dd className="font-mono text-xs text-slate-200 break-all">
                            {body.serialNumber}
                          </dd>
                        </div>
                      ) : null}
                    </dl>

                    {locked ? (
                      <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700/60 bg-amber-950/50 px-2.5 py-1 text-xs text-amber-200">
                        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Estructura protegida (en uso en Kits o Sesiones)
                        </span>
                      </p>
                    ) : null}

                    {body.notes ? (
                      <p className="text-sm text-slate-300 break-words">
                        {body.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                    <Button
                      variant="secondary"
                      onClick={() => openEditBody(body)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>Editar</span>
                    </Button>
                    {body.status === 'Activo' ? (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setArchiveTarget({
                            key: 'cameraBodies',
                            id: body.id,
                            label: `${body.brand} ${body.model}`,
                          })
                        }
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        <span>Archivar</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void handleReactivate('cameraBodies', body.id)
                        }
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>Reactivar</span>
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {/* Listado de Lentes */}
      {activeSubTab === 'lenses' ? (
        filteredGear.lenses.length === 0 ? (
          <EmptyState
            icon={<Aperture className="h-6 w-6" aria-hidden="true" />}
            title="No se encontraron lentes"
            description={
              hasActiveFilters
                ? 'Ajusta los filtros de búsqueda para ver otros resultados.'
                : 'Agrega tus objetivos fijos o zoom para vincularlos a tus Kits.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="secondary" onClick={resetFilters}>
                  Limpiar filtros
                </Button>
              ) : (
                <Button variant="primary" onClick={openCreateLens}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Nuevo lente</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredGear.lenses.map((lens) => {
              const locked = isLensStructurallyLocked(
                lens.id,
                dataset.kits,
                dataset.exposures,
              );
              const mountName =
                mountById.get(lens.mountId)?.name ?? 'Montura desconocida';

              return (
                <article
                  key={lens.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-900 p-4 min-w-0"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-slate-50 break-words">
                          {lens.brand} {lens.model}
                        </h2>
                        <p className="text-sm text-amber-300">
                          {formatFocalLength(lens)}{' '}
                          {formatAperture(lens.maxAperture, lens.minAperture)}
                        </p>
                      </div>
                      <StatusBadge status={lens.status} />
                    </div>

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                      <div>
                        <dt className="text-slate-400">Montura</dt>
                        <dd className="text-slate-100 break-words">
                          {mountName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Enfoque</dt>
                        <dd className="text-slate-100">{lens.focusType}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Filtro</dt>
                        <dd className="text-slate-100">
                          {lens.filterDiameterMm !== null
                            ? `Ø ${lens.filterDiameterMm} mm`
                            : '—'}
                        </dd>
                      </div>
                    </dl>

                    {locked ? (
                      <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700/60 bg-amber-950/50 px-2.5 py-1 text-xs text-amber-200">
                        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Montura protegida (en uso en Kits o Exposiciones)
                        </span>
                      </p>
                    ) : null}

                    {lens.notes ? (
                      <p className="text-sm text-slate-300 break-words">
                        {lens.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                    <Button
                      variant="secondary"
                      onClick={() => openEditLens(lens)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>Editar</span>
                    </Button>
                    {lens.status === 'Activo' ? (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setArchiveTarget({
                            key: 'lenses',
                            id: lens.id,
                            label: `${lens.brand} ${lens.model}`,
                          })
                        }
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        <span>Archivar</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() => void handleReactivate('lenses', lens.id)}
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>Reactivar</span>
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {/* Listado de Accesorios */}
      {activeSubTab === 'accessories' ? (
        filteredGear.accessories.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" aria-hidden="true" />}
            title="No se encontraron accesorios"
            description={
              hasActiveFilters
                ? 'Ajusta los filtros de búsqueda para ver otros resultados.'
                : 'Registra filtros, empuñaduras, flashes u otros accesorios y asigna sus cuerpos compatibles.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="secondary" onClick={resetFilters}>
                  Limpiar filtros
                </Button>
              ) : (
                <Button variant="primary" onClick={openCreateAccessory}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Nuevo accesorio</span>
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredGear.accessories.map((accessory) => {
              const typeName =
                accessoryTypeById.get(accessory.accessoryTypeId)?.name ??
                'Tipo desconocido';
              const compatibleBodyLabels = accessory.compatibleBodyIds.map(
                (id) => {
                  const body = bodyById.get(id);
                  if (!body) {
                    return id;
                  }
                  return body.nickname
                    ? `${body.brand} ${body.model} (${body.nickname})`
                    : `${body.brand} ${body.model}`;
                },
              );

              return (
                <article
                  key={accessory.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-900 p-4 min-w-0"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-slate-50 break-words">
                          {accessory.name}
                        </h2>
                        <p className="text-sm text-amber-300 break-words">
                          {typeName}
                        </p>
                      </div>
                      <StatusBadge status={accessory.status} />
                    </div>

                    <div className="text-sm">
                      <p className="text-slate-400">Cuerpos compatibles</p>
                      {compatibleBodyLabels.length === 0 ? (
                        <p className="mt-0.5 text-slate-300 italic">
                          Ningún cuerpo compatible asignado.
                        </p>
                      ) : (
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {compatibleBodyLabels.map((label) => (
                            <li
                              key={label}
                              className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-200 break-words"
                            >
                              {label}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {accessory.notes ? (
                      <p className="text-sm text-slate-300 break-words">
                        {accessory.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                    <Button
                      variant="secondary"
                      onClick={() => openEditAccessory(accessory)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>Editar</span>
                    </Button>
                    {accessory.status === 'Activo' ? (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setArchiveTarget({
                            key: 'accessories',
                            id: accessory.id,
                            label: accessory.name,
                          })
                        }
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        <span>Archivar</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void handleReactivate('accessories', accessory.id)
                        }
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>Reactivar</span>
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {/* Modal: Cuerpo / Cámara */}
      <Modal
        open={bodyModalOpen}
        title={editingBody ? 'Editar cuerpo / cámara' : 'Nuevo cuerpo / cámara'}
        description="Define la tecnología, formatos compatibles y tipo de óptica del cuerpo."
        onClose={() => setBodyModalOpen(false)}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setBodyModalOpen(false)}
              disabled={bodySaving}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gear-body-form"
              disabled={bodySaving}
            >
              {bodySaving ? 'Guardando…' : 'Guardar cuerpo'}
            </Button>
          </>
        }
      >
        <form
          id="gear-body-form"
          onSubmit={(event) => void handleSaveBody(event)}
          className="space-y-4"
        >
          {bodyError ? (
            <ErrorBanner
              message={bodyError}
              onDismiss={() => setBodyError(null)}
            />
          ) : null}

          {bodyLocked ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-amber-600/70 bg-amber-950/60 p-3 text-sm text-amber-100"
            >
              <Lock
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              <p>
                Este cuerpo ya está referenciado en Kits o Sesiones. Por
                integridad del historial, la <strong>tecnología</strong>, el
                indicador de <strong>lentes intercambiables</strong> y la{' '}
                <strong>montura</strong> están bloqueados.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="body-brand" className={LABEL_CLASS}>
                Marca *
              </label>
              <input
                id="body-brand"
                type="text"
                required
                value={bodyForm.brand}
                onChange={(event) =>
                  setBodyForm((prev) => ({ ...prev, brand: event.target.value }))
                }
                placeholder="Ej. Nikon, Leica, Sony…"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="body-model" className={LABEL_CLASS}>
                Modelo *
              </label>
              <input
                id="body-model"
                type="text"
                required
                value={bodyForm.model}
                onChange={(event) =>
                  setBodyForm((prev) => ({ ...prev, model: event.target.value }))
                }
                placeholder="Ej. FM2n, M6, A7 IV…"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="body-nickname" className={LABEL_CLASS}>
                Apodo
              </label>
              <input
                id="body-nickname"
                type="text"
                value={bodyForm.nickname}
                onChange={(event) =>
                  setBodyForm((prev) => ({
                    ...prev,
                    nickname: event.target.value,
                  }))
                }
                placeholder="Opcional"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="body-serial" className={LABEL_CLASS}>
                Número de serie
              </label>
              <input
                id="body-serial"
                type="text"
                value={bodyForm.serialNumber}
                onChange={(event) =>
                  setBodyForm((prev) => ({
                    ...prev,
                    serialNumber: event.target.value,
                  }))
                }
                placeholder="Opcional"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="body-camera-type" className={LABEL_CLASS}>
                Tipo de cámara *
              </label>
              <select
                id="body-camera-type"
                value={bodyForm.cameraType}
                onChange={(event) =>
                  setBodyForm((prev) => ({
                    ...prev,
                    cameraType: event.target.value as CameraType,
                  }))
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                {CAMERA_TYPE_OPTIONS.map((cameraType) => (
                  <option key={cameraType} value={cameraType}>
                    {cameraType}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="body-technology" className={LABEL_CLASS}>
                Tecnología *
              </label>
              <select
                id="body-technology"
                value={bodyForm.technology}
                disabled={bodyLocked}
                onChange={(event) => {
                  const nextTech = event.target.value as BodyTechnology;
                  setBodyForm((prev) => ({
                    ...prev,
                    technology: nextTech,
                    compatibleFormatIds: prev.compatibleFormatIds.filter(
                      (id) => {
                        const fmt = formatById.get(id);
                        if (!fmt) {
                          return false;
                        }
                        return nextTech === 'Digital'
                          ? fmt.category === 'Digital'
                          : fmt.category !== 'Digital';
                      },
                    ),
                  }));
                }}
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="Analógica">Analógica</option>
                <option value="Digital">Digital</option>
              </select>
            </div>
          </div>

          <fieldset className="space-y-2 rounded-lg border border-slate-700 p-3">
            <legend className="px-1 text-sm font-medium text-slate-200">
              Formatos compatibles * ({bodyForm.technology})
            </legend>
            {availableBodyFormats.length === 0 ? (
              <p className="text-sm text-slate-400">
                No hay formatos activos compatibles con tecnología{' '}
                {bodyForm.technology}.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {availableBodyFormats.map((format) => {
                  const checked = bodyForm.compatibleFormatIds.includes(
                    format.id,
                  );
                  return (
                    <label
                      key={format.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 hover:border-slate-500"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBodyFormat(format.id)}
                        className="h-4 w-4 accent-amber-500"
                      />
                      <span className="min-w-0 break-words">
                        {format.name} ({format.category})
                        {format.status === 'Archivado' ? ' · Archivado' : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className="rounded-lg border border-slate-700 p-3 space-y-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-slate-100">
              <input
                type="checkbox"
                checked={bodyForm.interchangeableLens}
                disabled={bodyLocked}
                onChange={(event) =>
                  setBodyForm((prev) => ({
                    ...prev,
                    interchangeableLens: event.target.checked,
                  }))
                }
                className="h-4 w-4 accent-amber-500 disabled:cursor-not-allowed"
              />
              <span>Acepta lentes intercambiables</span>
            </label>

            {bodyForm.interchangeableLens ? (
              <div>
                <label htmlFor="body-mount" className={LABEL_CLASS}>
                  Montura *
                </label>
                <select
                  id="body-mount"
                  value={bodyForm.mountId}
                  disabled={bodyLocked}
                  onChange={(event) =>
                    setBodyForm((prev) => ({
                      ...prev,
                      mountId: event.target.value,
                    }))
                  }
                  className={`${INPUT_CLASS} mt-1`}
                >
                  <option value="">Selecciona una montura</option>
                  {bodyMountOptions.map((mount) => (
                    <option key={mount.id} value={mount.id}>
                      {mount.name}
                      {mount.status === 'Archivado' ? ' (Archivada)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="body-fixed-focal" className={LABEL_CLASS}>
                    Focal del lente fijo (mm) *
                  </label>
                  <input
                    id="body-fixed-focal"
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    value={bodyForm.fixedFocalLengthMm}
                    onChange={(event) =>
                      setBodyForm((prev) => ({
                        ...prev,
                        fixedFocalLengthMm: event.target.value,
                      }))
                    }
                    placeholder="Ej. 35"
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </div>
                <div>
                  <label htmlFor="body-fixed-aperture" className={LABEL_CLASS}>
                    Apertura máxima (f/) *
                  </label>
                  <input
                    id="body-fixed-aperture"
                    type="number"
                    min="0.5"
                    step="any"
                    required
                    value={bodyForm.fixedMaxAperture}
                    onChange={(event) =>
                      setBodyForm((prev) => ({
                        ...prev,
                        fixedMaxAperture: event.target.value,
                      }))
                    }
                    placeholder="Ej. 2.8"
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="body-notes" className={LABEL_CLASS}>
              Notas
            </label>
            <textarea
              id="body-notes"
              rows={3}
              value={bodyForm.notes}
              onChange={(event) =>
                setBodyForm((prev) => ({ ...prev, notes: event.target.value }))
              }
              placeholder="Estado mecánico, calibración del exposímetro, etc."
              className={`${INPUT_CLASS} mt-1 min-h-20 resize-y`}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Lente */}
      <Modal
        open={lensModalOpen}
        title={editingLens ? 'Editar lente' : 'Nuevo lente'}
        description="Registra la distancia focal, aperturas, montura y tipo de enfoque."
        onClose={() => setLensModalOpen(false)}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setLensModalOpen(false)}
              disabled={lensSaving}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gear-lens-form"
              disabled={lensSaving}
            >
              {lensSaving ? 'Guardando…' : 'Guardar lente'}
            </Button>
          </>
        }
      >
        <form
          id="gear-lens-form"
          onSubmit={(event) => void handleSaveLens(event)}
          className="space-y-4"
        >
          {lensError ? (
            <ErrorBanner
              message={lensError}
              onDismiss={() => setLensError(null)}
            />
          ) : null}

          {lensLocked ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-amber-600/70 bg-amber-950/60 p-3 text-sm text-amber-100"
            >
              <Lock
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              <p>
                Este lente ya está referenciado en Kits o Exposiciones. La{' '}
                <strong>montura</strong> está bloqueada para preservar la
                integridad del historial.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lens-brand" className={LABEL_CLASS}>
                Marca *
              </label>
              <input
                id="lens-brand"
                type="text"
                required
                value={lensForm.brand}
                onChange={(event) =>
                  setLensForm((prev) => ({ ...prev, brand: event.target.value }))
                }
                placeholder="Ej. Nikkor, Zeiss, Sigma…"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-model" className={LABEL_CLASS}>
                Modelo *
              </label>
              <input
                id="lens-model"
                type="text"
                required
                value={lensForm.model}
                onChange={(event) =>
                  setLensForm((prev) => ({ ...prev, model: event.target.value }))
                }
                placeholder="Ej. 50mm f/1.4 AI-S"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-focal-min" className={LABEL_CLASS}>
                Focal mínima (mm) *
              </label>
              <input
                id="lens-focal-min"
                type="number"
                min="0.1"
                step="any"
                required
                value={lensForm.focalLengthMinMm}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    focalLengthMinMm: event.target.value,
                  }))
                }
                placeholder="Ej. 50"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-focal-max" className={LABEL_CLASS}>
                Focal máxima (mm) *
              </label>
              <input
                id="lens-focal-max"
                type="number"
                min="0.1"
                step="any"
                required
                value={lensForm.focalLengthMaxMm}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    focalLengthMaxMm: event.target.value,
                  }))
                }
                placeholder="Igual a mínima si es fijo"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-max-aperture" className={LABEL_CLASS}>
                Apertura máxima (f/) *
              </label>
              <input
                id="lens-max-aperture"
                type="number"
                min="0.5"
                step="any"
                required
                value={lensForm.maxAperture}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    maxAperture: event.target.value,
                  }))
                }
                placeholder="Ej. 1.4"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-min-aperture" className={LABEL_CLASS}>
                Apertura mínima (f/)
              </label>
              <input
                id="lens-min-aperture"
                type="number"
                min="0.5"
                step="any"
                value={lensForm.minAperture}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    minAperture: event.target.value,
                  }))
                }
                placeholder="Opcional (ej. 16)"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="lens-mount" className={LABEL_CLASS}>
                Montura *
              </label>
              <select
                id="lens-mount"
                value={lensForm.mountId}
                disabled={lensLocked}
                required
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    mountId: event.target.value,
                  }))
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="">Selecciona una montura</option>
                {lensMountOptions.map((mount) => (
                  <option key={mount.id} value={mount.id}>
                    {mount.name}
                    {mount.status === 'Archivado' ? ' (Archivada)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lens-focus-type" className={LABEL_CLASS}>
                Tipo de enfoque *
              </label>
              <select
                id="lens-focus-type"
                value={lensForm.focusType}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    focusType: event.target.value as FocusType,
                  }))
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                {FOCUS_TYPE_OPTIONS.map((focusType) => (
                  <option key={focusType} value={focusType}>
                    {focusType === 'MF' ? 'MF (Manual)' : 'AF (Automático)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lens-filter-diameter" className={LABEL_CLASS}>
                Diámetro de filtro (mm)
              </label>
              <input
                id="lens-filter-diameter"
                type="number"
                min="1"
                step="any"
                value={lensForm.filterDiameterMm}
                onChange={(event) =>
                  setLensForm((prev) => ({
                    ...prev,
                    filterDiameterMm: event.target.value,
                  }))
                }
                placeholder="Opcional (ej. 52)"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="lens-notes" className={LABEL_CLASS}>
              Notas
            </label>
            <textarea
              id="lens-notes"
              rows={3}
              value={lensForm.notes}
              onChange={(event) =>
                setLensForm((prev) => ({ ...prev, notes: event.target.value }))
              }
              placeholder="Estado óptico, recubrimiento, accesorios incluidos…"
              className={`${INPUT_CLASS} mt-1 min-h-20 resize-y`}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Accesorio */}
      <Modal
        open={accessoryModalOpen}
        title={editingAccessory ? 'Editar accesorio' : 'Nuevo accesorio'}
        description="Define el tipo de accesorio y los cuerpos compatibles de forma explícita."
        onClose={() => setAccessoryModalOpen(false)}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setAccessoryModalOpen(false)}
              disabled={accessorySaving}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gear-accessory-form"
              disabled={accessorySaving}
            >
              {accessorySaving ? 'Guardando…' : 'Guardar accesorio'}
            </Button>
          </>
        }
      >
        <form
          id="gear-accessory-form"
          onSubmit={(event) => void handleSaveAccessory(event)}
          className="space-y-4"
        >
          {accessoryError ? (
            <ErrorBanner
              message={accessoryError}
              onDismiss={() => setAccessoryError(null)}
            />
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="accessory-name" className={LABEL_CLASS}>
                Nombre *
              </label>
              <input
                id="accessory-name"
                type="text"
                required
                value={accessoryForm.name}
                onChange={(event) =>
                  setAccessoryForm((prev) => ({
                    ...prev,
                    name: event.target.value,
                  }))
                }
                placeholder="Ej. Cable disparador, Empuñadura…"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>

            <div>
              <label htmlFor="accessory-type" className={LABEL_CLASS}>
                Tipo de accesorio *
              </label>
              <select
                id="accessory-type"
                required
                value={accessoryForm.accessoryTypeId}
                onChange={(event) =>
                  setAccessoryForm((prev) => ({
                    ...prev,
                    accessoryTypeId: event.target.value,
                  }))
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="">Selecciona un tipo</option>
                {accessoryTypeOptions.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                    {type.status === 'Archivado' ? ' (Archivado)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="space-y-2 rounded-lg border border-slate-700 p-3">
            <legend className="px-1 text-sm font-medium text-slate-200">
              Cuerpos compatibles
            </legend>
            <p className="text-xs text-slate-300">
              La compatibilidad es explícita: si no seleccionas ningún cuerpo,
              el accesorio no será compatible con ningún cuerpo al armar Kits.
            </p>
            {accessoryBodyOptions.length === 0 ? (
              <p className="text-sm text-slate-400">
                No hay cuerpos registrados todavía.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {accessoryBodyOptions.map((body) => {
                  const checked = accessoryForm.compatibleBodyIds.includes(
                    body.id,
                  );
                  return (
                    <label
                      key={body.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 hover:border-slate-500"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAccessoryCompatibleBody(body.id)}
                        className="h-4 w-4 accent-amber-500"
                      />
                      <span className="min-w-0 break-words">
                        {body.brand} {body.model}
                        {body.nickname ? ` (${body.nickname})` : ''}
                        {body.status === 'Archivado' ? ' · Archivado' : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div>
            <label htmlFor="accessory-notes" className={LABEL_CLASS}>
              Notas
            </label>
            <textarea
              id="accessory-notes"
              rows={3}
              value={accessoryForm.notes}
              onChange={(event) =>
                setAccessoryForm((prev) => ({
                  ...prev,
                  notes: event.target.value,
                }))
              }
              placeholder="Observaciones adicionales…"
              className={`${INPUT_CLASS} mt-1 min-h-20 resize-y`}
            />
          </div>
        </form>
      </Modal>

      {/* Confirmación de archivo */}
      <ConfirmDialog
        open={archiveTarget !== null}
        title="Archivar equipo"
        message={
          archiveTarget ? (
            <>
              ¿Deseas archivar <strong>{archiveTarget.label}</strong>? Dejará de
              aparecer en selectores nuevos, pero permanecerá en tu historial y
              podrás reactivarlo cuando lo necesites.
            </>
          ) : (
            ''
          )
        }
        confirmLabel="Archivar"
        confirmVariant="danger"
        loading={archiveBusy}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </section>
  );
}
