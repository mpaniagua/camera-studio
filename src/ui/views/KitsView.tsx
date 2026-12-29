import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  Camera,
  Check,
  Edit2,
  Info,
  Lock,
  Package,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { useCameraStudioStore } from '../../application/store';
import { getKitLensIds, type KitInput } from '../../domain/kitRules';
import type {
  Accessory,
  CameraBody,
  EntityId,
  Exposure,
  Kit,
  Lens,
  LensMount,
  PhotoSession,
} from '../../domain/types';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';

type StatusFilter = 'Activos' | 'Archivados' | 'Todos';

interface KitFormState {
  readonly name: string;
  readonly bodyId: EntityId;
  readonly defaultLensId: EntityId;
  readonly additionalLensIds: readonly EntityId[];
  readonly accessoryIds: readonly EntityId[];
  readonly notes: string;
}

const EMPTY_FORM: KitFormState = {
  name: '',
  bodyId: '',
  defaultLensId: '',
  additionalLensIds: [],
  accessoryIds: [],
  notes: '',
};

function formatBodyDisplayName(body: CameraBody): string {
  const base = `${body.brand} ${body.model}`.trim();
  return body.nickname.trim().length > 0 ? `${base} «${body.nickname.trim()}»` : base;
}

function formatFocalLength(lens: Lens): string {
  if (lens.focalLengthMinMm === lens.focalLengthMaxMm) {
    return `${lens.focalLengthMinMm}mm`;
  }
  return `${lens.focalLengthMinMm}-${lens.focalLengthMaxMm}mm`;
}

function formatLensDisplayName(lens: Lens): string {
  return `${lens.brand} ${lens.model} · ${formatFocalLength(lens)} f/${lens.maxAperture}`;
}

function formatFixedLensSpec(body: CameraBody): string | null {
  if (body.interchangeableLens || body.fixedLens === null) {
    return null;
  }
  return `${body.fixedLens.focalLengthMm}mm f/${body.fixedLens.maxAperture}`;
}

function computeLockedLensIdsForKit(
  kitId: EntityId,
  sessions: readonly PhotoSession[],
  exposures: readonly Exposure[],
): Set<EntityId> {
  const openSessionIds = new Set<EntityId>();
  for (const session of sessions) {
    if (session.kitId === kitId && session.status === 'En curso') {
      openSessionIds.add(session.id);
    }
  }
  const locked = new Set<EntityId>();
  if (openSessionIds.size === 0) {
    return locked;
  }
  for (const exposure of exposures) {
    if (
      openSessionIds.has(exposure.sessionId) &&
      exposure.status === 'Activa' &&
      exposure.lensId !== null
    ) {
      locked.add(exposure.lensId);
    }
  }
  return locked;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Vista de gestión de Kits de equipo reutilizables con validación estricta de
 * compatibilidad de monturas y accesorios, protección estructural de ediciones
 * sobre Kits con sesiones y archivado sin borrado físico.
 * @see REQ-014..REQ-018 (AC-014.1..AC-018.1), NFR-004, NFR-008
 */
export function KitsView() {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const saveKit = useCameraStudioStore((state) => state.saveKit);
  const toggleGearOrKitStatus = useCameraStudioStore(
    (state) => state.toggleGearOrKitStatus,
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Activos');
  const [viewError, setViewError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingKit, setEditingKit] = useState<Kit | null>(null);
  const [form, setForm] = useState<KitFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<Kit | null>(null);
  const [toggling, setToggling] = useState(false);

  const bodyById = useMemo(() => {
    const map = new Map<EntityId, CameraBody>();
    for (const body of dataset.cameraBodies) {
      map.set(body.id, body);
    }
    return map;
  }, [dataset.cameraBodies]);

  const lensById = useMemo(() => {
    const map = new Map<EntityId, Lens>();
    for (const lens of dataset.lenses) {
      map.set(lens.id, lens);
    }
    return map;
  }, [dataset.lenses]);

  const accessoryById = useMemo(() => {
    const map = new Map<EntityId, Accessory>();
    for (const accessory of dataset.accessories) {
      map.set(accessory.id, accessory);
    }
    return map;
  }, [dataset.accessories]);

  const mountById = useMemo(() => {
    const map = new Map<EntityId, LensMount>();
    for (const mount of dataset.lensMounts) {
      map.set(mount.id, mount);
    }
    return map;
  }, [dataset.lensMounts]);

  const sessionStatsByKitId = useMemo(() => {
    const map = new Map<EntityId, { total: number; open: number }>();
    for (const session of dataset.photoSessions) {
      const current = map.get(session.kitId) ?? { total: 0, open: 0 };
      map.set(session.kitId, {
        total: current.total + 1,
        open: current.open + (session.status === 'En curso' ? 1 : 0),
      });
    }
    return map;
  }, [dataset.photoSessions]);

  const filteredKits = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return dataset.kits
      .filter((kit) => {
        if (statusFilter === 'Activos') return kit.status === 'Activo';
        if (statusFilter === 'Archivados') return kit.status === 'Archivado';
        return true;
      })
      .filter((kit) => {
        if (query.length === 0) return true;
        const body = bodyById.get(kit.bodyId);
        const bodyText = body ? formatBodyDisplayName(body) : '';
        const lensTexts = getKitLensIds(kit)
          .map((id) => {
            const lens = lensById.get(id);
            return lens ? formatLensDisplayName(lens) : '';
          })
          .join(' ');
        const accessoryTexts = kit.accessoryIds
          .map((id) => accessoryById.get(id)?.name ?? '')
          .join(' ');
        const haystack = [kit.name, bodyText, lensTexts, accessoryTexts, kit.notes]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [
    dataset.kits,
    statusFilter,
    searchQuery,
    bodyById,
    lensById,
    accessoryById,
  ]);

  const selectedBody = form.bodyId ? bodyById.get(form.bodyId) ?? null : null;

  const editingKitHasSessions = useMemo(() => {
    if (!editingKit) return false;
    return (sessionStatsByKitId.get(editingKit.id)?.total ?? 0) > 0;
  }, [editingKit, sessionStatsByKitId]);

  const lockedLensIds = useMemo(() => {
    if (!editingKit) return new Set<EntityId>();
    return computeLockedLensIdsForKit(
      editingKit.id,
      dataset.photoSessions,
      dataset.exposures,
    );
  }, [editingKit, dataset.photoSessions, dataset.exposures]);

  const existingKitLensIds = useMemo(() => {
    if (!editingKit) return new Set<EntityId>();
    return new Set<EntityId>(getKitLensIds(editingKit));
  }, [editingKit]);

  const existingKitAccessoryIds = useMemo(() => {
    if (!editingKit) return new Set<EntityId>();
    return new Set<EntityId>(editingKit.accessoryIds);
  }, [editingKit]);

  const selectableBodies = useMemo(() => {
    return dataset.cameraBodies
      .filter((body) => {
        if (body.status === 'Activo') return true;
        return editingKit !== null && body.id === editingKit.bodyId;
      })
      .sort((a, b) =>
        formatBodyDisplayName(a).localeCompare(formatBodyDisplayName(b), 'es'),
      );
  }, [dataset.cameraBodies, editingKit]);

  const compatibleLenses = useMemo(() => {
    if (!selectedBody || !selectedBody.interchangeableLens || !selectedBody.mountId) {
      return [];
    }
    return dataset.lenses
      .filter((lens) => {
        if (lens.mountId !== selectedBody.mountId) return false;
        if (lens.status === 'Activo') return true;
        return editingKit !== null && existingKitLensIds.has(lens.id);
      })
      .sort((a, b) =>
        formatLensDisplayName(a).localeCompare(formatLensDisplayName(b), 'es'),
      );
  }, [selectedBody, dataset.lenses, editingKit, existingKitLensIds]);

  const compatibleAccessories = useMemo(() => {
    if (!selectedBody) return [];
    return dataset.accessories
      .filter((accessory) => {
        if (!accessory.compatibleBodyIds.includes(selectedBody.id)) return false;
        if (accessory.status === 'Activo') return true;
        return editingKit !== null && existingKitAccessoryIds.has(accessory.id);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [selectedBody, dataset.accessories, editingKit, existingKitAccessoryIds]);

  const openCreateModal = () => {
    setEditingKit(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (kit: Kit) => {
    setEditingKit(kit);
    setForm({
      name: kit.name,
      bodyId: kit.bodyId,
      defaultLensId: kit.defaultLensId ?? '',
      additionalLensIds: [...kit.additionalLensIds],
      accessoryIds: [...kit.accessoryIds],
      notes: kit.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setFormError(null);
  };

  const handleBodyChange = (nextBodyId: EntityId) => {
    const nextBody = nextBodyId ? bodyById.get(nextBodyId) ?? null : null;
    setForm((prev) => {
      if (!nextBody) {
        return {
          ...prev,
          bodyId: '',
          defaultLensId: '',
          additionalLensIds: [],
          accessoryIds: [],
        };
      }
      const nextCompatibleAccessories = prev.accessoryIds.filter((accId) => {
        const accessory = accessoryById.get(accId);
        return accessory ? accessory.compatibleBodyIds.includes(nextBody.id) : false;
      });
      if (!nextBody.interchangeableLens) {
        return {
          ...prev,
          bodyId: nextBody.id,
          defaultLensId: '',
          additionalLensIds: [],
          accessoryIds: nextCompatibleAccessories,
        };
      }
      const prevDefaultLens = prev.defaultLensId
        ? lensById.get(prev.defaultLensId)
        : undefined;
      const keepDefault =
        prevDefaultLens && prevDefaultLens.mountId === nextBody.mountId
          ? prevDefaultLens.id
          : '';
      const nextAdditional = prev.additionalLensIds.filter((lensId) => {
        if (lensId === keepDefault) return false;
        const lens = lensById.get(lensId);
        return lens ? lens.mountId === nextBody.mountId : false;
      });
      return {
        ...prev,
        bodyId: nextBody.id,
        defaultLensId: keepDefault,
        additionalLensIds: nextAdditional,
        accessoryIds: nextCompatibleAccessories,
      };
    });
    setFormError(null);
  };

  const handleDefaultLensChange = (nextDefaultLensId: EntityId) => {
    setForm((prev) => {
      const prevDefault = prev.defaultLensId;
      const nextAdditionalSet = new Set(
        prev.additionalLensIds.filter((id) => id !== nextDefaultLensId),
      );
      if (prevDefault && prevDefault !== nextDefaultLensId && lockedLensIds.has(prevDefault)) {
        nextAdditionalSet.add(prevDefault);
      }
      return {
        ...prev,
        defaultLensId: nextDefaultLensId,
        additionalLensIds: Array.from(nextAdditionalSet),
      };
    });
    setFormError(null);
  };

  const toggleAdditionalLens = (lensId: EntityId) => {
    if (lockedLensIds.has(lensId) && form.additionalLensIds.includes(lensId)) {
      return;
    }
    setForm((prev) => {
      const exists = prev.additionalLensIds.includes(lensId);
      const next = exists
        ? prev.additionalLensIds.filter((id) => id !== lensId)
        : [...prev.additionalLensIds, lensId];
      return { ...prev, additionalLensIds: next };
    });
    setFormError(null);
  };

  const toggleAccessory = (accessoryId: EntityId) => {
    setForm((prev) => {
      const exists = prev.accessoryIds.includes(accessoryId);
      const next = exists
        ? prev.accessoryIds.filter((id) => id !== accessoryId)
        : [...prev.accessoryIds, accessoryId];
      return { ...prev, accessoryIds: next };
    });
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!form.bodyId) {
      setFormError('Debes seleccionar un cuerpo o cámara para el Kit.');
      return;
    }

    const body = bodyById.get(form.bodyId);
    const input: KitInput = {
      name: form.name,
      bodyId: form.bodyId,
      defaultLensId:
        body?.interchangeableLens && form.defaultLensId.length > 0
          ? form.defaultLensId
          : null,
      additionalLensIds: body?.interchangeableLens ? form.additionalLensIds : [],
      accessoryIds: form.accessoryIds,
      notes: form.notes,
    };

    setSaving(true);
    try {
      await saveKit(input, editingKit?.id);
      setModalOpen(false);
      setEditingKit(null);
      setForm(EMPTY_FORM);
    } catch (error) {
      setFormError(getErrorMessage(error, 'No se pudo guardar el Kit.'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!confirmTarget) return;
    setToggling(true);
    setViewError(null);
    const nextStatus = confirmTarget.status === 'Activo' ? 'Archivado' : 'Activo';
    try {
      await toggleGearOrKitStatus('kits', confirmTarget.id, nextStatus);
      setConfirmTarget(null);
    } catch (error) {
      setViewError(
        getErrorMessage(error, 'No se pudo actualizar el estado del Kit.'),
      );
      setConfirmTarget(null);
    } finally {
      setToggling(false);
    }
  };

  const statusOptions: readonly StatusFilter[] = ['Activos', 'Archivados', 'Todos'];
  const selectedBodyMount = selectedBody?.mountId
    ? mountById.get(selectedBody.mountId) ?? null
    : null;

  return (
    <section className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-50 sm:text-2xl">
            Kits de Equipo
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Combinaciones reutilizables de cuerpo, lentes y accesorios con
            compatibilidad estricta de montura.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={openCreateModal}
          className="w-full shrink-0 sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo Kit
        </Button>
      </header>

      {viewError ? (
        <ErrorBanner message={viewError} onDismiss={() => setViewError(null)} />
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Buscar por nombre, cuerpo, lente o accesorio…"
            aria-label="Buscar Kits"
            className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filtrar Kits por estado"
        >
          {statusOptions.map((option) => {
            const active = statusFilter === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => setStatusFilter(option)}
                aria-pressed={active}
                className={[
                  'min-h-11 rounded-lg border px-3.5 text-sm font-medium transition-colors cursor-pointer',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                  active
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700',
                ].join(' ')}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">
        {filteredKits.length}{' '}
        {filteredKits.length === 1 ? 'Kit mostrado' : 'Kits mostrados'}
      </p>

      {filteredKits.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6" aria-hidden="true" />}
          title={
            dataset.kits.length === 0
              ? 'Aún no tienes Kits registrados'
              : 'No hay Kits que coincidan con el filtro'
          }
          description={
            dataset.kits.length === 0
              ? 'Agrupa un cuerpo con lentes de su misma montura y accesorios compatibles para iniciar sesiones más rápido.'
              : 'Prueba cambiando la búsqueda o seleccionando otro filtro de estado.'
          }
          action={
            dataset.kits.length === 0 ? (
              <Button variant="primary" onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Crear primer Kit
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredKits.map((kit) => {
            const body = bodyById.get(kit.bodyId) ?? null;
            const mount = body?.mountId ? mountById.get(body.mountId) ?? null : null;
            const fixedSpec = body ? formatFixedLensSpec(body) : null;
            const defaultLens = kit.defaultLensId
              ? lensById.get(kit.defaultLensId) ?? null
              : null;
            const additionalLenses = kit.additionalLensIds
              .map((id) => lensById.get(id))
              .filter((lens): lens is Lens => lens !== undefined);
            const accessories = kit.accessoryIds
              .map((id) => accessoryById.get(id))
              .filter((acc): acc is Accessory => acc !== undefined);
            const stats = sessionStatsByKitId.get(kit.id) ?? { total: 0, open: 0 };

            return (
              <article
                key={kit.id}
                className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-4 shadow-sm"
              >
                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 text-base font-semibold text-slate-50 break-words">
                      {kit.name}
                    </h2>
                    <StatusBadge status={kit.status} className="shrink-0" />
                  </div>

                  {body ? (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
                        <Camera className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        Cuerpo
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-100 break-words">
                        {formatBodyDisplayName(body)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={body.technology} />
                        {body.interchangeableLens ? (
                          <StatusBadge
                            status={mount ? `Montura ${mount.name}` : 'Montura'}
                            tone="neutral"
                          />
                        ) : (
                          <StatusBadge
                            status={
                              fixedSpec
                                ? `Lente fijo ${fixedSpec}`
                                : 'Lente fijo integrado'
                            }
                            tone="info"
                          />
                        )}
                        {body.status === 'Archivado' ? (
                          <StatusBadge status="Cuerpo archivado" tone="warning" />
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-red-300">
                      Cuerpo no encontrado ({kit.bodyId}).
                    </p>
                  )}

                  <div className="flex flex-col gap-2 text-sm">
                    <div>
                      <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                        Óptica
                      </span>
                      {body && !body.interchangeableLens ? (
                        <p className="mt-0.5 text-slate-200">
                          Lente integrado del cuerpo
                          {fixedSpec ? ` (${fixedSpec})` : ''}.
                        </p>
                      ) : defaultLens ? (
                        <ul className="mt-1 space-y-1 text-slate-200">
                          <li className="flex flex-wrap items-baseline gap-1.5 break-words">
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200">
                              Por defecto
                            </span>
                            <span>{formatLensDisplayName(defaultLens)}</span>
                            {defaultLens.status === 'Archivado' ? (
                              <span className="text-xs text-orange-300">
                                (Archivado)
                              </span>
                            ) : null}
                          </li>
                          {additionalLenses.map((lens) => (
                            <li
                              key={lens.id}
                              className="flex flex-wrap items-baseline gap-1.5 text-slate-300 break-words"
                            >
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-300">
                                Adicional
                              </span>
                              <span>{formatLensDisplayName(lens)}</span>
                              {lens.status === 'Archivado' ? (
                                <span className="text-xs text-orange-300">
                                  (Archivado)
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-0.5 text-slate-400">
                          Sin lente asignado.
                        </p>
                      )}
                    </div>

                    {accessories.length > 0 ? (
                      <div>
                        <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                          Accesorios ({accessories.length})
                        </span>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {accessories.map((accessory) => (
                            <li
                              key={accessory.id}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs text-slate-200"
                            >
                              <Wrench className="h-3 w-3 text-slate-400" aria-hidden="true" />
                              <span className="break-words">{accessory.name}</span>
                              {accessory.status === 'Archivado' ? (
                                <span className="text-orange-300">(Archivado)</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {kit.notes.trim().length > 0 ? (
                      <p className="rounded-lg bg-slate-950/60 px-2.5 py-2 text-xs text-slate-300 break-words">
                        {kit.notes}
                      </p>
                    ) : null}

                    {stats.total > 0 ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-400">
                        <span>
                          {stats.total}{' '}
                          {stats.total === 1 ? 'sesión' : 'sesiones'} registradas
                        </span>
                        {stats.open > 0 ? (
                          <StatusBadge
                            status={`${stats.open} en curso`}
                            tone="amber"
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                  <Button
                    variant="secondary"
                    onClick={() => openEditModal(kit)}
                    className="flex-1"
                  >
                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                    Editar
                  </Button>
                  <Button
                    variant={kit.status === 'Activo' ? 'ghost' : 'secondary'}
                    onClick={() => setConfirmTarget(kit)}
                    className="flex-1"
                  >
                    {kit.status === 'Activo' ? (
                      <>
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        Archivar
                      </>
                    ) : (
                      <>
                        <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                        Reactivar
                      </>
                    )}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingKit ? `Editar Kit: ${editingKit.name}` : 'Nuevo Kit'}
        description="Combina un cuerpo con óptica de su misma montura y accesorios explícitamente compatibles."
        onClose={closeModal}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="kit-form"
              disabled={saving}
            >
              {saving
                ? 'Guardando…'
                : editingKit
                  ? 'Guardar cambios'
                  : 'Crear Kit'}
            </Button>
          </>
        }
      >
        <form
          id="kit-form"
          onSubmit={handleSubmit}
          className="flex flex-col gap-5"
        >
          {formError ? (
            <ErrorBanner
              message={formError}
              onDismiss={() => setFormError(null)}
            />
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="kit-name"
              className="text-sm font-medium text-slate-200"
            >
              Nombre del Kit <span className="text-amber-400">*</span>
            </label>
            <input
              id="kit-name"
              type="text"
              required
              value={form.name}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, name: event.target.value }))
              }
              placeholder="Ej. Callejero 35mm, Retrato FM2…"
              className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="kit-body"
              className="text-sm font-medium text-slate-200"
            >
              Cuerpo / Cámara <span className="text-amber-400">*</span>
            </label>
            <select
              id="kit-body"
              required
              value={form.bodyId}
              disabled={editingKitHasSessions}
              onChange={(event) => handleBodyChange(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Selecciona un cuerpo…</option>
              {selectableBodies.map((body) => {
                const mount = body.mountId
                  ? mountById.get(body.mountId) ?? null
                  : null;
                const lensSummary = body.interchangeableLens
                  ? mount
                    ? `Montura ${mount.name}`
                    : 'Lente intercambiable'
                  : 'Lente fijo';
                const archivedSuffix =
                  body.status === 'Archivado' ? ' (Archivado)' : '';
                return (
                  <option key={body.id} value={body.id}>
                    {formatBodyDisplayName(body)} · {body.technology} ·{' '}
                    {lensSummary}
                    {archivedSuffix}
                  </option>
                );
              })}
            </select>
            {editingKitHasSessions ? (
              <p className="flex items-start gap-2 rounded-lg border border-amber-700/70 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Este Kit ya tiene sesiones fotográficas registradas; el cuerpo
                  no puede modificarse para preservar la integridad del historial.
                </span>
              </p>
            ) : null}
          </div>

          {selectedBody ? (
            <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Lentes del Kit
                </h3>
                {selectedBody.interchangeableLens && selectedBodyMount ? (
                  <StatusBadge
                    status={`Montura ${selectedBodyMount.name}`}
                    tone="amber"
                  />
                ) : null}
              </div>

              {!selectedBody.interchangeableLens ? (
                <p className="flex items-start gap-2 rounded-lg border border-sky-700/70 bg-sky-950/50 px-3 py-2.5 text-sm text-sky-100">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
                  <span>
                    Este cuerpo es de lente fijo
                    {formatFixedLensSpec(selectedBody)
                      ? ` (${formatFixedLensSpec(selectedBody)})`
                      : ''}
                    : las exposiciones usan su lente integrado y no se pueden
                    agregar lentes externos.
                  </span>
                </p>
              ) : compatibleLenses.length === 0 ? (
                <p className="flex items-start gap-2 rounded-lg border border-orange-700/70 bg-orange-950/50 px-3 py-2.5 text-sm text-orange-100">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-orange-300"
                    aria-hidden="true"
                  />
                  <span>
                    No hay lentes compatibles con la montura{' '}
                    <strong>{selectedBodyMount?.name ?? 'del cuerpo'}</strong>.
                    Los Kits no admiten adaptadores de montura; registra un lente
                    de esta misma montura en Equipo.
                  </span>
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="kit-default-lens"
                      className="text-sm font-medium text-slate-200"
                    >
                      Lente por defecto <span className="text-amber-400">*</span>
                    </label>
                    <select
                      id="kit-default-lens"
                      required
                      value={form.defaultLensId}
                      onChange={(event) =>
                        handleDefaultLensChange(event.target.value)
                      }
                      className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                    >
                      <option value="">Selecciona el lente por defecto…</option>
                      {compatibleLenses.map((lens) => {
                        const isLocked = lockedLensIds.has(lens.id);
                        return (
                          <option key={lens.id} value={lens.id}>
                            {formatLensDisplayName(lens)}
                            {lens.status === 'Archivado' ? ' (Archivado)' : ''}
                            {isLocked ? ' — En uso en sesión en curso' : ''}
                          </option>
                        );
                      })}
                    </select>
                    {form.defaultLensId && lockedLensIds.has(form.defaultLensId) ? (
                      <p className="flex items-start gap-2 text-xs text-amber-200">
                        <Lock
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          Este lente está en uso en una exposición activa de una
                          sesión en curso. Si eliges otro como predeterminado, se
                          conservará como lente adicional del Kit.
                        </span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium text-slate-200">
                      Lentes adicionales (opcional)
                    </span>
                    <div className="grid grid-cols-1 gap-2">
                      {compatibleLenses
                        .filter((lens) => lens.id !== form.defaultLensId)
                        .map((lens) => {
                          const checked = form.additionalLensIds.includes(lens.id);
                          const isLocked = lockedLensIds.has(lens.id) && checked;
                          return (
                            <label
                              key={lens.id}
                              className={[
                                'flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors',
                                checked
                                  ? 'border-amber-500/70 bg-amber-950/30 text-slate-100'
                                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800',
                                isLocked ? 'cursor-not-allowed' : 'cursor-pointer',
                              ].join(' ')}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isLocked}
                                onChange={() => toggleAdditionalLens(lens.id)}
                                className="h-5 w-5 shrink-0 rounded accent-amber-500"
                              />
                              <span className="min-w-0 flex-1 break-words">
                                {formatLensDisplayName(lens)}
                                {lens.status === 'Archivado' ? (
                                  <span className="ml-1.5 text-xs text-orange-300">
                                    (Archivado)
                                  </span>
                                ) : null}
                              </span>
                              {lockedLensIds.has(lens.id) ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-600/80 bg-amber-950/80 px-2 py-0.5 text-xs font-medium text-amber-200">
                                  <Lock className="h-3 w-3" aria-hidden="true" />
                                  En uso
                                </span>
                              ) : null}
                            </label>
                          );
                        })}
                      {compatibleLenses.filter(
                        (lens) => lens.id !== form.defaultLensId,
                      ).length === 0 ? (
                        <p className="text-xs text-slate-400">
                          No hay otros lentes de esta montura disponibles para
                          agregar como adicionales.
                        </p>
                      ) : null}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {selectedBody ? (
            <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Accesorios compatibles
                </h3>
                <span className="text-xs text-slate-400">
                  {form.accessoryIds.length} seleccionados
                </span>
              </div>

              {compatibleAccessories.length === 0 ? (
                <p className="flex items-start gap-2 rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-2.5 text-xs leading-relaxed text-slate-300">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <span>
                    Ningún accesorio lista explícitamente a este cuerpo como
                    compatible. Por regla de integridad (INV-04), una lista de
                    compatibilidad vacía no implica compatibilidad universal.
                  </span>
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {compatibleAccessories.map((accessory) => {
                    const checked = form.accessoryIds.includes(accessory.id);
                    return (
                      <label
                        key={accessory.id}
                        className={[
                          'flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors cursor-pointer',
                          checked
                            ? 'border-amber-500/70 bg-amber-950/30 text-slate-100'
                            : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800',
                        ].join(' ')}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAccessory(accessory.id)}
                          className="h-5 w-5 shrink-0 rounded accent-amber-500"
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {accessory.name}
                          {accessory.status === 'Archivado' ? (
                            <span className="ml-1.5 text-xs text-orange-300">
                              (Archivado)
                            </span>
                          ) : null}
                        </span>
                        {checked ? (
                          <Check
                            className="h-4 w-4 shrink-0 text-amber-400"
                            aria-hidden="true"
                          />
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="kit-notes"
              className="text-sm font-medium text-slate-200"
            >
              Notas
            </label>
            <textarea
              id="kit-notes"
              rows={3}
              value={form.notes}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, notes: event.target.value }))
              }
              placeholder="Configuración habitual, filtros recomendados, bolsa o detalles operativos…"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget?.status === 'Activo'
            ? 'Archivar Kit'
            : 'Reactivar Kit'
        }
        message={
          confirmTarget?.status === 'Activo' ? (
            <p>
              ¿Archivar el Kit <strong>{confirmTarget.name}</strong>? No se
              borrará ningún dato: quedará oculto en selectores para nuevas
              sesiones, conservará su historial y podrás reactivarlo cuando lo
              necesites.
            </p>
          ) : (
            <p>
              ¿Reactivar el Kit <strong>{confirmTarget?.name}</strong> para que
              vuelva a estar disponible al iniciar sesiones?
            </p>
          )
        }
        confirmLabel={
          confirmTarget?.status === 'Activo' ? 'Archivar' : 'Reactivar'
        }
        confirmVariant={
          confirmTarget?.status === 'Activo' ? 'danger' : 'primary'
        }
        loading={toggling}
        onConfirm={handleConfirmStatusToggle}
        onCancel={() => {
          if (!toggling) setConfirmTarget(null);
        }}
      />
    </section>
  );
}
