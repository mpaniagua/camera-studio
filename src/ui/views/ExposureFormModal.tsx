import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import { useCameraStudioStore } from '../../application/store';
import { getKitLensIds } from '../../domain/kitRules';
import type {
  CameraBody,
  EntityId,
  Exposure,
  FilmRoll,
  Kit,
  Lens,
  PhotoSession,
} from '../../domain/types';
import { Button, ErrorBanner, Modal } from '../components/Primitives';

/**
 * Propiedades del modal de alta y edición de exposiciones.
 * @see REQ-029..REQ-031 (AC-029.1..AC-031.1), NFR-004, NFR-008
 */
export interface ExposureFormModalProps {
  readonly open: boolean;
  readonly session: PhotoSession;
  readonly kit: Kit;
  readonly body: CameraBody;
  readonly roll: FilmRoll | null;
  readonly activeCount: number;
  readonly lastDigitalIso: number | null;
  readonly editingExposure?: Exposure | null;
  readonly onClose: () => void;
}

function formatLensOptionLabel(lens: Lens, isDefault: boolean): string {
  const focal =
    lens.focalLengthMinMm === lens.focalLengthMaxMm
      ? `${lens.focalLengthMinMm} mm`
      : `${lens.focalLengthMinMm}-${lens.focalLengthMaxMm} mm`;
  const suffix = isDefault ? ' (por defecto)' : '';
  return `${lens.brand} ${lens.model} · ${focal} f/${lens.maxAperture}${suffix}`;
}

function formatFixedLensLabel(body: CameraBody): string {
  if (body.fixedLens === null) {
    return `${body.brand} ${body.model} · lente integrado`;
  }
  return `${body.fixedLens.focalLengthMm} mm f/${body.fixedLens.maxAperture} (integrado en ${body.brand} ${body.model})`;
}

/**
 * Modal accesible para registrar una nueva exposición o editar una existente.
 * Respeta estrictamente la selección de lentes del Kit (INV-05), muestra el
 * lente integrado en cuerpos de lente fijo y advierte sin bloquear cuando un
 * rollo alcanza o supera sus exposiciones esperadas (REQ-030, AC-030.3).
 * @see REQ-029..REQ-031 (AC-029.1..AC-031.1), NFR-004, NFR-008
 */
export function ExposureFormModal({
  open,
  session,
  kit,
  body,
  roll,
  activeCount,
  lastDigitalIso,
  editingExposure = null,
  onClose,
}: ExposureFormModalProps) {
  const formId = useId();
  const lensFieldId = useId();
  const isoFieldId = useId();
  const shutterFieldId = useId();
  const apertureFieldId = useId();
  const evFieldId = useId();
  const filterFieldId = useId();
  const notesFieldId = useId();

  const lenses = useCameraStudioStore((state) => state.dataset.lenses);
  const addExposure = useCameraStudioStore((state) => state.addExposure);
  const updateExposure = useCameraStudioStore((state) => state.updateExposure);

  const isEditing = editingExposure !== null;

  const kitLenses = useMemo(() => {
    if (!body.interchangeableLens) {
      return [];
    }
    const allowedIds = getKitLensIds(kit);
    const lensById = new Map<EntityId, Lens>();
    for (const lens of lenses) {
      lensById.set(lens.id, lens);
    }
    const result: Lens[] = [];
    for (const id of allowedIds) {
      const lens = lensById.get(id);
      if (lens !== undefined) {
        result.push(lens);
      }
    }
    return result;
  }, [body.interchangeableLens, kit, lenses]);

  const [lensId, setLensId] = useState<string>('');
  const [effectiveIso, setEffectiveIso] = useState<string>('100');
  const [shutterSpeed, setShutterSpeed] = useState<string>('');
  const [aperture, setAperture] = useState<string>('');
  const [exposureCompensation, setExposureCompensation] = useState<string>('');
  const [filter, setFilter] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setErrorMessage(null);
    setSubmitting(false);

    if (editingExposure !== null) {
      setLensId(
        body.interchangeableLens
          ? (editingExposure.lensId ?? kit.defaultLensId ?? '')
          : '',
      );
      setEffectiveIso(String(editingExposure.effectiveIso));
      setShutterSpeed(editingExposure.shutterSpeed);
      setAperture(editingExposure.aperture);
      setExposureCompensation(editingExposure.exposureCompensation);
      setFilter(editingExposure.filter);
      setNotes(editingExposure.notes);
      return;
    }

    setLensId(body.interchangeableLens ? (kit.defaultLensId ?? '') : '');
    const defaultIso =
      roll !== null ? roll.plannedEffectiveIso : (lastDigitalIso ?? 100);
    setEffectiveIso(String(defaultIso));
    setShutterSpeed('');
    setAperture('');
    setExposureCompensation('');
    setFilter('');
    setNotes('');
  }, [open, editingExposure, body.interchangeableLens, kit.defaultLensId, roll, lastDigitalIso]);

  const showRollCapacityWarning =
    !isEditing &&
    session.type === 'Analógica' &&
    roll !== null &&
    roll.modality === 'Rollo' &&
    activeCount + 1 >= roll.expectedExposures;

  const willExceedExpected =
    roll !== null && activeCount + 1 > roll.expectedExposures;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsedIso = Number(effectiveIso.trim());
    if (!Number.isInteger(parsedIso) || parsedIso <= 0) {
      setErrorMessage(
        'El ISO efectivo debe ser un número entero positivo mayor a 0.',
      );
      return;
    }

    const resolvedLensId: EntityId | null = body.interchangeableLens
      ? lensId.trim().length > 0
        ? lensId
        : kit.defaultLensId
      : null;

    setSubmitting(true);
    try {
      if (editingExposure !== null) {
        await updateExposure(editingExposure.id, {
          lensId: resolvedLensId,
          effectiveIso: parsedIso,
          shutterSpeed,
          aperture,
          exposureCompensation,
          filter,
          notes,
        });
      } else {
        await addExposure(session.id, {
          lensId: resolvedLensId,
          effectiveIso: parsedIso,
          shutterSpeed,
          aperture,
          exposureCompensation,
          filter,
          notes,
        });
      }
      onClose();
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'No se pudo guardar la exposición. Revisa los datos e inténtalo de nuevo.';
      setErrorMessage(message);
    } finally {
      setSubmitting(false);
    }
  };

  const title = isEditing
    ? `Editar exposición #${editingExposure.frameNumber}`
    : 'Nueva exposición';

  const description = isEditing
    ? `Sesión: ${session.title}`
    : `Registrar fotograma en "${session.title}".`;

  const inputClassName =
    'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

  const labelClassName = 'block text-sm font-medium text-slate-200 mb-1.5';

  return (
    <Modal
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={submitting}
          >
            {submitting
              ? 'Guardando…'
              : isEditing
                ? 'Guardar cambios'
                : 'Registrar exposición'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="space-y-4"
        noValidate
      >
        {errorMessage ? (
          <ErrorBanner
            message={errorMessage}
            onDismiss={() => setErrorMessage(null)}
          />
        ) : null}

        {showRollCapacityWarning && roll !== null ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-amber-500/70 bg-amber-950/80 px-3.5 py-2.5 text-amber-100"
          >
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-300"
              aria-hidden="true"
            />
            <p className="min-w-0 flex-1 text-sm leading-5 break-words">
              {willExceedExpected
                ? `Aviso: con esta toma superarás la capacidad esperada del rollo (${roll.expectedExposures} exposiciones). Puedes guardarla si tu cámara permite fotogramas adicionales.`
                : `Aviso: con esta toma alcanzarás la capacidad esperada del rollo (${roll.expectedExposures} exposiciones). Puedes seguir registrando fotogramas adicionales sin bloqueo.`}
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            {body.interchangeableLens ? (
              <>
                <label htmlFor={lensFieldId} className={labelClassName}>
                  Lente del Kit
                </label>
                <select
                  id={lensFieldId}
                  value={lensId}
                  onChange={(event) => setLensId(event.target.value)}
                  className={inputClassName}
                  required
                >
                  {kitLenses.length === 0 ? (
                    <option value="">Sin lentes disponibles en el Kit</option>
                  ) : (
                    kitLenses.map((lens) => (
                      <option key={lens.id} value={lens.id}>
                        {formatLensOptionLabel(lens, lens.id === kit.defaultLensId)}
                      </option>
                    ))
                  )}
                </select>
                <p className="mt-1 text-xs text-slate-300">
                  Solo se muestran los lentes pertenecientes al Kit &ldquo;{kit.name}&rdquo;.
                </p>
              </>
            ) : (
              <div>
                <span className={labelClassName}>Lente integrado</span>
                <div className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
                  <Lock
                    className="h-4 w-4 shrink-0 text-amber-300"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-words">
                    {formatFixedLensLabel(body)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  Este cuerpo es de lente fijo; no admite lentes externos.
                </p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor={isoFieldId} className={labelClassName}>
              ISO efectivo *
            </label>
            <input
              id={isoFieldId}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={effectiveIso}
              onChange={(event) => setEffectiveIso(event.target.value)}
              className={inputClassName}
              placeholder="Ej. 400"
            />
          </div>

          <div>
            <label htmlFor={shutterFieldId} className={labelClassName}>
              Velocidad de obturación
            </label>
            <input
              id={shutterFieldId}
              type="text"
              value={shutterSpeed}
              onChange={(event) => setShutterSpeed(event.target.value)}
              className={inputClassName}
              placeholder="Ej. 1/250, 1/60, B"
            />
          </div>

          <div>
            <label htmlFor={apertureFieldId} className={labelClassName}>
              Apertura
            </label>
            <input
              id={apertureFieldId}
              type="text"
              value={aperture}
              onChange={(event) => setAperture(event.target.value)}
              className={inputClassName}
              placeholder="Ej. f/5.6, f/11"
            />
          </div>

          <div>
            <label htmlFor={evFieldId} className={labelClassName}>
              Compensación EV
            </label>
            <input
              id={evFieldId}
              type="text"
              value={exposureCompensation}
              onChange={(event) => setExposureCompensation(event.target.value)}
              className={inputClassName}
              placeholder="Ej. +1, -0.5, 0"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={filterFieldId} className={labelClassName}>
              Filtro
            </label>
            <input
              id={filterFieldId}
              type="text"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className={inputClassName}
              placeholder="Ej. Amarillo #8, Polarizador CPL, ND8"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={notesFieldId} className={labelClassName}>
              Notas de la toma
            </label>
            <textarea
              id={notesFieldId}
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className={inputClassName}
              placeholder="Ej. Luz lateral suave, medición a las sombras…"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
