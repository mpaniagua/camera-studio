import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Film,
  FlaskConical,
  Layers,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { selectFilteredRolls } from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import type {
  AnalogFormatCategory,
  DevSession,
  EntityId,
  FilmModality,
  FilmRoll,
  FilmRollStatus,
  FilmStock,
  NegativeFormat,
} from '../../domain/types';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';

const ROLL_STATUS_OPTIONS: readonly FilmRollStatus[] = [
  'En Stock',
  'Cargado',
  'Expuesto (Por revelar)',
  'Revelado',
  'Archivado',
];

const ANALOG_CATEGORY_OPTIONS: readonly AnalogFormatCategory[] = [
  '35mm',
  'Formato Medio 120',
  'Gran Formato',
];

const MODALITY_OPTIONS: readonly FilmModality[] = ['Rollo', 'Placa/Chasis'];

function getDefaultExpectedExposures(format: NegativeFormat | undefined): number {
  if (!format) {
    return 36;
  }
  if (format.category === 'Gran Formato') {
    return 1;
  }
  if (format.standardCapacity !== null && format.standardCapacity > 0) {
    return format.standardCapacity;
  }
  return format.category === '35mm' ? 36 : 12;
}

function getCompatibleActiveFormats(
  formats: readonly NegativeFormat[],
  stock: FilmStock | undefined,
): readonly NegativeFormat[] {
  if (!stock) {
    return [];
  }
  return formats.filter(
    (format) =>
      format.status === 'Activo' &&
      format.category !== 'Digital' &&
      stock.availableCategories.includes(format.category),
  );
}

function canManuallyArchive(status: FilmRollStatus): boolean {
  return status === 'En Stock' || status === 'Revelado';
}

function formatErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

const INPUT_BASE_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-60';

const LABEL_BASE_CLASS = 'block text-sm font-medium text-slate-200';

/**
 * Vista de inventario y ciclo de vida de Rollos y Placas/Chasis de película.
 * Permite búsqueda y filtrado multicriterio, alta con generación determinista e
 * inmutable de código (`{PREFIJO}-{AÑO}-{NNN}`), navegación directa a sesiones y
 * revelados vinculados, y archivo manual irreversible desde `'En Stock'` o `'Revelado'`.
 *
 * @see REQ-019..REQ-024 (AC-019.1..AC-024.1), NFR-004, NFR-008
 */
export function FilmRollsView() {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const createFilmRoll = useCameraStudioStore((state) => state.createFilmRoll);
  const archiveFilmRoll = useCameraStudioStore((state) => state.archiveFilmRoll);
  const openSessionDetail = useCameraStudioStore((state) => state.openSessionDetail);
  const openDevTimer = useCameraStudioStore((state) => state.openDevTimer);
  const setActiveTab = useCameraStudioStore((state) => state.setActiveTab);

  // Estado de búsqueda y filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilmRollStatus | 'all'>('all');
  const [stockFilter, setStockFilter] = useState<EntityId | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<AnalogFormatCategory | 'all'>('all');
  const [modalityFilter, setModalityFilter] = useState<FilmModality | 'all'>('all');

  // Banner de éxito tras creación
  const [createdRollCode, setCreatedRollCode] = useState<string | null>(null);

  // Modal de creación
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [selectedStockId, setSelectedStockId] = useState<EntityId>('');
  const [selectedFormatId, setSelectedFormatId] = useState<EntityId>('');
  const [expectedExposures, setExpectedExposures] = useState<string>('36');
  const [plannedEffectiveIso, setPlannedEffectiveIso] = useState<string>('400');
  const [holderLabel, setHolderLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Modal de archivo manual irreversible
  const [archiveTarget, setArchiveTarget] = useState<FilmRoll | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveSubmitting, setArchiveSubmitting] = useState(false);

  // Índices en memoria para etiquetas
  const stockById = useMemo(() => {
    const map = new Map<EntityId, FilmStock>();
    for (const stock of dataset.filmStocks) {
      map.set(stock.id, stock);
    }
    return map;
  }, [dataset.filmStocks]);

  const manufacturerNameById = useMemo(() => {
    const map = new Map<EntityId, string>();
    for (const manufacturer of dataset.filmManufacturers) {
      map.set(manufacturer.id, manufacturer.name);
    }
    return map;
  }, [dataset.filmManufacturers]);

  const formatById = useMemo(() => {
    const map = new Map<EntityId, NegativeFormat>();
    for (const format of dataset.negativeFormats) {
      map.set(format.id, format);
    }
    return map;
  }, [dataset.negativeFormats]);

  const devSessionById = useMemo(() => {
    const map = new Map<EntityId, DevSession>();
    for (const devSession of dataset.devSessions) {
      map.set(devSession.id, devSession);
    }
    return map;
  }, [dataset.devSessions]);

  const activeFilmStocks = useMemo(
    () => dataset.filmStocks.filter((stock) => stock.status === 'Activo'),
    [dataset.filmStocks],
  );

  const selectedStock = selectedStockId ? stockById.get(selectedStockId) : undefined;

  const compatibleFormats = useMemo(
    () => getCompatibleActiveFormats(dataset.negativeFormats, selectedStock),
    [dataset.negativeFormats, selectedStock],
  );

  const selectedFormat = selectedFormatId ? formatById.get(selectedFormatId) : undefined;
  const isLargeFormat = selectedFormat?.category === 'Gran Formato';

  const filteredRolls = useMemo(
    () =>
      selectFilteredRolls(dataset, {
        query: searchQuery,
        status: statusFilter,
        filmStockId: stockFilter,
        category: categoryFilter,
        modality: modalityFilter,
      }),
    [dataset, searchQuery, statusFilter, stockFilter, categoryFilter, modalityFilter],
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    stockFilter !== 'all' ||
    categoryFilter !== 'all' ||
    modalityFilter !== 'all';

  const statusCounts = useMemo(() => {
    const counts: Record<FilmRollStatus, number> = {
      'En Stock': 0,
      Cargado: 0,
      'Expuesto (Por revelar)': 0,
      Revelado: 0,
      Archivado: 0,
    };
    for (const roll of dataset.filmRolls) {
      counts[roll.status] += 1;
    }
    return counts;
  }, [dataset.filmRolls]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setStockFilter('all');
    setCategoryFilter('all');
    setModalityFilter('all');
  };

  const handleOpenCreateModal = () => {
    const firstStock = activeFilmStocks[0];
    const firstStockFormats = getCompatibleActiveFormats(
      dataset.negativeFormats,
      firstStock,
    );
    const firstFormat = firstStockFormats[0];

    setSelectedStockId(firstStock?.id ?? '');
    setPlannedEffectiveIso(firstStock ? String(firstStock.nominalIso) : '');
    setSelectedFormatId(firstFormat?.id ?? '');
    setExpectedExposures(String(getDefaultExpectedExposures(firstFormat)));
    setHolderLabel('');
    setNotes('');
    setCreateError(null);
    setCreateModalOpen(true);
  };

  const handleCloseCreateModal = () => {
    if (createSubmitting) {
      return;
    }
    setCreateModalOpen(false);
    setCreateError(null);
  };

  const handleStockChange = (nextStockId: EntityId) => {
    setSelectedStockId(nextStockId);
    const nextStock = stockById.get(nextStockId);
    if (nextStock) {
      setPlannedEffectiveIso(String(nextStock.nominalIso));
    }
    const nextFormats = getCompatibleActiveFormats(dataset.negativeFormats, nextStock);
    const currentStillCompatible = nextFormats.some(
      (format) => format.id === selectedFormatId,
    );
    const resolvedFormat = currentStillCompatible
      ? formatById.get(selectedFormatId)
      : nextFormats[0];

    setSelectedFormatId(resolvedFormat?.id ?? '');
    if (resolvedFormat) {
      setExpectedExposures(String(getDefaultExpectedExposures(resolvedFormat)));
    }
  };

  const handleFormatChange = (nextFormatId: EntityId) => {
    setSelectedFormatId(nextFormatId);
    const nextFormat = formatById.get(nextFormatId);
    setExpectedExposures(String(getDefaultExpectedExposures(nextFormat)));
  };

  const handleSubmitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);

    if (!selectedStockId) {
      setCreateError('Selecciona un tipo de película activo.');
      return;
    }
    if (!selectedFormatId) {
      setCreateError('Selecciona un formato analógico compatible.');
      return;
    }

    const parsedIso = Number(plannedEffectiveIso);
    if (!Number.isInteger(parsedIso) || parsedIso < 1) {
      setCreateError('El ISO efectivo planeado debe ser un entero positivo mayor o igual a 1.');
      return;
    }

    const resolvedExposures = isLargeFormat ? 1 : Number(expectedExposures);
    if (!Number.isInteger(resolvedExposures) || resolvedExposures < 1) {
      setCreateError('Las exposiciones esperadas deben ser un entero positivo mayor o igual a 1.');
      return;
    }

    setCreateSubmitting(true);
    try {
      const result = await createFilmRoll({
        filmStockId: selectedStockId,
        formatId: selectedFormatId,
        expectedExposures: resolvedExposures,
        plannedEffectiveIso: parsedIso,
        holderLabel,
        notes,
      });
      setCreatedRollCode(result.roll.code);
      setCreateModalOpen(false);
    } catch (error) {
      setCreateError(
        formatErrorMessage(error, 'No se pudo dar de alta el rollo o placa.'),
      );
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleOpenArchiveModal = (roll: FilmRoll) => {
    setArchiveTarget(roll);
    setArchiveReason('');
    setArchiveError(null);
  };

  const handleCloseArchiveModal = () => {
    if (archiveSubmitting) {
      return;
    }
    setArchiveTarget(null);
    setArchiveReason('');
    setArchiveError(null);
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) {
      return;
    }
    setArchiveError(null);
    setArchiveSubmitting(true);
    try {
      await archiveFilmRoll(archiveTarget.id, archiveReason);
      setArchiveTarget(null);
      setArchiveReason('');
    } catch (error) {
      setArchiveError(
        formatErrorMessage(error, 'No se pudo archivar el rollo o placa.'),
      );
    } finally {
      setArchiveSubmitting(false);
    }
  };

  const handleOpenLinkedDevSession = (devSessionId: EntityId) => {
    const devSession = devSessionById.get(devSessionId);
    const isActive =
      devSession !== undefined &&
      (devSession.status === 'En curso' || devSession.status === 'Pausada');
    if (isActive) {
      openDevTimer(devSessionId);
    } else {
      setActiveTab('developing');
    }
  };

  return (
    <section
      aria-label="Inventario de rollos y placas"
      className="mx-auto w-full max-w-7xl space-y-5 overflow-x-hidden"
    >
      {/* Cabecera */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-50 sm:text-2xl">
            Rollos y Placas
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Control de stock, códigos inmutables y ciclo de vida de cada película o chasis.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={handleOpenCreateModal}
          className="w-full shrink-0 sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo rollo / placa
        </Button>
      </header>

      {/* Banner de éxito tras alta */}
      {createdRollCode ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-500/70 bg-emerald-950/90 px-4 py-3 text-emerald-100 shadow-sm"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 text-sm leading-5">
            <p className="font-semibold text-emerald-50">
              Rollo / placa creado correctamente
            </p>
            <p className="mt-1 break-words">
              Código inmutable asignado:{' '}
              <span className="inline-block rounded border border-emerald-400/60 bg-slate-950/70 px-2 py-0.5 font-mono text-sm font-bold tracking-wider text-amber-300">
                {createdRollCode}
              </span>
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCreatedRollCode(null)}
            aria-label="Cerrar confirmación de alta"
            className="-mr-1.5 -my-1 shrink-0 text-emerald-100 hover:bg-emerald-900/70 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Resumen rápido por estado */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
        {ROLL_STATUS_OPTIONS.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === status ? 'all' : status))
            }
            className={[
              'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
              statusFilter === status
                ? 'border-amber-400 bg-amber-950/70 text-amber-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800',
            ].join(' ')}
            aria-pressed={statusFilter === status}
          >
            <span>{status}</span>
            <span className="rounded-full bg-slate-950/80 px-2 py-0.5 font-mono text-xs text-slate-100">
              {statusCounts[status]}
            </span>
          </button>
        ))}
      </div>

      {/* Búsqueda y filtros */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="roll-search" className={LABEL_BASE_CLASS}>
              Buscar
            </label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="roll-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Código, chasis, película, notas…"
                className={`${INPUT_BASE_CLASS} pl-9`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="roll-status-filter" className={LABEL_BASE_CLASS}>
              Estado
            </label>
            <select
              id="roll-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as FilmRollStatus | 'all')
              }
              className={`${INPUT_BASE_CLASS} mt-1`}
            >
              <option value="all">Todos los estados</option>
              {ROLL_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="roll-stock-filter" className={LABEL_BASE_CLASS}>
              Tipo de película
            </label>
            <select
              id="roll-stock-filter"
              value={stockFilter}
              onChange={(event) => setStockFilter(event.target.value)}
              className={`${INPUT_BASE_CLASS} mt-1`}
            >
              <option value="all">Todas las películas</option>
              {dataset.filmStocks.map((stock) => (
                <option key={stock.id} value={stock.id}>
                  {stock.name}
                  {stock.status === 'Archivado' ? ' (Archivada)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="roll-category-filter" className={LABEL_BASE_CLASS}>
              Categoría
            </label>
            <select
              id="roll-category-filter"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(
                  event.target.value as AnalogFormatCategory | 'all',
                )
              }
              className={`${INPUT_BASE_CLASS} mt-1`}
            >
              <option value="all">Todas las categorías</option>
              {ANALOG_CATEGORY_OPTIONS.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="roll-modality-filter" className={LABEL_BASE_CLASS}>
              Modalidad
            </label>
            <select
              id="roll-modality-filter"
              value={modalityFilter}
              onChange={(event) =>
                setModalityFilter(event.target.value as FilmModality | 'all')
              }
              className={`${INPUT_BASE_CLASS} mt-1`}
            >
              <option value="all">Todas las modalidades</option>
              {MODALITY_OPTIONS.map((modality) => (
                <option key={modality} value={modality}>
                  {modality}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <p>
            Mostrando <strong className="text-slate-100">{filteredRolls.length}</strong>{' '}
            de <strong className="text-slate-100">{dataset.filmRolls.length}</strong>{' '}
            rollos / placas
          </p>
          {hasActiveFilters ? (
            <Button variant="ghost" onClick={handleClearFilters}>
              <X className="h-4 w-4" aria-hidden="true" />
              Limpiar filtros
            </Button>
          ) : null}
        </div>
      </div>

      {/* Listado o estado vacío */}
      {filteredRolls.length === 0 ? (
        dataset.filmRolls.length === 0 ? (
          <EmptyState
            icon={<Film className="h-6 w-6" aria-hidden="true" />}
            title="No hay rollos ni placas registrados"
            description="Da de alta tu primer rollo o placa/chasis para asignarle un código inmutable y cargarlo en una sesión analógica."
            action={
              <Button variant="primary" onClick={handleOpenCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo rollo / placa
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Search className="h-6 w-6" aria-hidden="true" />}
            title="Sin resultados para los filtros actuales"
            description="Ajusta la búsqueda o limpia los filtros para volver a ver tu inventario."
            action={
              <Button variant="secondary" onClick={handleClearFilters}>
                Limpiar filtros
              </Button>
            }
          />
        )
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredRolls.map((roll) => {
            const stock = stockById.get(roll.filmStockId);
            const manufacturerName = stock
              ? manufacturerNameById.get(stock.manufacturerId)
              : undefined;
            const format = formatById.get(roll.formatId);
            const showArchiveButton = canManuallyArchive(roll.status);

            return (
              <li
                key={roll.id}
                className="flex min-w-0 flex-col rounded-xl border border-slate-700/90 bg-slate-900 p-4 shadow-sm"
              >
                {/* Código inmutable y estado */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="font-mono text-base font-bold tracking-wider text-amber-300 break-all">
                    {roll.code}
                  </span>
                  <StatusBadge status={roll.status} />
                </div>

                {/* Película y fabricante */}
                <div className="mt-2 min-w-0">
                  <h2 className="text-base font-semibold text-slate-50 break-words">
                    {stock?.name ?? 'Película no encontrada'}
                  </h2>
                  {manufacturerName ? (
                    <p className="text-xs text-slate-300 break-words">
                      {manufacturerName}
                    </p>
                  ) : null}
                </div>

                {/* Badges de formato y modalidad */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-100">
                    {roll.modality === 'Placa/Chasis' ? (
                      <Layers className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    ) : (
                      <Film className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    )}
                    {roll.modality}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs font-medium text-slate-200">
                    {roll.formatCategory}
                  </span>
                  {format && format.name !== roll.formatCategory ? (
                    <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs text-slate-300 break-words">
                      {format.name}
                    </span>
                  ) : null}
                </div>

                {/* Detalles técnicos */}
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                  <div>
                    <dt className="text-slate-400">Exposiciones</dt>
                    <dd className="mt-0.5 font-semibold text-slate-100">
                      {roll.expectedExposures}{' '}
                      {roll.modality === 'Placa/Chasis' ? 'placa' : 'exp.'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">ISO efectivo</dt>
                    <dd className="mt-0.5 font-semibold text-slate-100">
                      ISO {roll.plannedEffectiveIso}
                    </dd>
                  </div>
                  {roll.holderLabel ? (
                    <div className="col-span-2">
                      <dt className="text-slate-400">Etiqueta / Chasis</dt>
                      <dd className="mt-0.5 font-medium text-slate-100 break-words">
                        {roll.holderLabel}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {/* Notas */}
                {roll.notes ? (
                  <p className="mt-3 text-xs leading-relaxed text-slate-300 break-words">
                    {roll.notes}
                  </p>
                ) : null}

                {/* Motivo de archivo */}
                {roll.status === 'Archivado' ? (
                  <div className="mt-3 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs text-slate-200">
                    <span className="font-semibold text-slate-100">
                      Motivo de archivo:
                    </span>{' '}
                    <span className="break-words">
                      {roll.archiveReason || 'Sin motivo especificado.'}
                    </span>
                  </div>
                ) : null}

                {/* Acciones */}
                {roll.sessionId !== null ||
                roll.devSessionId !== null ||
                showArchiveButton ? (
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                    {roll.sessionId !== null ? (
                      <Button
                        variant="secondary"
                        onClick={() => openSessionDetail(roll.sessionId)}
                        className="flex-1 sm:flex-none"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        Ver sesión
                      </Button>
                    ) : null}

                    {roll.devSessionId !== null ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          if (roll.devSessionId !== null) {
                            handleOpenLinkedDevSession(roll.devSessionId);
                          }
                        }}
                        className="flex-1 sm:flex-none"
                      >
                        <FlaskConical className="h-4 w-4" aria-hidden="true" />
                        Ver revelado
                      </Button>
                    ) : null}

                    {showArchiveButton ? (
                      <Button
                        variant="ghost"
                        onClick={() => handleOpenArchiveModal(roll)}
                        className="ml-auto text-slate-200 hover:text-red-200"
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        Archivar
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal: Nuevo rollo / placa */}
      <Modal
        open={createModalOpen}
        title="Nuevo rollo / placa"
        description="El código único ({PREFIJO}-{AÑO}-{NNN}) se genera automáticamente al guardar y es inmutable."
        onClose={handleCloseCreateModal}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={handleCloseCreateModal}
              disabled={createSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="create-film-roll-form"
              variant="primary"
              disabled={
                createSubmitting ||
                activeFilmStocks.length === 0 ||
                compatibleFormats.length === 0
              }
            >
              {createSubmitting ? 'Guardando…' : 'Crear en Stock'}
            </Button>
          </>
        }
      >
        <form
          id="create-film-roll-form"
          onSubmit={(event) => {
            void handleSubmitCreate(event);
          }}
          className="space-y-4"
        >
          {createError ? (
            <ErrorBanner
              message={createError}
              onDismiss={() => setCreateError(null)}
            />
          ) : null}

          {activeFilmStocks.length === 0 ? (
            <ErrorBanner message="No hay tipos de película activos en el catálogo. Activa o crea uno en Catálogos antes de dar de alta un rollo o placa." />
          ) : null}

          <div>
            <label htmlFor="new-roll-stock" className={LABEL_BASE_CLASS}>
              Tipo de película
            </label>
            <select
              id="new-roll-stock"
              value={selectedStockId}
              onChange={(event) => handleStockChange(event.target.value)}
              className={`${INPUT_BASE_CLASS} mt-1`}
              required
              disabled={activeFilmStocks.length === 0}
            >
              <option value="" disabled>
                Selecciona una película…
              </option>
              {activeFilmStocks.map((stock) => {
                const manufacturer = manufacturerNameById.get(stock.manufacturerId);
                return (
                  <option key={stock.id} value={stock.id}>
                    {stock.name}
                    {manufacturer ? ` — ${manufacturer}` : ''} (ISO {stock.nominalIso})
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label htmlFor="new-roll-format" className={LABEL_BASE_CLASS}>
              Formato analógico compatible
            </label>
            <select
              id="new-roll-format"
              value={selectedFormatId}
              onChange={(event) => handleFormatChange(event.target.value)}
              className={`${INPUT_BASE_CLASS} mt-1`}
              required
              disabled={compatibleFormats.length === 0}
            >
              <option value="" disabled>
                Selecciona un formato…
              </option>
              {compatibleFormats.map((format) => (
                <option key={format.id} value={format.id}>
                  {format.name} ({format.category}
                  {format.codePrefix ? ` · ${format.codePrefix}` : ''})
                </option>
              ))}
            </select>
            {selectedStock && compatibleFormats.length === 0 ? (
              <p className="mt-1.5 text-xs text-orange-200">
                No hay formatos analógicos activos compatibles con{' '}
                {selectedStock.name}.
              </p>
            ) : null}
          </div>

          {selectedFormat ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200">
              <span>Modalidad asignada:</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/60 bg-amber-950/80 px-2.5 py-0.5 font-semibold text-amber-200">
                {isLargeFormat ? 'Placa/Chasis' : 'Rollo'}
              </span>
              {selectedFormat.codePrefix ? (
                <span className="ml-auto font-mono text-slate-300">
                  Prefijo: {selectedFormat.codePrefix}
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-roll-exposures" className={LABEL_BASE_CLASS}>
                Exposiciones esperadas
              </label>
              <input
                id="new-roll-exposures"
                type="number"
                min={1}
                step={1}
                value={isLargeFormat ? '1' : expectedExposures}
                onChange={(event) => {
                  if (!isLargeFormat) {
                    setExpectedExposures(event.target.value);
                  }
                }}
                readOnly={isLargeFormat}
                disabled={isLargeFormat}
                required
                className={`${INPUT_BASE_CLASS} mt-1`}
              />
              {isLargeFormat ? (
                <p className="mt-1 text-xs text-amber-200">
                  Gran Formato fija automáticamente 1 exposición activa por placa/chasis.
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="new-roll-iso" className={LABEL_BASE_CLASS}>
                ISO efectivo planeado
              </label>
              <input
                id="new-roll-iso"
                type="number"
                min={1}
                step={1}
                value={plannedEffectiveIso}
                onChange={(event) => setPlannedEffectiveIso(event.target.value)}
                required
                className={`${INPUT_BASE_CLASS} mt-1`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-roll-holder" className={LABEL_BASE_CLASS}>
              Etiqueta de chasis / respaldo (opcional)
            </label>
            <input
              id="new-roll-holder"
              type="text"
              value={holderLabel}
              onChange={(event) => setHolderLabel(event.target.value)}
              placeholder="Ej. Chasis #3 - Cara A"
              className={`${INPUT_BASE_CLASS} mt-1`}
            />
          </div>

          <div>
            <label htmlFor="new-roll-notes" className={LABEL_BASE_CLASS}>
              Notas (opcional)
            </label>
            <textarea
              id="new-roll-notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Detalles de carga, push/pull previsto o almacenamiento…"
              className={`${INPUT_BASE_CLASS} mt-1 min-h-20 resize-y`}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Archivar rollo / placa (irreversible) */}
      <Modal
        open={archiveTarget !== null}
        title="Archivar rollo / placa"
        description={
          archiveTarget
            ? `Código inmutable: ${archiveTarget.code}`
            : undefined
        }
        onClose={handleCloseArchiveModal}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={handleCloseArchiveModal}
              disabled={archiveSubmitting}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void handleConfirmArchive();
              }}
              disabled={archiveSubmitting}
            >
              {archiveSubmitting ? 'Archivando…' : 'Confirmar archivo'}
            </Button>
          </>
        }
      >
        {archiveTarget ? (
          <div className="space-y-4">
            {archiveError ? (
              <ErrorBanner
                message={archiveError}
                onDismiss={() => setArchiveError(null)}
              />
            ) : null}

            <div className="flex items-start gap-2.5 rounded-lg border border-orange-500/70 bg-orange-950/70 px-3 py-2.5 text-sm text-orange-100">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-orange-300"
                aria-hidden="true"
              />
              <p className="leading-snug break-words">
                Esta acción es <strong>irreversible</strong>. El rollo o placa pasará a estado{' '}
                <strong>Archivado</strong>, no podrá reactivarse ni cargarse en una sesión, y su
                código{' '}
                <span className="font-mono font-bold text-amber-200">
                  {archiveTarget.code}
                </span>{' '}
                jamás será reutilizado.
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-300">
              <p className="font-semibold text-slate-100">
                {stockById.get(archiveTarget.filmStockId)?.name ?? 'Película'}
              </p>
              <p className="mt-1">Estado actual: {archiveTarget.status}</p>
            </div>

            <div>
              <label htmlFor="archive-roll-reason" className={LABEL_BASE_CLASS}>
                Motivo (opcional)
              </label>
              <textarea
                id="archive-roll-reason"
                rows={3}
                value={archiveReason}
                onChange={(event) => setArchiveReason(event.target.value)}
                placeholder="Ej. Velado accidentalmente, daño físico o archivado final."
                className={`${INPUT_BASE_CLASS} mt-1 min-h-20 resize-y`}
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
