import { useState, type ReactNode } from 'react';
import {
  Aperture,
  BookOpen,
  Briefcase,
  Camera,
  Film,
  FlaskConical,
  HardDriveDownload,
  MoreHorizontal,
  Timer,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import {
  selectActiveDevSession,
  selectPendingDevRolls,
} from '../../application/selectors';
import {
  useCameraStudioStore,
  type AppTab,
} from '../../application/store';
import { Button, ErrorBanner, Modal, StatusBadge } from './Primitives';

/**
 * Propiedades del contenedor principal de navegación `AppShell`.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export interface AppShellProps {
  readonly children: ReactNode;
}

interface NavItemConfig {
  readonly id: AppTab;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: LucideIcon;
}

const ALL_NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'sessions', label: 'Sesiones', shortLabel: 'Sesiones', icon: Camera },
  {
    id: 'developing',
    label: 'Revelado',
    shortLabel: 'Revelado',
    icon: FlaskConical,
  },
  { id: 'rolls', label: 'Rollos y Placas', shortLabel: 'Rollos', icon: Film },
  { id: 'kits', label: 'Kits', shortLabel: 'Kits', icon: Briefcase },
  { id: 'gear', label: 'Equipo', shortLabel: 'Equipo', icon: Aperture },
  { id: 'catalogs', label: 'Catálogos', shortLabel: 'Catálogos', icon: BookOpen },
  {
    id: 'backup',
    label: 'Respaldo',
    shortLabel: 'Respaldo',
    icon: HardDriveDownload,
  },
];

const MOBILE_PRIMARY_TABS: readonly AppTab[] = [
  'sessions',
  'developing',
  'rolls',
  'kits',
];

const MOBILE_SECONDARY_TABS: readonly AppTab[] = ['gear', 'catalogs', 'backup'];

/**
 * Contenedor de navegación responsive (sidebar en escritorio `>= 1024 px` y
 * cabecera compacta + barra inferior táctil en móvil `360 px+`) con banner
 * persistente de recuperación de temporizador de revelado y alertas globales.
 * @see REQ-025, REQ-039, NFR-004, NFR-008
 */
export function AppShell({ children }: AppShellProps) {
  const activeTab = useCameraStudioStore((state) => state.activeTab);
  const setActiveTab = useCameraStudioStore((state) => state.setActiveTab);
  const dataset = useCameraStudioStore((state) => state.dataset);
  const errorMessage = useCameraStudioStore((state) => state.errorMessage);
  const clearError = useCameraStudioStore((state) => state.clearError);
  const openDevTimer = useCameraStudioStore((state) => state.openDevTimer);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const pendingDevRolls = selectPendingDevRolls(dataset);
  const pendingCount = pendingDevRolls.length;
  const activeDev = selectActiveDevSession(dataset);

  const activeStepIndex = activeDev?.timerState?.activeStepIndex ?? 0;
  const activeStep = activeDev ? activeDev.steps[activeStepIndex] : undefined;
  const activeStepName = activeStep?.name ?? 'Paso en progreso';

  const isSecondaryTabActive = MOBILE_SECONDARY_TABS.includes(activeTab);

  const primaryMobileItems = ALL_NAV_ITEMS.filter((item) =>
    MOBILE_PRIMARY_TABS.includes(item.id),
  );
  const secondaryMobileItems = ALL_NAV_ITEMS.filter((item) =>
    MOBILE_SECONDARY_TABS.includes(item.id),
  );

  const handleSelectTab = (tab: AppTab) => {
    setActiveTab(tab);
    setMoreMenuOpen(false);
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-950 text-slate-100">
      {/* Sidebar fijo en escritorio (>= 1024px) */}
      <aside
        aria-label="Navegación principal"
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-800 lg:bg-slate-900"
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
            <Aperture className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-base font-bold leading-tight text-slate-50">
              Camera Studio
            </p>
            <p className="truncate text-xs text-slate-400">
              Bitácora fotográfica
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {ALL_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showBadge = item.id === 'developing' && pendingCount > 0;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectTab(item.id)}
                className={[
                  'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors cursor-pointer',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                  isActive
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'text-slate-300 border border-transparent hover:bg-slate-800 hover:text-slate-50',
                ].join(' ')}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {showBadge ? (
                  <span
                    aria-label={`${pendingCount} rollos o placas por revelar`}
                    className="inline-flex min-w-6 items-center justify-center rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-950"
                  >
                    {pendingCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-800 px-4 py-3.5">
          <div className="flex items-center gap-2 rounded-lg border border-emerald-800/80 bg-emerald-950/60 px-3 py-2 text-xs font-semibold text-emerald-200">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>100 % Offline</span>
          </div>
        </div>
      </aside>

      {/* Cabecera compacta móvil (< 1024px) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
            <Aperture className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="truncate text-base font-bold text-slate-50">
            Camera Studio
          </span>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-700/80 bg-emerald-950/80 px-2.5 py-1 text-xs font-semibold text-emerald-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Offline</span>
        </span>
      </header>

      {/* Columna principal */}
      <div className="min-w-0 lg:pl-64">
        <main className="mx-auto w-full max-w-7xl px-3 pt-4 pb-24 sm:px-6 lg:px-8 lg:pt-6 lg:pb-8">
          <div className="space-y-4">
            {/* Banner persistente de recuperación de temporizador de revelado (REQ-039) */}
            {activeDev ? (
              <section
                aria-label="Sesión de revelado activa"
                className="flex flex-col gap-3 rounded-xl border border-amber-500/70 bg-amber-950/60 p-3.5 text-amber-50 sm:flex-row sm:items-center sm:justify-between sm:px-4"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
                    <Timer className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-amber-100">
                        Revelado activo
                      </p>
                      <StatusBadge status={activeDev.status} />
                    </div>
                    <p className="mt-0.5 truncate text-sm text-amber-200">
                      Paso actual: {activeStepName}
                    </p>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => openDevTimer(activeDev.id)}
                  className="w-full shrink-0 sm:w-auto"
                >
                  <Timer className="h-4 w-4" aria-hidden="true" />
                  <span>Abrir temporizador</span>
                </Button>
              </section>
            ) : null}

            {/* Banner global de errores */}
            {errorMessage !== null ? (
              <ErrorBanner message={errorMessage} onDismiss={clearError} />
            ) : null}

            {/* Contenido de la vista activa */}
            <div className="min-w-0">{children}</div>
          </div>
        </main>
      </div>

      {/* Barra de navegación inferior móvil (< 1024px) */}
      <nav
        aria-label="Navegación inferior"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-slate-900/95 backdrop-blur lg:hidden"
      >
        <div className="grid grid-cols-5">
          {primaryMobileItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showBadge = item.id === 'developing' && pendingCount > 0;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectTab(item.id)}
                className={[
                  'relative flex min-h-14 min-w-11 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400',
                  isActive
                    ? 'text-amber-400'
                    : 'text-slate-300 hover:text-slate-50',
                ].join(' ')}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {showBadge ? (
                    <span
                      aria-label={`${pendingCount} rollos o placas por revelar`}
                      className="absolute -top-1.5 -right-2.5 inline-flex min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-4 text-slate-950"
                    >
                      {pendingCount}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            aria-expanded={moreMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setMoreMenuOpen(true)}
            className={[
              'flex min-h-14 min-w-11 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400',
              isSecondaryTabActive || moreMenuOpen
                ? 'text-amber-400'
                : 'text-slate-300 hover:text-slate-50',
            ].join(' ')}
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            <span>Más</span>
          </button>
        </div>
      </nav>

      {/* Menú secundario móvil (hoja inferior accesible) */}
      <Modal
        open={moreMenuOpen}
        title="Más secciones"
        description="Acceso a equipo, catálogos maestros y respaldo JSON."
        onClose={() => setMoreMenuOpen(false)}
        size="sm"
      >
        <div className="space-y-2">
          {secondaryMobileItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectTab(item.id)}
                className={[
                  'flex min-h-12 w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm font-medium transition-colors cursor-pointer',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400',
                  isActive
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-800',
                ].join(' ')}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
