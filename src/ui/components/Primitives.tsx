import {
  useEffect,
  useId,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { AlertCircle, X } from 'lucide-react';

/**
 * Variantes visuales de alto contraste para botones de Camera Studio.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

/**
 * Tamaños táctiles accesibles (`>= 44×44 px`) para botones.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export type ButtonSize = 'md' | 'lg' | 'icon';

/**
 * Propiedades del componente reutilizable `Button`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
}

const BUTTON_VARIANT_CLASSES: Readonly<Record<ButtonVariant, string>> = {
  primary:
    'bg-amber-500 text-slate-950 font-semibold border border-amber-400 hover:bg-amber-400 active:bg-amber-600',
  secondary:
    'bg-slate-800 text-slate-100 font-medium border border-slate-600 hover:bg-slate-700 active:bg-slate-700',
  danger:
    'bg-red-700 text-white font-semibold border border-red-500 hover:bg-red-600 active:bg-red-800',
  ghost:
    'bg-transparent text-slate-200 font-medium border border-transparent hover:bg-slate-800 hover:text-white active:bg-slate-700',
};

const BUTTON_SIZE_CLASSES: Readonly<Record<ButtonSize, string>> = {
  md: 'min-h-11 min-w-11 px-4 py-2 text-sm gap-2',
  lg: 'min-h-12 min-w-12 px-5 py-3 text-base gap-2.5',
  icon: 'min-h-11 min-w-11 p-2.5 justify-center',
};

/**
 * Botón accesible con objetivo táctil mínimo de `44×44 px`, foco visible y
 * contraste WCAG 2.1 AA para entornos de cuarto oscuro.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className = '',
  disabled = false,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={[
        'inline-flex items-center justify-center rounded-lg transition-colors select-none cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
        'disabled:cursor-not-allowed disabled:opacity-50',
        BUTTON_VARIANT_CLASSES[variant],
        BUTTON_SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}

/**
 * Tonos semánticos de alto contraste para etiquetas de estado.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export type StatusBadgeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'amber';

/**
 * Propiedades del componente `StatusBadge`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface StatusBadgeProps {
  readonly status: string;
  readonly tone?: StatusBadgeTone;
  readonly className?: string;
}

const BADGE_TONE_CLASSES: Readonly<Record<StatusBadgeTone, string>> = {
  neutral: 'bg-slate-800 text-slate-200 border-slate-600',
  info: 'bg-sky-950/90 text-sky-200 border-sky-700',
  success: 'bg-emerald-950/90 text-emerald-200 border-emerald-700',
  warning: 'bg-orange-950/90 text-orange-200 border-orange-700',
  danger: 'bg-red-950/90 text-red-200 border-red-700',
  amber: 'bg-amber-950/90 text-amber-200 border-amber-600',
};

const DOMAIN_STATUS_TONES: Readonly<Record<string, StatusBadgeTone>> = {
  Activo: 'success',
  Archivado: 'neutral',
  Archivada: 'neutral',
  'En Stock': 'info',
  Cargado: 'amber',
  'Expuesto (Por revelar)': 'warning',
  Revelado: 'success',
  'En curso': 'amber',
  Finalizada: 'info',
  Activa: 'success',
  Anulada: 'danger',
  Pausada: 'warning',
  Completada: 'success',
  Pendiente: 'neutral',
  Completado: 'success',
  Saltado: 'neutral',
  Analógica: 'amber',
  Digital: 'info',
};

/**
 * Etiqueta de estado con mapeo automático de alto contraste para todos los
 * estados oficiales del dominio de Camera Studio.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function StatusBadge({
  status,
  tone,
  className = '',
}: StatusBadgeProps) {
  const resolvedTone = tone ?? DOMAIN_STATUS_TONES[status] ?? 'neutral';

  return (
    <span
      className={[
        'inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5',
        'text-xs font-semibold leading-5 tracking-wide whitespace-nowrap',
        BADGE_TONE_CLASSES[resolvedTone],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {status}
    </span>
  );
}

/**
 * Propiedades del componente accesible `Modal`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly size?: 'sm' | 'md' | 'lg' | 'xl';
  readonly footer?: ReactNode;
}

const MODAL_SIZE_CLASSES: Readonly<Record<NonNullable<ModalProps['size']>, string>> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

/**
 * Diálogo modal accesible (`role="dialog"`, `aria-modal="true"`) con cierre
 * mediante tecla `Escape`, clic en el fondo, cabecera/pie fijos y cuerpo
 * desplazable adaptable desde `360 px`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  size = 'md',
  footer,
}: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-2 sm:items-center sm:p-4"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={[
          'flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-slate-700',
          'bg-slate-900 text-slate-100 shadow-2xl',
          MODAL_SIZE_CLASSES[size],
        ].join(' ')}
      >
        <header className="sticky top-0 z-10 flex shrink-0 items-start justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-semibold text-slate-50 sm:text-lg break-words"
            >
              {title}
            </h2>
            {description ? (
              <p
                id={descriptionId}
                className="mt-1 text-sm text-slate-300 break-words"
              >
                {description}
              </p>
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Cerrar diálogo"
            className="shrink-0 -mr-1.5 -mt-1"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {children}
        </div>

        {footer ? (
          <footer className="sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-800 bg-slate-900 px-4 py-3 sm:px-5">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Propiedades del diálogo de confirmación `ConfirmDialog`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly message: ReactNode;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly confirmVariant?: 'primary' | 'danger';
  readonly loading?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/**
 * Diálogo de confirmación reutilizable construido sobre `Modal`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  confirmVariant = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={confirmVariant}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Procesando…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-slate-200 break-words">
        {message}
      </div>
    </Modal>
  );
}

/**
 * Propiedades de la alerta `ErrorBanner`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface ErrorBannerProps {
  readonly message: string;
  readonly onDismiss?: () => void;
  readonly className?: string;
}

/**
 * Banner de error de alto contraste con `role="alert"` y botón de cierre
 * accesible de al menos `44×44 px`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function ErrorBanner({
  message,
  onDismiss,
  className = '',
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={[
        'flex items-start gap-3 rounded-xl border border-red-500/70 bg-red-950/90 px-3.5 py-2.5 text-red-100 shadow-sm',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <AlertCircle
        className="mt-0.5 h-5 w-5 shrink-0 text-red-300"
        aria-hidden="true"
      />
      <p className="min-w-0 flex-1 text-sm leading-5 break-words">{message}</p>
      {onDismiss ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={onDismiss}
          aria-label="Cerrar aviso de error"
          className="shrink-0 -mr-1.5 -my-1 text-red-100 hover:bg-red-900/70 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Propiedades del estado vacío `EmptyState`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface EmptyStateProps {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
  readonly className?: string;
}

/**
 * Estado vacío accesible y centrado para listados sin registros.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700',
        'bg-slate-900/70 px-6 py-10 text-center',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {icon ? (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-800 text-amber-400">
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-semibold text-slate-100">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-md text-sm text-slate-300">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
