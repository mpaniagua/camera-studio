import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  BookOpen,
  Edit3,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  AnalogFormatCategory,
  DevFormula,
  FilmStock,
  FormatCategory,
  NegativeFormat,
  RecordStatus,
  Supplier,
  SupplierCategory,
} from '../../domain/types';
import type { MasterCatalogKey } from '../../application/catalogUseCases';
import { useCameraStudioStore } from '../../application/store';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';
import { FormulaEditorModal } from './FormulaEditorModal';

type StatusFilter = 'Activo' | 'Archivado' | 'Todos';

type SimpleCatalogKey =
  | 'lensMounts'
  | 'accessoryTypes'
  | 'filmManufacturers'
  | 'devProcesses';

interface CatalogTabMeta {
  readonly key: MasterCatalogKey;
  readonly tabLabel: string;
  readonly heading: string;
  readonly singularLabel: string;
  readonly description: string;
}

const CATALOG_TABS: readonly CatalogTabMeta[] = [
  {
    key: 'negativeFormats',
    tabLabel: 'Formatos',
    heading: 'Formatos de Negativo / Sensor',
    singularLabel: 'formato',
    description:
      'Formatos analógicos y digitales compatibles con tus cuerpos. Los prefijos solo afectan a nuevas altas de película.',
  },
  {
    key: 'lensMounts',
    tabLabel: 'Monturas',
    heading: 'Monturas de Lente',
    singularLabel: 'montura',
    description:
      'Estándares mecánicos o electrónicos usados para validar compatibilidad estricta en Kits.',
  },
  {
    key: 'accessoryTypes',
    tabLabel: 'Accesorios',
    heading: 'Tipos de Accesorios',
    singularLabel: 'tipo de accesorio',
    description:
      'Categorías para clasificar filtros, flashes, disparadores, exposímetros y otros accesorios.',
  },
  {
    key: 'filmManufacturers',
    tabLabel: 'Fabricantes',
    heading: 'Fabricantes de Película',
    singularLabel: 'fabricante',
    description:
      'Casas productoras de emulsiones fotográficas analógicas.',
  },
  {
    key: 'filmStocks',
    tabLabel: 'Películas',
    heading: 'Tipos de Película',
    singularLabel: 'película',
    description:
      'Catálogo exclusivamente analógico con ISO nominal, proceso recomendado y categorías permitidas.',
  },
  {
    key: 'devProcesses',
    tabLabel: 'Procesos',
    heading: 'Procesos de Revelado',
    singularLabel: 'proceso',
    description:
      'Procesos químicos (B&N, C-41, E-6, ECN-2 o personalizados) asociados a películas y fórmulas.',
  },
  {
    key: 'devFormulas',
    tabLabel: 'Fórmulas',
    heading: 'Fórmulas de Revelado',
    singularLabel: 'fórmula',
    description:
      'Recetas químicas con secuencia de pasos, tiempos sugeridos y agitación para el temporizador.',
  },
  {
    key: 'suppliers',
    tabLabel: 'Proveedores',
    heading: 'Proveedores',
    singularLabel: 'proveedor',
    description:
      'Tiendas de equipo, película o química, laboratorios y talleres de reparación con datos de contacto y referencia.',
  },
];

const SUPPLIER_CATEGORIES: readonly SupplierCategory[] = [
  'Equipo',
  'Película',
  'Química',
  'Laboratorio',
  'Servicio / Reparación',
  'Otro',
];

const ANALOG_CATEGORIES: readonly AnalogFormatCategory[] = [
  '35mm',
  'Formato Medio 120',
  'Gran Formato',
];

const ALL_FORMAT_CATEGORIES: readonly FormatCategory[] = [
  ...ANALOG_CATEGORIES,
  'Digital',
];

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-slate-200';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function getSimpleNotesLabel(key: SimpleCatalogKey): string {
  switch (key) {
    case 'lensMounts':
      return 'Notas';
    case 'accessoryTypes':
      return 'Descripción';
    case 'filmManufacturers':
      return 'País o notas';
    case 'devProcesses':
      return 'Descripción';
  }
}

function formatDurationCompact(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds} s`;
  }
  if (seconds === 0) {
    return `${minutes} min`;
  }
  return `${minutes} min ${seconds} s`;
}

interface ArchiveTarget {
  readonly catalogKey: MasterCatalogKey;
  readonly id: string;
  readonly name: string;
}

/**
 * Vista de gestión de los 8 catálogos maestros de Camera Studio con búsqueda,
 * filtro de estado (y categoría en proveedores), creación/edición modal y
 * archivado/reactivación sin borrado físico.
 * @see REQ-001..REQ-007 (AC-002.1..AC-007.1), REQ-045 (AC-045.1, AC-045.2, AC-045.3), NFR-004, NFR-008
 */
export function CatalogsView() {
  const formId = useId();
  const dataset = useCameraStudioStore((state) => state.dataset);
  const saveNegativeFormat = useCameraStudioStore((state) => state.saveNegativeFormat);
  const saveLensMount = useCameraStudioStore((state) => state.saveLensMount);
  const saveAccessoryType = useCameraStudioStore((state) => state.saveAccessoryType);
  const saveFilmManufacturer = useCameraStudioStore(
    (state) => state.saveFilmManufacturer,
  );
  const saveFilmStock = useCameraStudioStore((state) => state.saveFilmStock);
  const saveDevProcess = useCameraStudioStore((state) => state.saveDevProcess);
  const saveSupplier = useCameraStudioStore((state) => state.saveSupplier);
  const toggleMasterCatalogStatus = useCameraStudioStore(
    (state) => state.toggleMasterCatalogStatus,
  );

  const [activeCatalog, setActiveCatalog] = useState<MasterCatalogKey>('negativeFormats');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Activo');
  const [supplierCategoryFilter, setSupplierCategoryFilter] = useState<
    SupplierCategory | 'Todas'
  >('Todas');
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Estado de modales
  const [formatModalOpen, setFormatModalOpen] = useState(false);
  const [editingFormat, setEditingFormat] = useState<NegativeFormat | null>(null);
  const [fmtName, setFmtName] = useState('');
  const [fmtCategory, setFmtCategory] = useState<FormatCategory>('35mm');
  const [fmtPrefix, setFmtPrefix] = useState('');
  const [fmtDimensions, setFmtDimensions] = useState('');
  const [fmtCapacity, setFmtCapacity] = useState('');

  const [simpleModalKey, setSimpleModalKey] = useState<SimpleCatalogKey | null>(null);
  const [editingSimpleId, setEditingSimpleId] = useState<string | null>(null);
  const [simpleName, setSimpleName] = useState('');
  const [simpleNotes, setSimpleNotes] = useState('');

  const [filmModalOpen, setFilmModalOpen] = useState(false);
  const [editingFilm, setEditingFilm] = useState<FilmStock | null>(null);
  const [filmName, setFilmName] = useState('');
  const [filmManufacturerId, setFilmManufacturerId] = useState('');
  const [filmIso, setFilmIso] = useState('400');
  const [filmProcessId, setFilmProcessId] = useState('');
  const [filmCategories, setFilmCategories] = useState<readonly AnalogFormatCategory[]>([
    '35mm',
  ]);
  const [filmNotes, setFilmNotes] = useState('');

  const [formulaModalOpen, setFormulaModalOpen] = useState(false);
  const [editingFormula, setEditingFormula] = useState<DevFormula | null>(null);

  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierCategories, setSupplierCategories] = useState<
    readonly SupplierCategory[]
  >([]);
  const [supplierContactInfo, setSupplierContactInfo] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierWebsite, setSupplierWebsite] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');

  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [archiving, setArchiving] = useState(false);

  const activeTabMeta =
    CATALOG_TABS.find((tab) => tab.key === activeCatalog) ?? CATALOG_TABS[0]!;

  const manufacturerById = useMemo(
    () => new Map(dataset.filmManufacturers.map((item) => [item.id, item])),
    [dataset.filmManufacturers],
  );
  const processById = useMemo(
    () => new Map(dataset.devProcesses.map((item) => [item.id, item])),
    [dataset.devProcesses],
  );

  const availableManufacturers = useMemo(
    () =>
      dataset.filmManufacturers.filter(
        (item) =>
          item.status === 'Activo' || item.id === editingFilm?.manufacturerId,
      ),
    [dataset.filmManufacturers, editingFilm?.manufacturerId],
  );

  const availableProcessesForFilm = useMemo(
    () =>
      dataset.devProcesses.filter(
        (item) =>
          item.status === 'Activo' || item.id === editingFilm?.recommendedProcessId,
      ),
    [dataset.devProcesses, editingFilm?.recommendedProcessId],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesFilter = (status: RecordStatus, searchableText: string): boolean => {
    if (statusFilter !== 'Todos' && status !== statusFilter) {
      return false;
    }
    if (normalizedQuery.length === 0) {
      return true;
    }
    return searchableText.toLowerCase().includes(normalizedQuery);
  };

  const filteredFormats = useMemo(
    () =>
      dataset.negativeFormats.filter((item) =>
        matchesFilter(
          item.status,
          `${item.name} ${item.category} ${item.codePrefix ?? ''} ${item.dimensions}`,
        ),
      ),
    [dataset.negativeFormats, statusFilter, normalizedQuery],
  );

  const filteredMounts = useMemo(
    () =>
      dataset.lensMounts.filter((item) =>
        matchesFilter(item.status, `${item.name} ${item.notes}`),
      ),
    [dataset.lensMounts, statusFilter, normalizedQuery],
  );

  const filteredAccessoryTypes = useMemo(
    () =>
      dataset.accessoryTypes.filter((item) =>
        matchesFilter(item.status, `${item.name} ${item.description}`),
      ),
    [dataset.accessoryTypes, statusFilter, normalizedQuery],
  );

  const filteredManufacturers = useMemo(
    () =>
      dataset.filmManufacturers.filter((item) =>
        matchesFilter(item.status, `${item.name} ${item.countryOrNotes}`),
      ),
    [dataset.filmManufacturers, statusFilter, normalizedQuery],
  );

  const filteredFilmStocks = useMemo(
    () =>
      dataset.filmStocks.filter((item) => {
        const manufacturer = manufacturerById.get(item.manufacturerId)?.name ?? '';
        const process = processById.get(item.recommendedProcessId)?.name ?? '';
        return matchesFilter(
          item.status,
          `${item.name} ${manufacturer} ${process} ${item.nominalIso} ${item.availableCategories.join(' ')} ${item.notes}`,
        );
      }),
    [
      dataset.filmStocks,
      manufacturerById,
      processById,
      statusFilter,
      normalizedQuery,
    ],
  );

  const filteredProcesses = useMemo(
    () =>
      dataset.devProcesses.filter((item) =>
        matchesFilter(item.status, `${item.name} ${item.description}`),
      ),
    [dataset.devProcesses, statusFilter, normalizedQuery],
  );

  const filteredFormulas = useMemo(
    () =>
      dataset.devFormulas.filter((item) => {
        const process = processById.get(item.processId)?.name ?? '';
        return matchesFilter(
          item.status,
          `${item.name} ${process} ${item.baseDilution} ${item.preparationNotes}`,
        );
      }),
    [dataset.devFormulas, processById, statusFilter, normalizedQuery],
  );

  const filteredSuppliers = useMemo(
    () =>
      dataset.suppliers.filter((item) => {
        if (
          supplierCategoryFilter !== 'Todas' &&
          !item.categories.includes(supplierCategoryFilter)
        ) {
          return false;
        }
        return matchesFilter(
          item.status,
          `${item.name} ${item.contactInfo} ${item.address} ${item.website} ${item.notes}`,
        );
      }),
    [dataset.suppliers, supplierCategoryFilter, statusFilter, normalizedQuery],
  );

  const openNewFormatModal = () => {
    setModalError(null);
    setEditingFormat(null);
    setFmtName('');
    setFmtCategory('35mm');
    setFmtPrefix('');
    setFmtDimensions('');
    setFmtCapacity('');
    setFormatModalOpen(true);
  };

  const openEditFormatModal = (format: NegativeFormat) => {
    setModalError(null);
    setEditingFormat(format);
    setFmtName(format.name);
    setFmtCategory(format.category);
    setFmtPrefix(format.codePrefix ?? '');
    setFmtDimensions(format.dimensions);
    setFmtCapacity(
      format.category === 'Gran Formato'
        ? '1'
        : format.standardCapacity !== null
          ? String(format.standardCapacity)
          : '',
    );
    setFormatModalOpen(true);
  };

  const handleFormatCategoryChange = (nextCategory: FormatCategory) => {
    setFmtCategory(nextCategory);
    if (nextCategory === 'Digital') {
      setFmtPrefix('');
      setFmtCapacity('');
    } else if (nextCategory === 'Gran Formato') {
      setFmtCapacity('1');
    }
  };

  const handleSaveFormat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModalError(null);

    let standardCapacity: number | null = null;
    if (fmtCategory === 'Gran Formato') {
      standardCapacity = 1;
    } else if (fmtCategory !== 'Digital' && fmtCapacity.trim().length > 0) {
      const parsed = Number(fmtCapacity);
      if (!Number.isInteger(parsed) || parsed < 1) {
        setModalError(
          'La capacidad estándar debe ser un número entero positivo o dejarse vacía.',
        );
        return;
      }
      standardCapacity = parsed;
    }

    const codePrefix =
      fmtCategory === 'Digital' ? null : fmtPrefix.trim().toUpperCase();

    setSubmitting(true);
    try {
      await saveNegativeFormat(
        {
          name: fmtName,
          category: fmtCategory,
          codePrefix,
          dimensions: fmtDimensions,
          standardCapacity,
        },
        editingFormat?.id,
      );
      setFormatModalOpen(false);
    } catch (error) {
      setModalError(
        getErrorMessage(error, 'No se pudo guardar el formato.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openSimpleModal = (
    key: SimpleCatalogKey,
    existing?: { readonly id: string; readonly name: string; readonly notes: string },
  ) => {
    setModalError(null);
    setSimpleModalKey(key);
    setEditingSimpleId(existing?.id ?? null);
    setSimpleName(existing?.name ?? '');
    setSimpleNotes(existing?.notes ?? '');
  };

  const handleSaveSimple = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!simpleModalKey) {
      return;
    }
    setModalError(null);
    setSubmitting(true);
    try {
      const input = {
        name: simpleName,
        notesOrDescription: simpleNotes,
      };
      if (simpleModalKey === 'lensMounts') {
        await saveLensMount(input, editingSimpleId ?? undefined);
      } else if (simpleModalKey === 'accessoryTypes') {
        await saveAccessoryType(input, editingSimpleId ?? undefined);
      } else if (simpleModalKey === 'filmManufacturers') {
        await saveFilmManufacturer(input, editingSimpleId ?? undefined);
      } else {
        await saveDevProcess(input, editingSimpleId ?? undefined);
      }
      setSimpleModalKey(null);
    } catch (error) {
      setModalError(
        getErrorMessage(error, 'No se pudo guardar el registro del catálogo.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openNewFilmModal = () => {
    setModalError(null);
    setEditingFilm(null);
    setFilmName('');
    setFilmManufacturerId(
      dataset.filmManufacturers.find((item) => item.status === 'Activo')?.id ?? '',
    );
    setFilmIso('400');
    setFilmProcessId(
      dataset.devProcesses.find((item) => item.status === 'Activo')?.id ?? '',
    );
    setFilmCategories(['35mm']);
    setFilmNotes('');
    setFilmModalOpen(true);
  };

  const openEditFilmModal = (film: FilmStock) => {
    setModalError(null);
    setEditingFilm(film);
    setFilmName(film.name);
    setFilmManufacturerId(film.manufacturerId);
    setFilmIso(String(film.nominalIso));
    setFilmProcessId(film.recommendedProcessId);
    setFilmCategories(film.availableCategories);
    setFilmNotes(film.notes);
    setFilmModalOpen(true);
  };

  const toggleFilmCategory = (category: AnalogFormatCategory) => {
    setFilmCategories((current) =>
      current.includes(category)
        ? current.filter((item) => item !== category)
        : [...current, category],
    );
  };

  const handleSaveFilm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModalError(null);

    const nominalIso = Number(filmIso);
    if (!Number.isInteger(nominalIso) || nominalIso <= 0) {
      setModalError('El ISO nominal debe ser un número entero mayor que 0.');
      return;
    }

    if (filmCategories.length === 0) {
      setModalError('Selecciona al menos una categoría analógica disponible.');
      return;
    }

    setSubmitting(true);
    try {
      await saveFilmStock(
        {
          name: filmName,
          manufacturerId: filmManufacturerId,
          nominalIso,
          recommendedProcessId: filmProcessId,
          availableCategories: filmCategories,
          notes: filmNotes,
        },
        editingFilm?.id,
      );
      setFilmModalOpen(false);
    } catch (error) {
      setModalError(
        getErrorMessage(error, 'No se pudo guardar el tipo de película.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openNewSupplierModal = () => {
    setModalError(null);
    setEditingSupplier(null);
    setSupplierName('');
    setSupplierCategories([]);
    setSupplierContactInfo('');
    setSupplierAddress('');
    setSupplierWebsite('');
    setSupplierNotes('');
    setSupplierModalOpen(true);
  };

  const openEditSupplierModal = (supplier: Supplier) => {
    setModalError(null);
    setEditingSupplier(supplier);
    setSupplierName(supplier.name);
    setSupplierCategories(supplier.categories);
    setSupplierContactInfo(supplier.contactInfo);
    setSupplierAddress(supplier.address);
    setSupplierWebsite(supplier.website);
    setSupplierNotes(supplier.notes);
    setSupplierModalOpen(true);
  };

  const toggleSupplierCategory = (category: SupplierCategory) => {
    setSupplierCategories((current) =>
      current.includes(category)
        ? current.filter((item) => item !== category)
        : [...current, category],
    );
  };

  const handleSaveSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModalError(null);
    setSubmitting(true);
    try {
      await saveSupplier(
        {
          name: supplierName,
          categories: supplierCategories,
          contactInfo: supplierContactInfo,
          address: supplierAddress,
          website: supplierWebsite,
          notes: supplierNotes,
        },
        editingSupplier?.id,
      );
      setSupplierModalOpen(false);
    } catch (error) {
      setModalError(
        getErrorMessage(error, 'No se pudo guardar el proveedor.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateClick = () => {
    setBannerError(null);
    if (activeCatalog === 'negativeFormats') {
      openNewFormatModal();
    } else if (activeCatalog === 'filmStocks') {
      openNewFilmModal();
    } else if (activeCatalog === 'devFormulas') {
      setEditingFormula(null);
      setFormulaModalOpen(true);
    } else if (activeCatalog === 'suppliers') {
      openNewSupplierModal();
    } else {
      openSimpleModal(activeCatalog);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) {
      return;
    }
    setArchiving(true);
    setBannerError(null);
    try {
      await toggleMasterCatalogStatus(
        archiveTarget.catalogKey,
        archiveTarget.id,
        'Archivado',
      );
      setArchiveTarget(null);
    } catch (error) {
      setBannerError(
        getErrorMessage(error, 'No se pudo archivar el registro.'),
      );
      setArchiveTarget(null);
    } finally {
      setArchiving(false);
    }
  };

  const handleReactivate = async (catalogKey: MasterCatalogKey, id: string) => {
    setBannerError(null);
    try {
      await toggleMasterCatalogStatus(catalogKey, id, 'Activo');
    } catch (error) {
      setBannerError(
        getErrorMessage(error, 'No se pudo reactivar el registro.'),
      );
    }
  };

  const renderStatusActions = (
    catalogKey: MasterCatalogKey,
    id: string,
    name: string,
    status: RecordStatus,
    onEdit: () => void,
  ) => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={onEdit}>
        <Edit3 className="h-4 w-4" aria-hidden="true" />
        Editar
      </Button>
      {status === 'Activo' ? (
        <Button
          variant="ghost"
          onClick={() => setArchiveTarget({ catalogKey, id, name })}
          className="text-slate-200 hover:text-amber-200"
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          Archivar
        </Button>
      ) : (
        <Button
          variant="secondary"
          onClick={() => void handleReactivate(catalogKey, id)}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reactivar
        </Button>
      )}
    </div>
  );

  const renderEmpty = () => (
    <EmptyState
      icon={<BookOpen className="h-6 w-6" aria-hidden="true" />}
      title="Sin registros que mostrar"
      description={
        normalizedQuery.length > 0
          ? 'No se encontraron elementos que coincidan con tu búsqueda y filtro de estado.'
          : 'Aún no hay elementos en este estado para el catálogo seleccionado.'
      }
      action={
        <Button variant="primary" onClick={handleCreateClick}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo {activeTabMeta.singularLabel}
        </Button>
      }
    />
  );

  const renderActiveList = () => {
    if (activeCatalog === 'negativeFormats') {
      if (filteredFormats.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredFormats.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                <p className="text-sm text-slate-300 break-words">
                  Categoría: <span className="text-slate-100">{item.category}</span>
                  {item.codePrefix ? (
                    <>
                      {' · '}Prefijo:{' '}
                      <span className="font-mono font-semibold text-amber-300">
                        {item.codePrefix}
                      </span>
                    </>
                  ) : null}
                  {item.standardCapacity !== null ? (
                    <>
                      {' · '}Capacidad estándar:{' '}
                      <span className="text-slate-100">{item.standardCapacity}</span>
                    </>
                  ) : null}
                </p>
                {item.dimensions ? (
                  <p className="text-xs text-slate-400 break-words">
                    Dimensiones: {item.dimensions}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'negativeFormats',
                item.id,
                item.name,
                item.status,
                () => openEditFormatModal(item),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (activeCatalog === 'lensMounts') {
      if (filteredMounts.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredMounts.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                {item.notes ? (
                  <p className="text-sm text-slate-300 break-words">{item.notes}</p>
                ) : null}
              </div>
              {renderStatusActions(
                'lensMounts',
                item.id,
                item.name,
                item.status,
                () =>
                  openSimpleModal('lensMounts', {
                    id: item.id,
                    name: item.name,
                    notes: item.notes,
                  }),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (activeCatalog === 'accessoryTypes') {
      if (filteredAccessoryTypes.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredAccessoryTypes.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                {item.description ? (
                  <p className="text-sm text-slate-300 break-words">
                    {item.description}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'accessoryTypes',
                item.id,
                item.name,
                item.status,
                () =>
                  openSimpleModal('accessoryTypes', {
                    id: item.id,
                    name: item.name,
                    notes: item.description,
                  }),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (activeCatalog === 'filmManufacturers') {
      if (filteredManufacturers.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredManufacturers.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                {item.countryOrNotes ? (
                  <p className="text-sm text-slate-300 break-words">
                    {item.countryOrNotes}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'filmManufacturers',
                item.id,
                item.name,
                item.status,
                () =>
                  openSimpleModal('filmManufacturers', {
                    id: item.id,
                    name: item.name,
                    notes: item.countryOrNotes,
                  }),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (activeCatalog === 'filmStocks') {
      if (filteredFilmStocks.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredFilmStocks.map((item) => {
            const manufacturer = manufacturerById.get(item.manufacturerId);
            const process = processById.get(item.recommendedProcessId);
            return (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-50 break-words">
                      {item.name}
                    </h3>
                    <StatusBadge status={`ISO ${item.nominalIso}`} tone="amber" />
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="text-sm text-slate-300 break-words">
                    {manufacturer ? manufacturer.name : 'Fabricante desconocido'}
                    {' · '}Proceso:{' '}
                    <span className="text-slate-100">
                      {process ? process.name : 'Sin proceso'}
                    </span>
                    {' · '}Formatos: {item.availableCategories.join(', ')}
                  </p>
                  {item.notes ? (
                    <p className="text-xs text-slate-400 break-words">{item.notes}</p>
                  ) : null}
                </div>
                {renderStatusActions(
                  'filmStocks',
                  item.id,
                  item.name,
                  item.status,
                  () => openEditFilmModal(item),
                )}
              </li>
            );
          })}
        </ul>
      );
    }

    if (activeCatalog === 'devProcesses') {
      if (filteredProcesses.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredProcesses.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                {item.description ? (
                  <p className="text-sm text-slate-300 break-words">
                    {item.description}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'devProcesses',
                item.id,
                item.name,
                item.status,
                () =>
                  openSimpleModal('devProcesses', {
                    id: item.id,
                    name: item.name,
                    notes: item.description,
                  }),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (activeCatalog === 'suppliers') {
      if (filteredSuppliers.length === 0) {
        return renderEmpty();
      }
      return (
        <ul className="space-y-3">
          {filteredSuppliers.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                  {item.categories.map((category) => (
                    <StatusBadge
                      key={category}
                      status={category}
                      tone="amber"
                    />
                  ))}
                </div>
                {item.contactInfo || item.address || item.website ? (
                  <p className="text-sm text-slate-300 break-words">
                    {[
                      item.contactInfo ? `Contacto: ${item.contactInfo}` : '',
                      item.address ? `Dirección: ${item.address}` : '',
                      item.website ? `Sitio web: ${item.website}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ) : null}
                {item.notes ? (
                  <p className="text-xs text-slate-400 break-words">
                    {item.notes}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'suppliers',
                item.id,
                item.name,
                item.status,
                () => openEditSupplierModal(item),
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (filteredFormulas.length === 0) {
      return renderEmpty();
    }
    return (
      <ul className="space-y-3">
        {filteredFormulas.map((item) => {
          const process = processById.get(item.processId);
          const totalSeconds = item.steps.reduce(
            (sum, step) => sum + step.durationSeconds,
            0,
          );
          return (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-50 break-words">
                    {item.name}
                  </h3>
                  <StatusBadge status={item.status} />
                </div>
                <p className="text-sm text-slate-300 break-words">
                  Proceso:{' '}
                  <span className="text-slate-100">
                    {process ? process.name : 'Sin proceso'}
                  </span>
                  {item.baseDilution ? ` · Dilución: ${item.baseDilution}` : ''}
                  {` · ${item.targetTempC} °C`}
                  {` · ${item.steps.length} paso${item.steps.length === 1 ? '' : 's'} (${formatDurationCompact(totalSeconds)})`}
                </p>
                {item.preparationNotes ? (
                  <p className="text-xs text-slate-400 break-words">
                    {item.preparationNotes}
                  </p>
                ) : null}
              </div>
              {renderStatusActions(
                'devFormulas',
                item.id,
                item.name,
                item.status,
                () => {
                  setEditingFormula(item);
                  setFormulaModalOpen(true);
                },
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-50 sm:text-2xl">
            Catálogos maestros
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Administra los datos base del inventario, películas y revelado. No se realiza borrado físico: solo archivado y reactivación.
          </p>
        </div>
        <Button variant="primary" onClick={handleCreateClick} className="shrink-0">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo {activeTabMeta.singularLabel}
        </Button>
      </header>

      {bannerError ? (
        <ErrorBanner
          message={bannerError}
          onDismiss={() => setBannerError(null)}
        />
      ) : null}

      <div
        role="tablist"
        aria-label="Catálogos maestros"
        className="flex flex-wrap gap-2 border-b border-slate-800 pb-3"
      >
        {CATALOG_TABS.map((tab) => {
          const isSelected = tab.key === activeCatalog;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setActiveCatalog(tab.key);
                setBannerError(null);
              }}
              className={[
                'min-h-11 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                isSelected
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800',
              ].join(' ')}
            >
              {tab.tabLabel}
            </button>
          );
        })}
      </div>

      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-100">
            {activeTabMeta.heading}
          </h2>
          <p className="text-sm text-slate-300">{activeTabMeta.description}</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1 sm:min-w-56">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={`Buscar en ${activeTabMeta.tabLabel.toLowerCase()}…`}
              aria-label={`Buscar en ${activeTabMeta.heading}`}
              className={`${INPUT_CLASS} pl-9`}
            />
          </div>

          {activeCatalog === 'suppliers' ? (
            <div className="w-full sm:w-56">
              <select
                value={supplierCategoryFilter}
                onChange={(event) =>
                  setSupplierCategoryFilter(
                    event.target.value as SupplierCategory | 'Todas',
                  )
                }
                aria-label="Filtrar proveedores por categoría"
                className={INPUT_CLASS}
              >
                <option value="Todas">Todas las categorías</option>
                {SUPPLIER_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
            {(['Activo', 'Archivado', 'Todos'] as const).map((status) => {
              const label =
                status === 'Activo'
                  ? 'Activos'
                  : status === 'Archivado'
                    ? 'Archivados'
                    : 'Todos';
              const active = statusFilter === status;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  aria-pressed={active}
                  className={[
                    'min-h-11 rounded-lg border px-3 py-2 text-sm font-medium transition-colors cursor-pointer',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                    active
                      ? 'border-amber-400 bg-amber-500 text-slate-950 font-semibold'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800',
                  ].join(' ')}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {renderActiveList()}
      </section>

      {/* Modal: Formatos de Negativo / Sensor */}
      <Modal
        open={formatModalOpen}
        title={
          editingFormat
            ? 'Editar formato de negativo / sensor'
            : 'Nuevo formato de negativo / sensor'
        }
        onClose={() => setFormatModalOpen(false)}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setFormatModalOpen(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={`${formId}-format`}
              variant="primary"
              disabled={submitting}
            >
              {submitting ? 'Guardando…' : 'Guardar'}
            </Button>
          </>
        }
      >
        <form
          id={`${formId}-format`}
          onSubmit={handleSaveFormat}
          className="space-y-4"
        >
          {modalError ? (
            <ErrorBanner
              message={modalError}
              onDismiss={() => setModalError(null)}
            />
          ) : null}

          <div>
            <label htmlFor={`${formId}-fmt-name`} className={LABEL_CLASS}>
              Nombre
            </label>
            <input
              id={`${formId}-fmt-name`}
              type="text"
              required
              value={fmtName}
              onChange={(event) => setFmtName(event.target.value)}
              placeholder="Ej. 35mm, 6x7, 4x5, Full Frame"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-fmt-cat`} className={LABEL_CLASS}>
              Categoría
            </label>
            <select
              id={`${formId}-fmt-cat`}
              value={fmtCategory}
              onChange={(event) =>
                handleFormatCategoryChange(event.target.value as FormatCategory)
              }
              className={INPUT_CLASS}
            >
              {ALL_FORMAT_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>

          {fmtCategory !== 'Digital' ? (
            <div>
              <label htmlFor={`${formId}-fmt-prefix`} className={LABEL_CLASS}>
                Prefijo de código
              </label>
              <input
                id={`${formId}-fmt-prefix`}
                type="text"
                required
                value={fmtPrefix}
                onChange={(event) => setFmtPrefix(event.target.value.toUpperCase())}
                placeholder="Ej. 35, 120, 4X5"
                className={`${INPUT_CLASS} font-mono uppercase`}
              />
              <p className="mt-1 text-xs text-slate-300">
                Cambiar el prefijo solo afecta a futuros rollos o placas; los códigos ya emitidos son inmutables.
              </p>
            </div>
          ) : null}

          <div>
            <label htmlFor={`${formId}-fmt-dim`} className={LABEL_CLASS}>
              Dimensiones
            </label>
            <input
              id={`${formId}-fmt-dim`}
              type="text"
              value={fmtDimensions}
              onChange={(event) => setFmtDimensions(event.target.value)}
              placeholder="Ej. 24×36 mm"
              className={INPUT_CLASS}
            />
          </div>

          {fmtCategory !== 'Digital' ? (
            <div>
              <label htmlFor={`${formId}-fmt-cap`} className={LABEL_CLASS}>
                Capacidad estándar (exposiciones)
              </label>
              <input
                id={`${formId}-fmt-cap`}
                type="number"
                min="1"
                step="1"
                disabled={fmtCategory === 'Gran Formato'}
                value={fmtCategory === 'Gran Formato' ? '1' : fmtCapacity}
                onChange={(event) => setFmtCapacity(event.target.value)}
                placeholder={
                  fmtCategory === 'Gran Formato' ? '1' : 'Opcional (ej. 36, 12)'
                }
                className={INPUT_CLASS}
              />
              {fmtCategory === 'Gran Formato' ? (
                <p className="mt-1 text-xs text-slate-300">
                  En Gran Formato cada placa o chasis tiene capacidad fija de 1 exposición activa.
                </p>
              ) : null}
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Modal: Catálogos simples (Monturas, Accesorios, Fabricantes, Procesos) */}
      <Modal
        open={simpleModalKey !== null}
        title={
          simpleModalKey
            ? `${editingSimpleId ? 'Editar' : 'Nuevo'} ${
                CATALOG_TABS.find((t) => t.key === simpleModalKey)?.singularLabel ??
                'registro'
              }`
            : 'Catálogo'
        }
        onClose={() => setSimpleModalKey(null)}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setSimpleModalKey(null)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={`${formId}-simple`}
              variant="primary"
              disabled={submitting}
            >
              {submitting ? 'Guardando…' : 'Guardar'}
            </Button>
          </>
        }
      >
        <form
          id={`${formId}-simple`}
          onSubmit={handleSaveSimple}
          className="space-y-4"
        >
          {modalError ? (
            <ErrorBanner
              message={modalError}
              onDismiss={() => setModalError(null)}
            />
          ) : null}

          <div>
            <label htmlFor={`${formId}-simple-name`} className={LABEL_CLASS}>
              Nombre
            </label>
            <input
              id={`${formId}-simple-name`}
              type="text"
              required
              value={simpleName}
              onChange={(event) => setSimpleName(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-simple-notes`} className={LABEL_CLASS}>
              {simpleModalKey ? getSimpleNotesLabel(simpleModalKey) : 'Notas'}
            </label>
            <textarea
              id={`${formId}-simple-notes`}
              rows={3}
              value={simpleNotes}
              onChange={(event) => setSimpleNotes(event.target.value)}
              className={`${INPUT_CLASS} py-2.5`}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Tipos de Película */}
      <Modal
        open={filmModalOpen}
        title={editingFilm ? 'Editar tipo de película' : 'Nuevo tipo de película'}
        description="Solo se admiten categorías analógicas (35mm, Formato Medio 120 y Gran Formato)."
        onClose={() => setFilmModalOpen(false)}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setFilmModalOpen(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={`${formId}-film`}
              variant="primary"
              disabled={
                submitting ||
                availableManufacturers.length === 0 ||
                availableProcessesForFilm.length === 0
              }
            >
              {submitting ? 'Guardando…' : 'Guardar'}
            </Button>
          </>
        }
      >
        <form
          id={`${formId}-film`}
          onSubmit={handleSaveFilm}
          className="space-y-4"
        >
          {modalError ? (
            <ErrorBanner
              message={modalError}
              onDismiss={() => setModalError(null)}
            />
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor={`${formId}-film-name`} className={LABEL_CLASS}>
                Nombre de la película
              </label>
              <input
                id={`${formId}-film-name`}
                type="text"
                required
                value={filmName}
                onChange={(event) => setFilmName(event.target.value)}
                placeholder="Ej. HP5 Plus 400"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${formId}-film-mfg`} className={LABEL_CLASS}>
                Fabricante
              </label>
              <select
                id={`${formId}-film-mfg`}
                required
                value={filmManufacturerId}
                onChange={(event) => setFilmManufacturerId(event.target.value)}
                className={INPUT_CLASS}
              >
                {availableManufacturers.length === 0 ? (
                  <option value="">Sin fabricantes activos</option>
                ) : (
                  availableManufacturers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.status === 'Archivado' ? ' (Archivado)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor={`${formId}-film-iso`} className={LABEL_CLASS}>
                ISO nominal
              </label>
              <input
                id={`${formId}-film-iso`}
                type="number"
                min="1"
                step="1"
                required
                value={filmIso}
                onChange={(event) => setFilmIso(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={`${formId}-film-proc`} className={LABEL_CLASS}>
                Proceso recomendado
              </label>
              <select
                id={`${formId}-film-proc`}
                required
                value={filmProcessId}
                onChange={(event) => setFilmProcessId(event.target.value)}
                className={INPUT_CLASS}
              >
                {availableProcessesForFilm.length === 0 ? (
                  <option value="">Sin procesos activos</option>
                ) : (
                  availableProcessesForFilm.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.status === 'Archivado' ? ' (Archivado)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className={LABEL_CLASS}>Categorías analógicas disponibles</legend>
            <div className="flex flex-wrap gap-3">
              {ANALOG_CATEGORIES.map((category) => (
                <label
                  key={category}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                >
                  <input
                    type="checkbox"
                    checked={filmCategories.includes(category)}
                    onChange={() => toggleFilmCategory(category)}
                    className="h-5 w-5 rounded border-slate-500 accent-amber-500"
                  />
                  {category}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor={`${formId}-film-notes`} className={LABEL_CLASS}>
              Notas
            </label>
            <textarea
              id={`${formId}-film-notes`}
              rows={2}
              value={filmNotes}
              onChange={(event) => setFilmNotes(event.target.value)}
              className={`${INPUT_CLASS} py-2.5`}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Editor de Fórmulas de Revelado */}
      <FormulaEditorModal
        open={formulaModalOpen}
        editingFormula={editingFormula}
        onClose={() => setFormulaModalOpen(false)}
      />

      {/* Modal: Proveedores (REQ-045) */}
      <Modal
        open={supplierModalOpen}
        title={editingSupplier ? 'Editar proveedor' : 'Nuevo proveedor'}
        description="Registra tiendas, laboratorios o talleres de referencia. No se incluyen datos financieros ni precios."
        onClose={() => setSupplierModalOpen(false)}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setSupplierModalOpen(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={`${formId}-supplier`}
              variant="primary"
              disabled={submitting}
            >
              {submitting ? 'Guardando…' : 'Guardar'}
            </Button>
          </>
        }
      >
        <form
          id={`${formId}-supplier`}
          onSubmit={handleSaveSupplier}
          className="space-y-4"
        >
          {modalError ? (
            <ErrorBanner
              message={modalError}
              onDismiss={() => setModalError(null)}
            />
          ) : null}

          <div>
            <label htmlFor={`${formId}-supplier-name`} className={LABEL_CLASS}>
              Nombre del proveedor
            </label>
            <input
              id={`${formId}-supplier-name`}
              type="text"
              required
              value={supplierName}
              onChange={(event) => setSupplierName(event.target.value)}
              placeholder="Ej. Foto Regis, Lab Analógico Centro"
              className={INPUT_CLASS}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className={LABEL_CLASS}>Categorías (opcional)</legend>
            <div className="flex flex-wrap gap-2">
              {SUPPLIER_CATEGORIES.map((category) => (
                <label
                  key={category}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                >
                  <input
                    type="checkbox"
                    checked={supplierCategories.includes(category)}
                    onChange={() => toggleSupplierCategory(category)}
                    className="h-5 w-5 rounded border-slate-500 accent-amber-500"
                  />
                  {category}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`${formId}-supplier-contact`}
                className={LABEL_CLASS}
              >
                Contacto
              </label>
              <input
                id={`${formId}-supplier-contact`}
                type="text"
                value={supplierContactInfo}
                onChange={(event) => setSupplierContactInfo(event.target.value)}
                placeholder="Teléfono, correo o horario"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label
                htmlFor={`${formId}-supplier-address`}
                className={LABEL_CLASS}
              >
                Dirección
              </label>
              <input
                id={`${formId}-supplier-address`}
                type="text"
                value={supplierAddress}
                onChange={(event) => setSupplierAddress(event.target.value)}
                placeholder="Ciudad, calle o referencia"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`${formId}-supplier-website`}
              className={LABEL_CLASS}
            >
              Sitio web de referencia
            </label>
            <input
              id={`${formId}-supplier-website`}
              type="text"
              value={supplierWebsite}
              onChange={(event) => setSupplierWebsite(event.target.value)}
              placeholder="Ej. ejemplo.com (texto plano offline)"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-supplier-notes`} className={LABEL_CLASS}>
              Notas
            </label>
            <textarea
              id={`${formId}-supplier-notes`}
              rows={3}
              value={supplierNotes}
              onChange={(event) => setSupplierNotes(event.target.value)}
              placeholder="Condiciones de entrega, tiempos o recomendaciones"
              className={`${INPUT_CLASS} py-2.5`}
            />
          </div>
        </form>
      </Modal>

      {/* Confirmación de archivado (sin borrado físico) */}
      <ConfirmDialog
        open={archiveTarget !== null}
        title="Archivar registro"
        message={
          archiveTarget ? (
            <p>
              ¿Deseas archivar <strong>{archiveTarget.name}</strong>? Se ocultará de los nuevos selectores, pero conservará su historial y podrás reactivarlo cuando lo necesites.
            </p>
          ) : null
        }
        confirmLabel="Archivar"
        confirmVariant="primary"
        loading={archiving}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
