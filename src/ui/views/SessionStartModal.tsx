import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Camera, Film, Info, Plus, ChevronDown, ChevronUp } from 'lucide-react';
import { selectEligibleRollsForBody } from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import { isRollCompatibleWithFrameFormat } from '../../domain/filmRollRules';
import type { EntityId, FilmRoll, NegativeFormat } from '../../domain/types';
import { Button, ErrorBanner, Modal } from '../components/Primitives';

/**
 * Propiedades del modal para iniciar una nueva sesión fotográfica.
 * @see REQ-018, REQ-019, REQ-026, REQ-027, REQ-028, NFR-004, NFR-008
 */
export interface SessionStartModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated?: (sessionId: EntityId) => void;
}

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-60';

const LABEL_CLASS = 'block text-sm font-medium text-slate-200';

function formatBodyDisplayName(
  brand: string,
  model: string,
  nickname: string,
): string {
  const base = `${brand} ${model}`.trim();
  return nickname.trim().length > 0 ? `${base} (${nickname.trim()})` : base;
}

function getSuggestedCapacity(
  roll: FilmRoll | undefined,
  frameFormat: NegativeFormat | undefined,
): string {
  if (!roll) {
    return '';
  }
  if (roll.modality === 'Placa/Chasis') {
    return '1';
  }
  if (frameFormat?.standardCapacity !== null && frameFormat?.standardCapacity !== undefined) {
    return String(frameFormat.standardCapacity);
  }
  return String(roll.expectedExposures);
}

/**
 * Modal de inicio de sesión fotográfica (analógica o digital) con soporte para
 * crear Kits al vuelo (`INV-04`) y dar de alta Rollos/Placas al vuelo (`INV-01`).
 * @see REQ-018, REQ-019, REQ-025..REQ-028, REQ-033, NFR-004, NFR-008
 */
export function SessionStartModal({
  open,
  onClose,
  onCreated,
}: SessionStartModalProps) {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const saveKit = useCameraStudioStore((state) => state.saveKit);
  const createFilmRoll = useCameraStudioStore((state) => state.createFilmRoll);
  const startPhotoSession = useCameraStudioStore(
    (state) => state.startPhotoSession,
  );

  // Campos principales de sesión
  const [title, setTitle] = useState('');
  const [kitId, setKitId] = useState<EntityId>('');
  const [filmRollId, setFilmRollId] = useState<EntityId>('');
  const [frameFormatId, setFrameFormatId] = useState<EntityId>('');
  const [overrideExpectedExposures, setOverrideExpectedExposures] =
    useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Panel inline: Crear kit al vuelo (REQ-018, INV-04)
  const [showInlineKit, setShowInlineKit] = useState(false);
  const [inlineKitName, setInlineKitName] = useState('');
  const [inlineKitBodyId, setInlineKitBodyId] = useState<EntityId>('');
  const [inlineKitDefaultLensId, setInlineKitDefaultLensId] =
    useState<EntityId>('');
  const [inlineKitAdditionalLensIds, setInlineKitAdditionalLensIds] = useState<
    readonly EntityId[]
  >([]);
  const [inlineKitAccessoryIds, setInlineKitAccessoryIds] = useState<
    readonly EntityId[]
  >([]);
  const [inlineKitNotes, setInlineKitNotes] = useState('');
  const [savingInlineKit, setSavingInlineKit] = useState(false);
  const [inlineKitError, setInlineKitError] = useState<string | null>(null);

  // Panel inline: Crear rollo / placa al vuelo (REQ-019, INV-01)
  const [showInlineRoll, setShowInlineRoll] = useState(false);
  const [inlineRollStockId, setInlineRollStockId] = useState<EntityId>('');
  const [inlineRollFormatId, setInlineRollFormatId] = useState<EntityId>('');
  const [inlineRollExpectedExposures, setInlineRollExpectedExposures] =
    useState('36');
  const [inlineRollPlannedIso, setInlineRollPlannedIso] = useState('400');
  const [inlineRollHolderLabel, setInlineRollHolderLabel] = useState('');
  const [inlineRollNotes, setInlineRollNotes] = useState('');
  const [savingInlineRoll, setSavingInlineRoll] = useState(false);
  const [inlineRollError, setInlineRollError] = useState<string | null>(null);

  const activeKits = useMemo(
    () => dataset.kits.filter((kit) => kit.status === 'Activo'),
    [dataset.kits],
  );
  const activeBodies = useMemo(
    () => dataset.cameraBodies.filter((body) => body.status === 'Activo'),
    [dataset.cameraBodies],
  );
  const activeLenses = useMemo(
    () => dataset.lenses.filter((lens) => lens.status === 'Activo'),
    [dataset.lenses],
  );
  const activeAccessories = useMemo(
    () => dataset.accessories.filter((acc) => acc.status === 'Activo'),
    [dataset.accessories],
  );
  const activeFilmStocks = useMemo(
    () => dataset.filmStocks.filter((stock) => stock.status === 'Activo'),
    [dataset.filmStocks],
  );
  const activeAnalogFormats = useMemo(
    () =>
      dataset.negativeFormats.filter(
        (format) => format.status === 'Activo' && format.category !== 'Digital',
      ),
    [dataset.negativeFormats],
  );

  const bodyById = useMemo(
    () => new Map(dataset.cameraBodies.map((body) => [body.id, body])),
    [dataset.cameraBodies],
  );
  const formatById = useMemo(
    () => new Map(dataset.negativeFormats.map((format) => [format.id, format])),
    [dataset.negativeFormats],
  );
  const stockById = useMemo(
    () => new Map(dataset.filmStocks.map((stock) => [stock.id, stock])),
    [dataset.filmStocks],
  );

  const selectedKit = useMemo(
    () => activeKits.find((kit) => kit.id === kitId),
    [activeKits, kitId],
  );
  const selectedBody = useMemo(
    () => (selectedKit ? bodyById.get(selectedKit.bodyId) : undefined),
    [bodyById, selectedKit],
  );

  const isDigital = selectedBody?.technology === 'Digital';
  const isAnalog = selectedBody?.technology === 'Analógica';

  const eligibleRolls = useMemo(() => {
    if (!selectedBody || selectedBody.technology !== 'Analógica') {
      return [];
    }
    return selectEligibleRollsForBody(dataset, selectedBody.id);
  }, [dataset, selectedBody]);

  const selectedRoll = useMemo(
    () => eligibleRolls.find((roll) => roll.id === filmRollId),
    [eligibleRolls, filmRollId],
  );

  const compatibleFrameFormats = useMemo(() => {
    if (!selectedBody || selectedBody.technology !== 'Analógica' || !selectedRoll) {
      return [];
    }
    const list: NegativeFormat[] = [];
    for (const fmtId of selectedBody.compatibleFormatIds) {
      const fmt = formatById.get(fmtId);
      if (fmt && fmt.status === 'Activo' && isRollCompatibleWithFrameFormat(selectedRoll, fmt)) {
        list.push(fmt);
      }
    }
    return list;
  }, [formatById, selectedBody, selectedRoll]);

  const selectedFrameFormat = useMemo(
    () => compatibleFrameFormats.find((fmt) => fmt.id === frameFormatId),
    [compatibleFrameFormats, frameFormatId],
  );

  // Datos filtrados para creación inline de Kit (INV-04)
  const inlineKitBody = useMemo(
    () => activeBodies.find((body) => body.id === inlineKitBodyId),
    [activeBodies, inlineKitBodyId],
  );
  const inlineKitCompatibleLenses = useMemo(() => {
    if (!inlineKitBody || !inlineKitBody.interchangeableLens) {
      return [];
    }
    return activeLenses.filter((lens) => lens.mountId === inlineKitBody.mountId);
  }, [activeLenses, inlineKitBody]);
  const inlineKitCompatibleAccessories = useMemo(() => {
    if (!inlineKitBody) {
      return [];
    }
    return activeAccessories.filter((acc) =>
      acc.compatibleBodyIds.includes(inlineKitBody.id),
    );
  }, [activeAccessories, inlineKitBody]);

  // Datos filtrados para creación inline de Rollo / Placa (REQ-019)
  const bodyCompatibleAnalogFormats = useMemo(() => {
    if (!selectedBody || selectedBody.technology !== 'Analógica') {
      return activeAnalogFormats;
    }
    const matched = activeAnalogFormats.filter((fmt) =>
      selectedBody.compatibleFormatIds.includes(fmt.id),
    );
    return matched.length > 0 ? matched : activeAnalogFormats;
  }, [activeAnalogFormats, selectedBody]);

  const bodySupportedCategories = useMemo(() => {
    const categories = new Set(bodyCompatibleAnalogFormats.map((f) => f.category));
    return categories;
  }, [bodyCompatibleAnalogFormats]);

  const inlineRollEligibleStocks = useMemo(() => {
    const matched = activeFilmStocks.filter((stock) =>
      stock.availableCategories.some((cat) => bodySupportedCategories.has(cat)),
    );
    return matched.length > 0 ? matched : activeFilmStocks;
  }, [activeFilmStocks, bodySupportedCategories]);

  const selectedInlineStock = useMemo(
    () => stockById.get(inlineRollStockId),
    [inlineRollStockId, stockById],
  );

  const inlineRollEligibleFormats = useMemo(() => {
    if (!selectedInlineStock) {
      return bodyCompatibleAnalogFormats;
    }
    return bodyCompatibleAnalogFormats.filter(
      (fmt) =>
        fmt.category !== 'Digital' &&
        selectedInlineStock.availableCategories.includes(fmt.category),
    );
  }, [bodyCompatibleAnalogFormats, selectedInlineStock]);

  const selectedInlineFormat = useMemo(
    () => formatById.get(inlineRollFormatId),
    [formatById, inlineRollFormatId],
  );
  const isInlinePlate = selectedInlineFormat?.category === 'Gran Formato';

  const wasOpenRef = useRef(false);

  // Reset al abrir modal (solo en transición cerrado -> abierto)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;

    setTitle('');
    setLocation('');
    setNotes('');
    setFormError(null);
    setSubmitting(false);

    const firstKit = activeKits[0];
    setKitId(firstKit?.id ?? '');
    setFilmRollId('');
    setFrameFormatId('');
    setOverrideExpectedExposures('');

    setShowInlineKit(false);
    setInlineKitName('');
    setInlineKitBodyId(activeBodies[0]?.id ?? '');
    setInlineKitDefaultLensId('');
    setInlineKitAdditionalLensIds([]);
    setInlineKitAccessoryIds([]);
    setInlineKitNotes('');
    setInlineKitError(null);

    setShowInlineRoll(false);
    setInlineRollHolderLabel('');
    setInlineRollNotes('');
    setInlineRollError(null);
  }, [open, activeKits, activeBodies]);

  // Sincronizar selección de rollo al cambiar kit/cuerpo
  useEffect(() => {
    if (!open) {
      return;
    }
    if (!isAnalog) {
      setFilmRollId('');
      setFrameFormatId('');
      setOverrideExpectedExposures('');
      setShowInlineRoll(false);
      return;
    }
    setFilmRollId((prev) =>
      eligibleRolls.some((roll) => roll.id === prev)
        ? prev
        : (eligibleRolls[0]?.id ?? ''),
    );
  }, [open, isAnalog, eligibleRolls]);

  // Sincronizar formato de cuadro al cambiar rollo
  useEffect(() => {
    if (!open || !isAnalog || !selectedRoll) {
      setFrameFormatId('');
      setOverrideExpectedExposures('');
      return;
    }
    const preferredFormat =
      compatibleFrameFormats.find((fmt) => fmt.id === selectedRoll.formatId) ??
      compatibleFrameFormats[0];
    setFrameFormatId((prev) =>
      compatibleFrameFormats.some((fmt) => fmt.id === prev)
        ? prev
        : (preferredFormat?.id ?? ''),
    );
  }, [open, isAnalog, selectedRoll, compatibleFrameFormats]);

  // Sugerir exposiciones esperadas según formato de cuadro elegido
  useEffect(() => {
    if (!open || !isAnalog || !selectedRoll) {
      setOverrideExpectedExposures('');
      return;
    }
    setOverrideExpectedExposures(
      getSuggestedCapacity(selectedRoll, selectedFrameFormat),
    );
  }, [open, isAnalog, selectedRoll, selectedFrameFormat]);

  // Inicializar campos del panel inline de kit al cambiar cuerpo
  useEffect(() => {
    if (!inlineKitBody) {
      setInlineKitDefaultLensId('');
      setInlineKitAdditionalLensIds([]);
      setInlineKitAccessoryIds([]);
      return;
    }
    if (!inlineKitBody.interchangeableLens) {
      setInlineKitDefaultLensId('');
      setInlineKitAdditionalLensIds([]);
    } else {
      setInlineKitDefaultLensId((prev) =>
        inlineKitCompatibleLenses.some((lens) => lens.id === prev)
          ? prev
          : (inlineKitCompatibleLenses[0]?.id ?? ''),
      );
      setInlineKitAdditionalLensIds((prev) =>
        prev.filter((id) =>
          inlineKitCompatibleLenses.some((lens) => lens.id === id),
        ),
      );
    }
    setInlineKitAccessoryIds((prev) =>
      prev.filter((id) =>
        inlineKitCompatibleAccessories.some((acc) => acc.id === id),
      ),
    );
  }, [
    inlineKitBody,
    inlineKitCompatibleLenses,
    inlineKitCompatibleAccessories,
  ]);

  // Sincronizar campos del panel inline de rollo al abrirlo
  useEffect(() => {
    if (!showInlineRoll) {
      return;
    }
    const nextStockId = inlineRollEligibleStocks.some(
      (s) => s.id === inlineRollStockId,
    )
      ? inlineRollStockId
      : (inlineRollEligibleStocks[0]?.id ?? '');
    if (nextStockId !== inlineRollStockId) {
      setInlineRollStockId(nextStockId);
    }
  }, [showInlineRoll, inlineRollEligibleStocks, inlineRollStockId]);

  useEffect(() => {
    if (!showInlineRoll) {
      return;
    }
    if (selectedInlineStock) {
      setInlineRollPlannedIso(String(selectedInlineStock.nominalIso));
    }
    const nextFormat = inlineRollEligibleFormats.find(
      (f) => f.id === inlineRollFormatId,
    ) ?? inlineRollEligibleFormats[0];
    if (nextFormat && nextFormat.id !== inlineRollFormatId) {
      setInlineRollFormatId(nextFormat.id);
    } else if (!nextFormat && inlineRollFormatId !== '') {
      setInlineRollFormatId('');
    }
  }, [
    showInlineRoll,
    selectedInlineStock,
    inlineRollEligibleFormats,
    inlineRollFormatId,
  ]);

  useEffect(() => {
    if (!showInlineRoll || !selectedInlineFormat) {
      return;
    }
    if (selectedInlineFormat.category === 'Gran Formato') {
      setInlineRollExpectedExposures('1');
    } else {
      setInlineRollExpectedExposures(
        String(selectedInlineFormat.standardCapacity ?? 36),
      );
    }
  }, [showInlineRoll, selectedInlineFormat]);

  const handleToggleAdditionalLens = (lensId: EntityId) => {
    setInlineKitAdditionalLensIds((prev) =>
      prev.includes(lensId)
        ? prev.filter((id) => id !== lensId)
        : [...prev, lensId],
    );
  };

  const handleToggleInlineAccessory = (accessoryId: EntityId) => {
    setInlineKitAccessoryIds((prev) =>
      prev.includes(accessoryId)
        ? prev.filter((id) => id !== accessoryId)
        : [...prev, accessoryId],
    );
  };

  const handleSaveInlineKit = async () => {
    setInlineKitError(null);
    if (inlineKitName.trim().length === 0) {
      setInlineKitError('El nombre del nuevo Kit es obligatorio.');
      return;
    }
    if (!inlineKitBody) {
      setInlineKitError('Debe seleccionar un cuerpo activo para el Kit.');
      return;
    }
    if (inlineKitBody.interchangeableLens && !inlineKitDefaultLensId) {
      setInlineKitError(
        'Este cuerpo requiere seleccionar un lente por defecto compatible con su montura.',
      );
      return;
    }

    setSavingInlineKit(true);
    try {
      const result = await saveKit({
        name: inlineKitName.trim(),
        bodyId: inlineKitBody.id,
        defaultLensId: inlineKitBody.interchangeableLens
          ? inlineKitDefaultLensId
          : null,
        additionalLensIds: inlineKitBody.interchangeableLens
          ? inlineKitAdditionalLensIds.filter(
              (id) => id !== inlineKitDefaultLensId,
            )
          : [],
        accessoryIds: inlineKitAccessoryIds,
        notes: inlineKitNotes.trim(),
      });
      setKitId(result.record.id);
      setShowInlineKit(false);
      setInlineKitName('');
      setInlineKitNotes('');
      setInlineKitAdditionalLensIds([]);
      setInlineKitAccessoryIds([]);
      setFormError(null);
    } catch (error) {
      setInlineKitError(
        error instanceof Error
          ? error.message
          : 'No se pudo crear el Kit al vuelo.',
      );
    } finally {
      setSavingInlineKit(false);
    }
  };

  const handleSaveInlineRoll = async () => {
    setInlineRollError(null);
    if (!inlineRollStockId) {
      setInlineRollError('Seleccione un tipo de película activo.');
      return;
    }
    if (!inlineRollFormatId || !selectedInlineFormat) {
      setInlineRollError('Seleccione un formato compatible para la película.');
      return;
    }
    const parsedIso = Number.parseInt(inlineRollPlannedIso, 10);
    if (!Number.isInteger(parsedIso) || parsedIso < 1) {
      setInlineRollError('El ISO efectivo planeado debe ser un entero positivo.');
      return;
    }
    const parsedExpected = isInlinePlate
      ? 1
      : Number.parseInt(inlineRollExpectedExposures, 10);
    if (!Number.isInteger(parsedExpected) || parsedExpected < 1) {
      setInlineRollError(
        'Las exposiciones esperadas deben ser un entero positivo.',
      );
      return;
    }

    setSavingInlineRoll(true);
    try {
      const result = await createFilmRoll({
        filmStockId: inlineRollStockId,
        formatId: inlineRollFormatId,
        expectedExposures: parsedExpected,
        plannedEffectiveIso: parsedIso,
        holderLabel: inlineRollHolderLabel.trim(),
        notes: inlineRollNotes.trim(),
      });
      setFilmRollId(result.roll.id);
      setShowInlineRoll(false);
      setInlineRollHolderLabel('');
      setInlineRollNotes('');
      setFormError(null);
    } catch (error) {
      setInlineRollError(
        error instanceof Error
          ? error.message
          : 'No se pudo dar de alta el rollo o placa.',
      );
    } finally {
      setSavingInlineRoll(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (title.trim().length === 0) {
      setFormError('El título de la sesión es obligatorio.');
      return;
    }
    if (!selectedKit || !selectedBody) {
      setFormError('Seleccione un Kit activo o cree uno al vuelo.');
      return;
    }

    if (isAnalog) {
      if (!selectedRoll) {
        setFormError(
          'Las sesiones analógicas requieren seleccionar un rollo o placa en stock.',
        );
        return;
      }
      if (!selectedFrameFormat) {
        setFormError('Seleccione un formato de cuadro compatible.');
        return;
      }
    }

    let parsedOverride: number | null = null;
    if (isAnalog && selectedRoll) {
      if (selectedRoll.modality === 'Placa/Chasis') {
        parsedOverride = 1;
      } else if (overrideExpectedExposures.trim().length > 0) {
        const value = Number.parseInt(overrideExpectedExposures, 10);
        if (!Number.isInteger(value) || value < 1) {
          setFormError(
            'Las exposiciones esperadas deben ser un número entero mayor o igual a 1.',
          );
          return;
        }
        parsedOverride = value;
      }
    }

    setSubmitting(true);
    try {
      const result = await startPhotoSession({
        title: title.trim(),
        kitId: selectedKit.id,
        filmRollId: isAnalog ? selectedRoll?.id ?? null : null,
        frameFormatId: isAnalog ? selectedFrameFormat?.id ?? null : null,
        overrideExpectedExposures: isAnalog ? parsedOverride : null,
        location: location.trim(),
        notes: notes.trim(),
      });
      onClose();
      onCreated?.(result.session.id);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'No se pudo iniciar la sesión fotográfica.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Nueva sesión fotográfica"
      description="Configura tu equipo y, si es analógica, vincula un rollo o placa en stock."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="start-session-form"
            variant="primary"
            disabled={submitting}
          >
            {submitting ? 'Iniciando…' : 'Iniciar sesión'}
          </Button>
        </>
      }
    >
      <form
        id="start-session-form"
        onSubmit={handleSubmit}
        className="space-y-5"
      >
        {formError ? (
          <ErrorBanner
            message={formError}
            onDismiss={() => setFormError(null)}
          />
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="session-title" className={LABEL_CLASS}>
            Título de la sesión <span className="text-amber-400">*</span>
          </label>
          <input
            id="session-title"
            type="text"
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Ej. Caminata nocturna centro histórico"
            className={INPUT_CLASS}
          />
        </div>

        {/* Selección de Kit + creación al vuelo */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="session-kit" className={LABEL_CLASS}>
              Kit de equipo <span className="text-amber-400">*</span>
            </label>
            <Button
              variant="ghost"
              onClick={() => {
                setShowInlineKit((prev) => !prev);
                setInlineKitError(null);
              }}
              aria-expanded={showInlineKit}
              className="px-3 text-amber-300 hover:text-amber-200"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Crear kit al vuelo</span>
              {showInlineKit ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </div>

          <select
            id="session-kit"
            value={kitId}
            onChange={(event) => setKitId(event.target.value)}
            className={INPUT_CLASS}
          >
            {activeKits.length === 0 ? (
              <option value="">No hay kits activos disponibles</option>
            ) : null}
            {activeKits.map((kit) => {
              const body = bodyById.get(kit.bodyId);
              const bodyLabel = body
                ? formatBodyDisplayName(body.brand, body.model, body.nickname)
                : 'Cuerpo desconocido';
              return (
                <option key={kit.id} value={kit.id}>
                  {kit.name} — {bodyLabel} ({body?.technology ?? '—'})
                </option>
              );
            })}
          </select>

          {showInlineKit ? (
            <section
              aria-label="Crear kit al vuelo"
              className="space-y-3 rounded-xl border border-amber-500/40 bg-slate-950/90 p-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Nuevo kit rápido</span>
              </div>

              {inlineKitError ? (
                <ErrorBanner
                  message={inlineKitError}
                  onDismiss={() => setInlineKitError(null)}
                />
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="inline-kit-name" className={LABEL_CLASS}>
                    Nombre del kit <span className="text-amber-400">*</span>
                  </label>
                  <input
                    id="inline-kit-name"
                    type="text"
                    value={inlineKitName}
                    onChange={(event) => setInlineKitName(event.target.value)}
                    placeholder="Ej. Calle 35mm ligero"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="inline-kit-body" className={LABEL_CLASS}>
                    Cuerpo / Cámara <span className="text-amber-400">*</span>
                  </label>
                  <select
                    id="inline-kit-body"
                    value={inlineKitBodyId}
                    onChange={(event) => setInlineKitBodyId(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    {activeBodies.length === 0 ? (
                      <option value="">Sin cuerpos activos</option>
                    ) : null}
                    {activeBodies.map((body) => (
                      <option key={body.id} value={body.id}>
                        {formatBodyDisplayName(
                          body.brand,
                          body.model,
                          body.nickname,
                        )}{' '}
                        ({body.technology})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {inlineKitBody ? (
                inlineKitBody.interchangeableLens ? (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="inline-kit-default-lens"
                        className={LABEL_CLASS}
                      >
                        Lente por defecto{' '}
                        <span className="text-amber-400">*</span>
                      </label>
                      <select
                        id="inline-kit-default-lens"
                        value={inlineKitDefaultLensId}
                        onChange={(event) => {
                          const nextDefault = event.target.value;
                          setInlineKitDefaultLensId(nextDefault);
                          setInlineKitAdditionalLensIds((prev) =>
                            prev.filter((id) => id !== nextDefault),
                          );
                        }}
                        className={INPUT_CLASS}
                      >
                        {inlineKitCompatibleLenses.length === 0 ? (
                          <option value="">
                            Sin lentes compatibles con esta montura
                          </option>
                        ) : null}
                        {inlineKitCompatibleLenses.map((lens) => (
                          <option key={lens.id} value={lens.id}>
                            {lens.brand} {lens.model} (
                            {lens.focalLengthMinMm === lens.focalLengthMaxMm
                              ? `${lens.focalLengthMinMm}mm`
                              : `${lens.focalLengthMinMm}-${lens.focalLengthMaxMm}mm`}{' '}
                            f/{lens.maxAperture})
                          </option>
                        ))}
                      </select>
                    </div>

                    {inlineKitCompatibleLenses.length > 1 ? (
                      <div className="space-y-1.5">
                        <span className={LABEL_CLASS}>
                          Lentes adicionales del kit
                        </span>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {inlineKitCompatibleLenses
                            .filter(
                              (lens) => lens.id !== inlineKitDefaultLensId,
                            )
                            .map((lens) => {
                              const checked =
                                inlineKitAdditionalLensIds.includes(lens.id);
                              return (
                                <label
                                  key={lens.id}
                                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-slate-500"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      handleToggleAdditionalLens(lens.id)
                                    }
                                    className="h-4 w-4 accent-amber-500"
                                  />
                                  <span className="min-w-0 break-words">
                                    {lens.brand} {lens.model}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
                    Este cuerpo tiene lente fijo integrado; no admite lentes
                    externos en el Kit.
                  </p>
                )
              ) : null}

              {inlineKitCompatibleAccessories.length > 0 ? (
                <div className="space-y-1.5">
                  <span className={LABEL_CLASS}>Accesorios compatibles</span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {inlineKitCompatibleAccessories.map((acc) => {
                      const checked = inlineKitAccessoryIds.includes(acc.id);
                      return (
                        <label
                          key={acc.id}
                          className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-slate-500"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleInlineAccessory(acc.id)}
                            className="h-4 w-4 accent-amber-500"
                          />
                          <span className="min-w-0 break-words">
                            {acc.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1">
                <label htmlFor="inline-kit-notes" className={LABEL_CLASS}>
                  Notas del kit (opcional)
                </label>
                <input
                  id="inline-kit-notes"
                  type="text"
                  value={inlineKitNotes}
                  onChange={(event) => setInlineKitNotes(event.target.value)}
                  placeholder="Ej. Correa corta y filtro amarillo"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button
                  variant="secondary"
                  onClick={() => setShowInlineKit(false)}
                  disabled={savingInlineKit}
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  onClick={handleSaveInlineKit}
                  disabled={savingInlineKit}
                >
                  {savingInlineKit
                    ? 'Guardando kit…'
                    : 'Guardar y seleccionar kit'}
                </Button>
              </div>
            </section>
          ) : null}
        </div>

        {/* Estado Digital vs Analógica */}
        {isDigital ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-sky-700/70 bg-sky-950/70 px-4 py-3 text-sm text-sky-100"
          >
            <Info
              className="mt-0.5 h-5 w-5 shrink-0 text-sky-300"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold">
                Sesión digital: sin rollo ni límite de exposiciones
              </p>
              <p className="mt-0.5 text-xs text-sky-200">
                Esta sesión quedará excluida del flujo de revelado casero.
              </p>
            </div>
          </div>
        ) : null}

        {isAnalog ? (
          <div className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/50 p-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="session-roll" className={LABEL_CLASS}>
                  Rollo / Placa en stock{' '}
                  <span className="text-amber-400">*</span>
                </label>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setShowInlineRoll((prev) => !prev);
                    setInlineRollError(null);
                  }}
                  aria-expanded={showInlineRoll}
                  className="px-3 text-amber-300 hover:text-amber-200"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Crear rollo / placa al vuelo</span>
                  {showInlineRoll ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
              </div>

              <select
                id="session-roll"
                value={filmRollId}
                onChange={(event) => setFilmRollId(event.target.value)}
                className={INPUT_CLASS}
              >
                {eligibleRolls.length === 0 ? (
                  <option value="">
                    No hay rollos o placas compatibles en stock
                  </option>
                ) : null}
                {eligibleRolls.map((roll) => {
                  const stock = stockById.get(roll.filmStockId);
                  return (
                    <option key={roll.id} value={roll.id}>
                      {roll.code} — {stock?.name ?? 'Película'} (
                      {roll.formatCategory}, ISO {roll.plannedEffectiveIso})
                    </option>
                  );
                })}
              </select>

              {showInlineRoll ? (
                <section
                  aria-label="Crear rollo o placa al vuelo"
                  className="space-y-3 rounded-xl border border-amber-500/40 bg-slate-900 p-4"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                    <Film className="h-4 w-4" aria-hidden="true" />
                    <span>Alta rápida de rollo / placa</span>
                  </div>

                  {inlineRollError ? (
                    <ErrorBanner
                      message={inlineRollError}
                      onDismiss={() => setInlineRollError(null)}
                    />
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="inline-roll-stock"
                        className={LABEL_CLASS}
                      >
                        Tipo de película{' '}
                        <span className="text-amber-400">*</span>
                      </label>
                      <select
                        id="inline-roll-stock"
                        value={inlineRollStockId}
                        onChange={(event) =>
                          setInlineRollStockId(event.target.value)
                        }
                        className={INPUT_CLASS}
                      >
                        {inlineRollEligibleStocks.length === 0 ? (
                          <option value="">Sin películas activas</option>
                        ) : null}
                        {inlineRollEligibleStocks.map((stock) => (
                          <option key={stock.id} value={stock.id}>
                            {stock.name} (ISO {stock.nominalIso})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="inline-roll-format"
                        className={LABEL_CLASS}
                      >
                        Formato <span className="text-amber-400">*</span>
                      </label>
                      <select
                        id="inline-roll-format"
                        value={inlineRollFormatId}
                        onChange={(event) =>
                          setInlineRollFormatId(event.target.value)
                        }
                        className={INPUT_CLASS}
                      >
                        {inlineRollEligibleFormats.length === 0 ? (
                          <option value="">Sin formatos compatibles</option>
                        ) : null}
                        {inlineRollEligibleFormats.map((fmt) => (
                          <option key={fmt.id} value={fmt.id}>
                            {fmt.name} ({fmt.category})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="inline-roll-iso" className={LABEL_CLASS}>
                        ISO planeado
                      </label>
                      <input
                        id="inline-roll-iso"
                        type="number"
                        min={1}
                        step={1}
                        value={inlineRollPlannedIso}
                        onChange={(event) =>
                          setInlineRollPlannedIso(event.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="inline-roll-expected"
                        className={LABEL_CLASS}
                      >
                        Exposiciones
                      </label>
                      <input
                        id="inline-roll-expected"
                        type="number"
                        min={1}
                        step={1}
                        disabled={isInlinePlate}
                        value={
                          isInlinePlate ? '1' : inlineRollExpectedExposures
                        }
                        onChange={(event) =>
                          setInlineRollExpectedExposures(event.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="inline-roll-holder"
                        className={LABEL_CLASS}
                      >
                        Chasis / etiqueta
                      </label>
                      <input
                        id="inline-roll-holder"
                        type="text"
                        value={inlineRollHolderLabel}
                        onChange={(event) =>
                          setInlineRollHolderLabel(event.target.value)
                        }
                        placeholder="Ej. Chasis #2"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="inline-roll-notes" className={LABEL_CLASS}>
                      Notas (opcional)
                    </label>
                    <input
                      id="inline-roll-notes"
                      type="text"
                      value={inlineRollNotes}
                      onChange={(event) =>
                        setInlineRollNotes(event.target.value)
                      }
                      placeholder="Notas del rollo o placa"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button
                      variant="secondary"
                      onClick={() => setShowInlineRoll(false)}
                      disabled={savingInlineRoll}
                    >
                      Cancelar
                    </Button>
                    <Button
                      variant="primary"
                      onClick={handleSaveInlineRoll}
                      disabled={savingInlineRoll}
                    >
                      {savingInlineRoll
                        ? 'Guardando…'
                        : 'Guardar y seleccionar rollo'}
                    </Button>
                  </div>
                </section>
              ) : null}
            </div>

            {selectedRoll ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="session-frame-format" className={LABEL_CLASS}>
                    Formato de cuadro <span className="text-amber-400">*</span>
                  </label>
                  <select
                    id="session-frame-format"
                    value={frameFormatId}
                    onChange={(event) => setFrameFormatId(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    {compatibleFrameFormats.length === 0 ? (
                      <option value="">Sin formatos compatibles</option>
                    ) : null}
                    {compatibleFrameFormats.map((fmt) => (
                      <option key={fmt.id} value={fmt.id}>
                        {fmt.name}
                        {fmt.standardCapacity !== null
                          ? ` (${fmt.standardCapacity} exp.)`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="session-override-exposures"
                    className={LABEL_CLASS}
                  >
                    Exposiciones esperadas
                  </label>
                  <input
                    id="session-override-exposures"
                    type="number"
                    min={1}
                    step={1}
                    disabled={selectedRoll.modality === 'Placa/Chasis'}
                    value={
                      selectedRoll.modality === 'Placa/Chasis'
                        ? '1'
                        : overrideExpectedExposures
                    }
                    onChange={(event) =>
                      setOverrideExpectedExposures(event.target.value)
                    }
                    className={INPUT_CLASS}
                  />
                  {selectedRoll.modality === 'Placa/Chasis' ? (
                    <p className="text-xs text-slate-300">
                      Fijado en 1 exposición activa para Gran Formato.
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Ubicación libre (sin GPS, EXC-006) y notas */}
        <div className="space-y-1.5">
          <label htmlFor="session-location" className={LABEL_CLASS}>
            Ubicación (texto libre)
          </label>
          <input
            id="session-location"
            type="text"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="Ej. Parque Central, CDMX"
            className={INPUT_CLASS}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="session-notes" className={LABEL_CLASS}>
            Notas
          </label>
          <textarea
            id="session-notes"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Condiciones de luz, clima, ideas de composición…"
            className={[INPUT_CLASS, 'resize-y py-2.5'].join(' ')}
          />
        </div>
      </form>
    </Modal>
  );
}
