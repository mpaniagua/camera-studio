import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { FormulaStepInput } from '../../domain/catalogRules';
import type { AgitationConfig, DevFormula } from '../../domain/types';
import { useCameraStudioStore } from '../../application/store';
import { Button, ErrorBanner, Modal } from '../components/Primitives';

interface DraftStep {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly durationSeconds: string;
  readonly agitationNotes: string;
  readonly useStructuredAgitation: boolean;
  readonly initialSeconds: string;
  readonly intervalSeconds: string;
  readonly cycleDurationSeconds: string;
}

const INPUT_CLASS =
  'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-slate-200';

let draftStepCounter = 0;

function nextDraftKey(): string {
  draftStepCounter += 1;
  return `draft-step-${draftStepCounter}`;
}

function createEmptyDraftStep(): DraftStep {
  return {
    key: nextDraftKey(),
    name: '',
    durationSeconds: '60',
    agitationNotes: '',
    useStructuredAgitation: false,
    initialSeconds: '30',
    intervalSeconds: '60',
    cycleDurationSeconds: '10',
  };
}

function formulaToDraftSteps(formula: DevFormula): readonly DraftStep[] {
  const ordered = [...formula.steps].sort((a, b) => a.order - b.order);
  if (ordered.length === 0) {
    return [createEmptyDraftStep()];
  }
  return ordered.map((step) => ({
    key: nextDraftKey(),
    id: step.id,
    name: step.name,
    durationSeconds: String(step.durationSeconds),
    agitationNotes: step.agitationNotes,
    useStructuredAgitation: step.agitationConfig !== null,
    initialSeconds: String(step.agitationConfig?.initialSeconds ?? 30),
    intervalSeconds: String(step.agitationConfig?.intervalSeconds ?? 60),
    cycleDurationSeconds: String(step.agitationConfig?.durationSeconds ?? 10),
  }));
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Propiedades del modal editor de fórmulas de revelado.
 * @see REQ-005 (AC-005.1, AC-005.2), REQ-006 (AC-006.1), REQ-007 (AC-007.1), NFR-004, NFR-008
 */
export interface FormulaEditorModalProps {
  readonly open: boolean;
  readonly editingFormula?: DevFormula | null;
  readonly onClose: () => void;
}

/**
 * Modal de creación y edición de Fórmulas de Revelado con pasos ordenados,
 * reordenamiento y configuración opcional de agitación estructurada.
 * @see REQ-005 (AC-005.1, AC-005.2), REQ-006 (AC-006.1), REQ-007 (AC-007.1), NFR-004, NFR-008
 */
export function FormulaEditorModal({
  open,
  editingFormula = null,
  onClose,
}: FormulaEditorModalProps) {
  const formId = useId();
  const devProcesses = useCameraStudioStore((state) => state.dataset.devProcesses);
  const saveDevFormula = useCameraStudioStore((state) => state.saveDevFormula);

  const availableProcesses = useMemo(
    () =>
      devProcesses.filter(
        (process) =>
          process.status === 'Activo' || process.id === editingFormula?.processId,
      ),
    [devProcesses, editingFormula?.processId],
  );

  const [name, setName] = useState('');
  const [processId, setProcessId] = useState('');
  const [baseDilution, setBaseDilution] = useState('');
  const [targetTempC, setTargetTempC] = useState('20');
  const [preparationNotes, setPreparationNotes] = useState('');
  const [steps, setSteps] = useState<readonly DraftStep[]>([createEmptyDraftStep()]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setErrorMessage(null);
    setSubmitting(false);

    if (editingFormula) {
      setName(editingFormula.name);
      setProcessId(editingFormula.processId);
      setBaseDilution(editingFormula.baseDilution);
      setTargetTempC(String(editingFormula.targetTempC));
      setPreparationNotes(editingFormula.preparationNotes);
      setSteps(formulaToDraftSteps(editingFormula));
      return;
    }

    setName('');
    setProcessId(availableProcesses[0]?.id ?? '');
    setBaseDilution('');
    setTargetTempC('20');
    setPreparationNotes('');
    setSteps([createEmptyDraftStep()]);
  }, [open, editingFormula, availableProcesses]);

  const updateStep = (key: string, patch: Partial<DraftStep>) => {
    setSteps((current) =>
      current.map((step) => (step.key === key ? { ...step, ...patch } : step)),
    );
  };

  const addStep = () => {
    setSteps((current) => [...current, createEmptyDraftStep()]);
  };

  const removeStep = (key: string) => {
    setSteps((current) => {
      if (current.length <= 1) {
        return current;
      }
      return current.filter((step) => step.key !== key);
    });
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    setSteps((current) => {
      if (targetIndex < 0 || targetIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const moved = next[index];
      const swapped = next[targetIndex];
      if (!moved || !swapped) {
        return current;
      }
      next[index] = swapped;
      next[targetIndex] = moved;
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsedTemp = Number(targetTempC.replace(',', '.'));
    if (!Number.isFinite(parsedTemp)) {
      setErrorMessage('La temperatura objetivo debe ser un número válido en °C.');
      return;
    }

    if (processId.trim().length === 0) {
      setErrorMessage('Selecciona un proceso de revelado para la fórmula.');
      return;
    }

    const mappedSteps: FormulaStepInput[] = [];
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (!step) {
        continue;
      }
      const durationSeconds = Number(step.durationSeconds);
      if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
        setErrorMessage(
          `La duración del paso #${index + 1} debe ser un entero positivo en segundos.`,
        );
        return;
      }

      let agitationConfig: AgitationConfig | null = null;
      if (step.useStructuredAgitation) {
        const initialSeconds = Number(step.initialSeconds);
        const intervalSeconds = Number(step.intervalSeconds);
        const durationPerCycle = Number(step.cycleDurationSeconds);
        if (
          !Number.isFinite(initialSeconds) ||
          !Number.isFinite(intervalSeconds) ||
          !Number.isFinite(durationPerCycle)
        ) {
          setErrorMessage(
            `Los tiempos de agitación del paso #${index + 1} deben ser valores numéricos válidos.`,
          );
          return;
        }
        agitationConfig = {
          initialSeconds,
          intervalSeconds,
          durationSeconds: durationPerCycle,
        };
      }

      mappedSteps.push({
        ...(step.id ? { id: step.id } : {}),
        name: step.name,
        durationSeconds,
        agitationNotes: step.agitationNotes,
        agitationConfig,
      });
    }

    setSubmitting(true);
    try {
      await saveDevFormula(
        {
          name,
          processId,
          baseDilution,
          targetTempC: parsedTemp,
          preparationNotes,
          steps: mappedSteps,
        },
        editingFormula?.id,
      );
      onClose();
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, 'No se pudo guardar la fórmula de revelado.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={
        editingFormula
          ? 'Editar fórmula de revelado'
          : 'Nueva fórmula de revelado'
      }
      description="Define el proceso base, temperatura objetivo y secuencia ordenada de pasos."
      onClose={onClose}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={submitting || availableProcesses.length === 0}
          >
            {submitting
              ? 'Guardando…'
              : editingFormula
                ? 'Guardar cambios'
                : 'Crear fórmula'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5">
        {errorMessage ? (
          <ErrorBanner
            message={errorMessage}
            onDismiss={() => setErrorMessage(null)}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-name`} className={LABEL_CLASS}>
              Nombre de la fórmula
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej. Kodak D-76 1+1 (Tri-X 400)"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-process`} className={LABEL_CLASS}>
              Proceso de revelado
            </label>
            <select
              id={`${formId}-process`}
              required
              value={processId}
              onChange={(event) => setProcessId(event.target.value)}
              className={INPUT_CLASS}
            >
              {availableProcesses.length === 0 ? (
                <option value="">Sin procesos activos disponibles</option>
              ) : (
                availableProcesses.map((process) => (
                  <option key={process.id} value={process.id}>
                    {process.name}
                    {process.status === 'Archivado' ? ' (Archivado)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor={`${formId}-dilution`} className={LABEL_CLASS}>
              Dilución base
            </label>
            <input
              id={`${formId}-dilution`}
              type="text"
              value={baseDilution}
              onChange={(event) => setBaseDilution(event.target.value)}
              placeholder="Ej. 1+1, Stock, 1+25"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-temp`} className={LABEL_CLASS}>
              Temperatura objetivo (°C)
            </label>
            <input
              id={`${formId}-temp`}
              type="number"
              step="0.5"
              required
              value={targetTempC}
              onChange={(event) => setTargetTempC(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-prep`} className={LABEL_CLASS}>
              Notas de preparación
            </label>
            <textarea
              id={`${formId}-prep`}
              rows={2}
              value={preparationNotes}
              onChange={(event) => setPreparationNotes(event.target.value)}
              placeholder="Indicaciones opcionales para preparar la química o el baño."
              className={`${INPUT_CLASS} py-2.5`}
            />
          </div>
        </div>

        <section className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Pasos ordenados ({steps.length})
              </h3>
              <p className="text-xs text-slate-300">
                Se exige al menos 1 paso con duración positiva en segundos.
              </p>
            </div>
            <Button variant="secondary" onClick={addStep}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Añadir paso
            </Button>
          </div>

          <div className="space-y-3">
            {steps.map((step, index) => (
              <div
                key={step.key}
                className="rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 sm:p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-amber-300">
                    Paso {index + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => moveStep(index, -1)}
                      disabled={index === 0}
                      aria-label={`Subir paso ${index + 1}`}
                      title="Subir paso"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => moveStep(index, 1)}
                      disabled={index === steps.length - 1}
                      aria-label={`Bajar paso ${index + 1}`}
                      title="Bajar paso"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {steps.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => removeStep(step.key)}
                        aria-label={`Quitar paso ${index + 1}`}
                        title="Quitar paso"
                        className="text-red-300 hover:bg-red-950/70 hover:text-red-100"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`${formId}-step-name-${step.key}`}
                      className={LABEL_CLASS}
                    >
                      Nombre del paso
                    </label>
                    <input
                      id={`${formId}-step-name-${step.key}`}
                      type="text"
                      required
                      value={step.name}
                      onChange={(event) =>
                        updateStep(step.key, { name: event.target.value })
                      }
                      placeholder="Ej. Revelador, Baño de paro, Fijador"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${formId}-step-duration-${step.key}`}
                      className={LABEL_CLASS}
                    >
                      Duración (segundos)
                    </label>
                    <input
                      id={`${formId}-step-duration-${step.key}`}
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={step.durationSeconds}
                      onChange={(event) =>
                        updateStep(step.key, {
                          durationSeconds: event.target.value,
                        })
                      }
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`${formId}-step-agitation-${step.key}`}
                      className={LABEL_CLASS}
                    >
                      Pauta textual de agitación
                    </label>
                    <input
                      id={`${formId}-step-agitation-${step.key}`}
                      type="text"
                      value={step.agitationNotes}
                      onChange={(event) =>
                        updateStep(step.key, {
                          agitationNotes: event.target.value,
                        })
                      }
                      placeholder="Ej. 30 s inicial continua, luego 4 inversiones cada minuto"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-800 pt-3">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={step.useStructuredAgitation}
                      onChange={(event) =>
                        updateStep(step.key, {
                          useStructuredAgitation: event.target.checked,
                        })
                      }
                      className="h-5 w-5 rounded border-slate-500 bg-slate-900 accent-amber-500"
                    />
                    Configurar agitación estructurada para el temporizador
                  </label>

                  {step.useStructuredAgitation ? (
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label
                          htmlFor={`${formId}-agit-init-${step.key}`}
                          className={LABEL_CLASS}
                        >
                          Inicial (s)
                        </label>
                        <input
                          id={`${formId}-agit-init-${step.key}`}
                          type="number"
                          min="0"
                          step="1"
                          required
                          value={step.initialSeconds}
                          onChange={(event) =>
                            updateStep(step.key, {
                              initialSeconds: event.target.value,
                            })
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`${formId}-agit-interval-${step.key}`}
                          className={LABEL_CLASS}
                        >
                          Intervalo (s)
                        </label>
                        <input
                          id={`${formId}-agit-interval-${step.key}`}
                          type="number"
                          min="0"
                          step="1"
                          required
                          value={step.intervalSeconds}
                          onChange={(event) =>
                            updateStep(step.key, {
                              intervalSeconds: event.target.value,
                            })
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`${formId}-agit-cycle-${step.key}`}
                          className={LABEL_CLASS}
                        >
                          Duración ciclo (s)
                        </label>
                        <input
                          id={`${formId}-agit-cycle-${step.key}`}
                          type="number"
                          min="0"
                          step="1"
                          required
                          value={step.cycleDurationSeconds}
                          onChange={(event) =>
                            updateStep(step.key, {
                              cycleDurationSeconds: event.target.value,
                            })
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      </form>
    </Modal>
  );
}
