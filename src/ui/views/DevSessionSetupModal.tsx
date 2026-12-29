import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Plus,
  Timer,
  Trash2,
} from 'lucide-react';
import { selectPendingDevRolls } from '../../application/selectors';
import { useCameraStudioStore } from '../../application/store';
import {
  detectCrossProcessRolls,
  type CreateDevSessionInput,
  type DevSessionStepInput,
} from '../../domain/devSessionRules';
import type {
  AgitationConfig,
  DevFormula,
  DevRecordMode,
  EntityId,
  FilmRoll,
} from '../../domain/types';
import {
  Button,
  ErrorBanner,
  Modal,
  StatusBadge,
} from '../components/Primitives';

/**
 * Propiedades del modal de configuración de tanda de revelado casero.
 * @see REQ-034, REQ-035, REQ-036, REQ-040, NFR-004, NFR-008
 */
export interface DevSessionSetupModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly initialRollIds?: readonly EntityId[];
}

interface DraftStep {
  readonly draftId: string;
  readonly name: string;
  readonly plannedDurationSeconds: string;
  readonly actualDurationSeconds: string;
  readonly agitationNotes: string;
  readonly agitationConfig: AgitationConfig | null;
}

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

const TEXTAREA_CLASS =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

function mapFormulaToDraftSteps(
  formula: DevFormula | undefined,
  nextId: () => string,
): DraftStep[] {
  if (formula === undefined || formula.steps.length === 0) {
    return [
      {
        draftId: nextId(),
        name: 'Revelador',
        plannedDurationSeconds: '480',
        actualDurationSeconds: '480',
        agitationNotes: '',
        agitationConfig: null,
      },
    ];
  }

  return [...formula.steps]
    .sort((a, b) => a.order - b.order)
    .map((step) => ({
      draftId: nextId(),
      name: step.name,
      plannedDurationSeconds: String(step.durationSeconds),
      actualDurationSeconds: String(step.durationSeconds),
      agitationNotes: step.agitationNotes,
      agitationConfig: step.agitationConfig,
    }));
}

function formatError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'No se pudo crear la sesión de revelado. Revisa los datos e inténtalo de nuevo.';
}

/**
 * Modal accesible para configurar e iniciar una sesión de revelado casero en
 * modo `Temporizador` o registrarla directamente en modo `Manual`. Soporta
 * tandas multi-formato/modalidad, detección de proceso cruzado con confirmación
 * explícita y pasos editables y reordenables.
 * @see REQ-034, REQ-035 (AC-035.1), REQ-036 (AC-036.1, AC-036.2), REQ-040 (AC-040.1), REQ-041, NFR-004, NFR-008
 */
export function DevSessionSetupModal({
  open,
  onClose,
  initialRollIds,
}: DevSessionSetupModalProps) {
  const dataset = useCameraStudioStore((state) => state.dataset);
  const createDevSession = useCameraStudioStore((state) => state.createDevSession);
  const openDevTimer = useCameraStudioStore((state) => state.openDevTimer);

  const stepCounterRef = useRef(0);
  const nextDraftId = () => {
    stepCounterRef.current += 1;
    return `draft-step-${stepCounterRef.current}`;
  };

  const pendingRolls = useMemo(() => selectPendingDevRolls(dataset), [dataset]);

  const activeProcesses = useMemo(
    () => dataset.devProcesses.filter((process) => process.status === 'Activo'),
    [dataset.devProcesses],
  );

  const stockById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.filmStocks)[number]>();
    for (const stock of dataset.filmStocks) {
      map.set(stock.id, stock);
    }
    return map;
  }, [dataset.filmStocks]);

  const processById = useMemo(() => {
    const map = new Map<EntityId, (typeof dataset.devProcesses)[number]>();
    for (const process of dataset.devProcesses) {
      map.set(process.id, process);
    }
    return map;
  }, [dataset.devProcesses]);

  const [mode, setMode] = useState<DevRecordMode>('Temporizador');
  const [selectedRollIds, setSelectedRollIds] = useState<EntityId[]>([]);
  const [processId, setProcessId] = useState<EntityId>('');
  const [formulaId, setFormulaId] = useState<EntityId>('');
  const [dilution, setDilution] = useState('');
  const [actualTempC, setActualTempC] = useState('20');
  const [pushPullStops, setPushPullStops] = useState('0');
  const [chemistryPrepNotes, setChemistryPrepNotes] = useState('');
  const [resultNotes, setResultNotes] = useState('');
  const [crossProcessConfirmed, setCrossProcessConfirmed] = useState(false);
  const [steps, setSteps] = useState<DraftStep[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const formulasForProcess = useMemo(
    () =>
      dataset.devFormulas.filter(
        (formula) =>
          formula.status === 'Activo' && formula.processId === processId,
      ),
    [dataset.devFormulas, processId],
  );

  const applyFormulaDefaults = (formula: DevFormula | undefined) => {
    if (formula !== undefined) {
      setDilution(formula.baseDilution);
      setActualTempC(String(formula.targetTempC));
      setChemistryPrepNotes(formula.preparationNotes);
      setSteps(mapFormulaToDraftSteps(formula, nextDraftId));
    } else {
      setDilution('');
      setActualTempC('20');
      setChemistryPrepNotes('');
      setSteps(mapFormulaToDraftSteps(undefined, nextDraftId));
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }

    const pendingIdSet = new Set(pendingRolls.map((roll) => roll.id));
    const preselected = (initialRollIds ?? []).filter((id) =>
      pendingIdSet.has(id),
    );
    const firstRoll =
      preselected.length > 0
        ? pendingRolls.find((roll) => roll.id === preselected[0])
        : pendingRolls[0];
    const firstStock =
      firstRoll !== undefined ? stockById.get(firstRoll.filmStockId) : undefined;
    const recommendedProcessActive =
      firstStock !== undefined &&
      activeProcesses.some((p) => p.id === firstStock.recommendedProcessId);

    const initialProcessId = recommendedProcessActive
      ? firstStock.recommendedProcessId
      : (activeProcesses[0]?.id ?? '');

    const initialFormula = dataset.devFormulas.find(
      (formula) =>
        formula.status === 'Activo' && formula.processId === initialProcessId,
    );

    setMode('Temporizador');
    setSelectedRollIds(preselected);
    setProcessId(initialProcessId);
    setFormulaId(initialFormula?.id ?? '');
    setPushPullStops('0');
    setResultNotes('');
    setCrossProcessConfirmed(false);
    setFormError(null);
    setSubmitting(false);
    applyFormulaDefaults(initialFormula);
    // Solo reinicializar el formulario cuando se abre el modal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const mismatchedRolls = useMemo<readonly FilmRoll[]>(() => {
    if (selectedRollIds.length === 0 || processId.length === 0) {
      return [];
    }
    return detectCrossProcessRolls(selectedRollIds, processId, {
      filmRolls: dataset.filmRolls,
      filmStocks: dataset.filmStocks,
    });
  }, [selectedRollIds, processId, dataset.filmRolls, dataset.filmStocks]);

  const mismatchedKey = useMemo(
    () => mismatchedRolls.map((roll) => roll.id).sort().join('|'),
    [mismatchedRolls],
  );

  useEffect(() => {
    setCrossProcessConfirmed(false);
  }, [processId, mismatchedKey]);

  const requiresCrossProcessConfirmation = mismatchedRolls.length > 0;
  const selectedProcessName = processById.get(processId)?.name ?? 'proceso seleccionado';

  const handleToggleRoll = (rollId: EntityId) => {
    setSelectedRollIds((prev) =>
      prev.includes(rollId)
        ? prev.filter((id) => id !== rollId)
        : [...prev, rollId],
    );
  };

  const handleProcessChange = (nextProcessId: EntityId) => {
    setProcessId(nextProcessId);
    const firstMatchingFormula = dataset.devFormulas.find(
      (formula) =>
        formula.status === 'Activo' && formula.processId === nextProcessId,
    );
    setFormulaId(firstMatchingFormula?.id ?? '');
    applyFormulaDefaults(firstMatchingFormula);
    setFormError(null);
  };

  const handleFormulaChange = (nextFormulaId: EntityId) => {
    setFormulaId(nextFormulaId);
    const chosenFormula = dataset.devFormulas.find(
      (formula) => formula.id === nextFormulaId,
    );
    applyFormulaDefaults(chosenFormula);
    setFormError(null);
  };

  const handleAddStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        draftId: nextDraftId(),
        name: '',
        plannedDurationSeconds: '60',
        actualDurationSeconds: '60',
        agitationNotes: '',
        agitationConfig: null,
      },
    ]);
  };

  const handleRemoveStep = (draftId: string) => {
    setSteps((prev) => {
      if (prev.length <= 1) {
        return prev;
      }
      return prev.filter((step) => step.draftId !== draftId);
    });
  };

  const handleMoveStep = (index: number, direction: -1 | 1) => {
    setSteps((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const current = next[index];
      const target = next[targetIndex];
      if (current === undefined || target === undefined) {
        return prev;
      }
      next[index] = target;
      next[targetIndex] = current;
      return next;
    });
  };

  const handleUpdateStep = (
    draftId: string,
    patch: Partial<Omit<DraftStep, 'draftId' | 'agitationConfig'>>,
  ) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.draftId === draftId ? { ...step, ...patch } : step,
      ),
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (selectedRollIds.length === 0) {
      setFormError(
        'Debes seleccionar al menos un rollo o placa pendiente de revelado.',
      );
      return;
    }

    if (processId.length === 0) {
      setFormError('Debes seleccionar un proceso de revelado activo.');
      return;
    }

    if (formulaId.length === 0) {
      setFormError(
        'Debes seleccionar una fórmula activa para el proceso elegido.',
      );
      return;
    }

    if (requiresCrossProcessConfirmation && !crossProcessConfirmed) {
      setFormError(
        'Debes confirmar explícitamente el proceso cruzado antes de continuar.',
      );
      return;
    }

    const parsedTemp = Number(actualTempC);
    if (actualTempC.trim().length === 0 || !Number.isFinite(parsedTemp)) {
      setFormError('La temperatura real (°C) debe ser un número válido.');
      return;
    }

    const parsedPushPull = Number(pushPullStops);
    if (pushPullStops.trim().length === 0 || !Number.isFinite(parsedPushPull)) {
      setFormError('El ajuste push/pull (EV) debe ser un número válido.');
      return;
    }

    if (steps.length === 0) {
      setFormError('La tanda debe incluir al menos un paso de revelado.');
      return;
    }

    const stepInputs: DevSessionStepInput[] = [];
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (step === undefined) {
        continue;
      }

      const trimmedName = step.name.trim();
      if (trimmedName.length === 0) {
        setFormError(`El paso #${index + 1} debe tener un nombre.`);
        return;
      }

      const planned = Number(step.plannedDurationSeconds);
      if (!Number.isInteger(planned) || planned <= 0) {
        setFormError(
          `La duración planificada del paso "${trimmedName}" debe ser un entero mayor a 0 segundos.`,
        );
        return;
      }

      let actualDurationSeconds: number | undefined;
      if (mode === 'Manual') {
        const parsedActual = Number(step.actualDurationSeconds);
        if (
          step.actualDurationSeconds.trim().length === 0 ||
          !Number.isFinite(parsedActual) ||
          parsedActual < 0
        ) {
          setFormError(
            `La duración real del paso "${trimmedName}" debe ser mayor o igual a 0 segundos.`,
          );
          return;
        }
        actualDurationSeconds = parsedActual;
      }

      stepInputs.push({
        name: trimmedName,
        plannedDurationSeconds: planned,
        actualDurationSeconds,
        agitationNotes: step.agitationNotes,
        agitationConfig: step.agitationConfig,
      });
    }

    const input: CreateDevSessionInput = {
      mode,
      filmRollIds: selectedRollIds,
      processId,
      formulaId,
      dilution,
      actualTempC: parsedTemp,
      pushPullStops: parsedPushPull,
      chemistryPrepNotes,
      crossProcessConfirmed: requiresCrossProcessConfirmation
        ? crossProcessConfirmed
        : false,
      steps: stepInputs,
      resultNotes: mode === 'Manual' ? resultNotes : '',
    };

    setSubmitting(true);
    try {
      const result = await createDevSession(input);
      onClose();
      if (result.devSession.mode === 'Temporizador') {
        openDevTimer(result.devSession.id);
      }
    } catch (error) {
      setFormError(formatError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const submitDisabled =
    submitting ||
    pendingRolls.length === 0 ||
    selectedRollIds.length === 0 ||
    processId.length === 0 ||
    formulaId.length === 0 ||
    (requiresCrossProcessConfirmation && !crossProcessConfirmed);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Nueva tanda de revelado casero"
      description="Configura los rollos o placas, la química y los pasos del proceso. Puedes mezclar formatos y modalidades en una misma tanda."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="dev-session-setup-form"
            variant="primary"
            disabled={submitDisabled}
          >
            {submitting
              ? 'Guardando…'
              : mode === 'Temporizador'
                ? 'Iniciar temporizador'
                : 'Guardar registro manual'}
          </Button>
        </>
      }
    >
      <form
        id="dev-session-setup-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="space-y-6"
        noValidate
      >
        {formError ? (
          <ErrorBanner message={formError} onDismiss={() => setFormError(null)} />
        ) : null}

        {/* Selector de modo */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-200">
            Modo de registro
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('Temporizador')}
              aria-pressed={mode === 'Temporizador'}
              className={[
                'flex min-h-11 items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                mode === 'Temporizador'
                  ? 'border-amber-400 bg-amber-950/50 text-amber-100'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800/80',
              ].join(' ')}
            >
              <Timer className="h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">Temporizador</p>
                <p className="text-xs text-slate-300">
                  Guía paso a paso en vivo con alertas de agitación.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('Manual')}
              aria-pressed={mode === 'Manual'}
              className={[
                'flex min-h-11 items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                mode === 'Manual'
                  ? 'border-amber-400 bg-amber-950/50 text-amber-100'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800/80',
              ].join(' ')}
            >
              <ClipboardList className="h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">Manual</p>
                <p className="text-xs text-slate-300">
                  Registra un revelado ya concluido y marca el lote como Revelado.
                </p>
              </div>
            </button>
          </div>
        </fieldset>

        {/* Selección múltiple de rollos / placas */}
        <fieldset className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-sm font-semibold text-slate-200">
              Rollos y placas pendientes ({selectedRollIds.length} seleccionados)
            </legend>
            {pendingRolls.length > 0 ? (
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  className="text-xs"
                  onClick={() =>
                    setSelectedRollIds(pendingRolls.map((roll) => roll.id))
                  }
                >
                  Seleccionar todos
                </Button>
                <Button
                  variant="ghost"
                  className="text-xs"
                  onClick={() => setSelectedRollIds([])}
                >
                  Limpiar
                </Button>
              </div>
            ) : null}
          </div>

          {pendingRolls.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/70 p-4 text-sm text-slate-300">
              No hay rollos o placas en estado &ldquo;Expuesto (Por revelar)&rdquo;
              disponibles para incluir en una nueva tanda.
            </div>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {pendingRolls.map((roll) => {
                const stock = stockById.get(roll.filmStockId);
                const recommendedProcess =
                  stock !== undefined
                    ? processById.get(stock.recommendedProcessId)
                    : undefined;
                const checked = selectedRollIds.includes(roll.id);

                return (
                  <label
                    key={roll.id}
                    className={[
                      'flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                      checked
                        ? 'border-amber-500/80 bg-amber-950/30 text-slate-50'
                        : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800/60',
                    ].join(' ')}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleRoll(roll.id)}
                      className="mt-1 h-5 w-5 shrink-0 accent-amber-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-amber-300">
                          {roll.code}
                        </span>
                        <span className="text-sm font-medium text-slate-100 break-words">
                          {stock?.name ?? 'Película'}
                        </span>
                        <StatusBadge
                          status={`${roll.formatCategory} · ${roll.modality}`}
                          tone="neutral"
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-300 break-words">
                        Proceso rec.: {recommendedProcess?.name ?? '—'} · ISO{' '}
                        {roll.plannedEffectiveIso}
                        {roll.holderLabel.trim().length > 0
                          ? ` · Chasis: ${roll.holderLabel}`
                          : ''}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {/* Proceso y fórmula */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="dev-process-select"
              className="block text-sm font-medium text-slate-200"
            >
              Proceso de revelado
            </label>
            <select
              id="dev-process-select"
              value={processId}
              onChange={(event) => handleProcessChange(event.target.value)}
              className={INPUT_CLASS}
            >
              {activeProcesses.length === 0 ? (
                <option value="">Sin procesos activos</option>
              ) : (
                activeProcesses.map((process) => (
                  <option key={process.id} value={process.id}>
                    {process.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dev-formula-select"
              className="block text-sm font-medium text-slate-200"
            >
              Fórmula química
            </label>
            <select
              id="dev-formula-select"
              value={formulaId}
              onChange={(event) => handleFormulaChange(event.target.value)}
              className={INPUT_CLASS}
              disabled={formulasForProcess.length === 0}
            >
              {formulasForProcess.length === 0 ? (
                <option value="">Sin fórmulas activas para este proceso</option>
              ) : (
                formulasForProcess.map((formula) => (
                  <option key={formula.id} value={formula.id}>
                    {formula.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Advertencia de proceso cruzado (REQ-036, AC-036.1) */}
        {requiresCrossProcessConfirmation ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-amber-500/80 bg-amber-950/60 p-4 text-amber-100"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-amber-200">
                  Advertencia de proceso cruzado detectado
                </p>
                <p className="text-sm text-amber-100/95">
                  Las siguientes películas tienen un proceso recomendado distinto a{' '}
                  <strong>{selectedProcessName}</strong>:
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {mismatchedRolls.map((roll) => {
                    const stock = stockById.get(roll.filmStockId);
                    const recProc =
                      stock !== undefined
                        ? processById.get(stock.recommendedProcessId)
                        : undefined;
                    return (
                      <li key={roll.id}>
                        <span className="font-mono font-semibold text-amber-300">
                          {roll.code}
                        </span>{' '}
                        ({stock?.name ?? 'Película'} — recomendado:{' '}
                        <strong>{recProc?.name ?? 'otro proceso'}</strong>)
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-amber-500/60 bg-slate-950/60 px-3 py-2">
              <input
                type="checkbox"
                checked={crossProcessConfirmed}
                onChange={(event) =>
                  setCrossProcessConfirmed(event.target.checked)
                }
                className="h-5 w-5 shrink-0 accent-amber-500"
              />
              <span className="text-sm font-medium text-amber-100">
                Confirmo que deseo revelar estos rollos/placas en proceso cruzado (
                {selectedProcessName}).
              </span>
            </label>
          </div>
        ) : null}

        {/* Parámetros de química */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label
              htmlFor="dev-dilution"
              className="block text-sm font-medium text-slate-200"
            >
              Dilución
            </label>
            <input
              id="dev-dilution"
              type="text"
              value={dilution}
              onChange={(event) => setDilution(event.target.value)}
              placeholder="Ej. 1+1 o Stock"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dev-temp"
              className="block text-sm font-medium text-slate-200"
            >
              Temperatura real (°C)
            </label>
            <input
              id="dev-temp"
              type="number"
              step="0.1"
              value={actualTempC}
              onChange={(event) => setActualTempC(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dev-push-pull"
              className="block text-sm font-medium text-slate-200"
            >
              Push / Pull (EV)
            </label>
            <input
              id="dev-push-pull"
              type="number"
              step="0.5"
              value={pushPullStops}
              onChange={(event) => setPushPullStops(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="dev-prep-notes"
            className="block text-sm font-medium text-slate-200"
          >
            Notas de preparación química
          </label>
          <textarea
            id="dev-prep-notes"
            rows={2}
            value={chemistryPrepNotes}
            onChange={(event) => setChemistryPrepNotes(event.target.value)}
            placeholder="Volumen preparado, observaciones de temperatura o agua utilizada…"
            className={TEXTAREA_CLASS}
          />
        </div>

        {/* Lista editable y reordenable de pasos */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Pasos del proceso ({steps.length})
            </h3>
            <Button variant="secondary" onClick={handleAddStep}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Agregar paso
            </Button>
          </div>

          <div className="space-y-3">
            {steps.map((step, index) => (
              <div
                key={step.draftId}
                className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/70 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Paso {index + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleMoveStep(index, -1)}
                      disabled={index === 0}
                      aria-label={`Subir paso ${index + 1}`}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleMoveStep(index, 1)}
                      disabled={index === steps.length - 1}
                      aria-label={`Bajar paso ${index + 1}`}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveStep(step.draftId)}
                      disabled={steps.length <= 1}
                      aria-label={`Quitar paso ${index + 1}`}
                      className="text-red-300 hover:bg-red-950/70 hover:text-red-200"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div
                  className={[
                    'grid grid-cols-1 gap-3',
                    mode === 'Manual' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                  ].join(' ')}
                >
                  <div className="space-y-1">
                    <label
                      htmlFor={`step-name-${step.draftId}`}
                      className="block text-xs font-medium text-slate-300"
                    >
                      Nombre
                    </label>
                    <input
                      id={`step-name-${step.draftId}`}
                      type="text"
                      value={step.name}
                      onChange={(event) =>
                        handleUpdateStep(step.draftId, {
                          name: event.target.value,
                        })
                      }
                      placeholder="Ej. Revelador, Paro, Fijador"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`step-planned-${step.draftId}`}
                      className="block text-xs font-medium text-slate-300"
                    >
                      Duración planificada (s)
                    </label>
                    <input
                      id={`step-planned-${step.draftId}`}
                      type="number"
                      min={1}
                      step={1}
                      value={step.plannedDurationSeconds}
                      onChange={(event) =>
                        handleUpdateStep(step.draftId, {
                          plannedDurationSeconds: event.target.value,
                        })
                      }
                      className={INPUT_CLASS}
                    />
                  </div>

                  {mode === 'Manual' ? (
                    <div className="space-y-1">
                      <label
                        htmlFor={`step-actual-${step.draftId}`}
                        className="block text-xs font-medium text-slate-300"
                      >
                        Duración real (s)
                      </label>
                      <input
                        id={`step-actual-${step.draftId}`}
                        type="number"
                        min={0}
                        step={1}
                        value={step.actualDurationSeconds}
                        onChange={(event) =>
                          handleUpdateStep(step.draftId, {
                            actualDurationSeconds: event.target.value,
                          })
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`step-agitation-${step.draftId}`}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Pauta de agitación
                  </label>
                  <input
                    id={`step-agitation-${step.draftId}`}
                    type="text"
                    value={step.agitationNotes}
                    onChange={(event) =>
                      handleUpdateStep(step.draftId, {
                        agitationNotes: event.target.value,
                      })
                    }
                    placeholder="Ej. 30 s continuos, luego 4 inversiones cada minuto"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Notas de resultado en modo Manual */}
        {mode === 'Manual' ? (
          <div className="space-y-1.5">
            <label
              htmlFor="dev-result-notes"
              className="block text-sm font-medium text-slate-200"
            >
              Notas de resultado del revelado
            </label>
            <textarea
              id="dev-result-notes"
              rows={3}
              value={resultNotes}
              onChange={(event) => setResultNotes(event.target.value)}
              placeholder="Densidad del negativo, contraste, grano o incidencias observadas…"
              className={TEXTAREA_CLASS}
            />
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
