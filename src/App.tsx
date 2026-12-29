import {
  Component,
  useEffect,
  useRef,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { Aperture, RefreshCw } from 'lucide-react';
import type { AppDependencies } from './application/appServices';
import { useCameraStudioStore } from './application/store';
import { AppShell } from './ui/components/AppShell';
import { Button, ErrorBanner } from './ui/components/Primitives';
import { BackupView } from './ui/views/BackupView';
import { CatalogsView } from './ui/views/CatalogsView';
import { DevelopingView } from './ui/views/DevelopingView';
import { DevTimerView } from './ui/views/DevTimerView';
import { FilmRollsView } from './ui/views/FilmRollsView';
import { GearView } from './ui/views/GearView';
import { KitsView } from './ui/views/KitsView';
import { SessionDetailView } from './ui/views/SessionDetailView';
import { SessionsView } from './ui/views/SessionsView';

/**
 * Propiedades del componente raíz `App` de Camera Studio.
 * Permite inyectar dependencias hexagonales personalizadas en pruebas o integración.
 *
 * @see REQ-001, REQ-025, REQ-039, NFR-001, NFR-008
 */
export interface AppProps {
  readonly deps?: AppDependencies;
}

interface AppErrorBoundaryProps {
  readonly children: ReactNode;
}

interface AppErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string;
}

/**
 * Límite de errores de React con estética de cuarto oscuro y alto contraste
 * para capturar fallos inesperados de renderizado sin dejar la pantalla en blanco.
 *
 * @see REQ-001, REQ-025, REQ-039, NFR-001, NFR-008
 */
class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message.trim(),
    };
  }

  override componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    // Sin telemetría remota (NFR-006): el error permanece estrictamente local.
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-screen w-full items-center justify-center bg-slate-950 px-4 py-8 text-slate-100"
        >
          <div className="w-full max-w-md space-y-5 rounded-xl border border-red-500/60 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-900/70 text-red-200">
                <Aperture className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-lg font-bold text-slate-50">
                Ocurrió un error inesperado
              </h1>
            </div>

            <p className="text-sm leading-relaxed text-slate-200">
              La interfaz encontró un problema inesperado. Tus datos locales en
              IndexedDB permanecen protegidos.
            </p>

            {this.state.errorMessage.length > 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-red-200 break-words">
                {this.state.errorMessage}
              </p>
            ) : null}

            <Button
              variant="primary"
              size="md"
              onClick={this.handleReload}
              className="min-h-11 w-full"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Recargar aplicación</span>
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

/**
 * Componente raíz de Camera Studio encargado de inicializar el almacenamiento
 * local, gestionar estados de carga/error y enrutar las vistas principales dentro
 * de `AppShell`.
 *
 * @see REQ-001, REQ-025, REQ-039, NFR-001, NFR-008
 */
export function App({ deps }: AppProps) {
  const initialized = useCameraStudioStore((state) => state.initialized);
  const loading = useCameraStudioStore((state) => state.loading);
  const errorMessage = useCameraStudioStore((state) => state.errorMessage);
  const activeTab = useCameraStudioStore((state) => state.activeTab);
  const selectedSessionId = useCameraStudioStore(
    (state) => state.selectedSessionId,
  );
  const activeDevSessionId = useCameraStudioStore(
    (state) => state.activeDevSessionId,
  );
  const initialize = useCameraStudioStore((state) => state.initialize);

  const didInitRef = useRef(false);

  useEffect(() => {
    if (didInitRef.current) {
      return;
    }
    didInitRef.current = true;
    void initialize(deps);
  }, [deps, initialize]);

  const handleRetry = (): void => {
    void initialize(deps);
  };

  let content: ReactNode;

  if (!initialized && loading) {
    content = (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-slate-950 px-4 text-slate-100"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500 text-slate-950 shadow-lg">
          <Aperture className="h-8 w-8 animate-pulse" aria-hidden="true" />
        </div>
        <div className="text-center">
          <p className="text-lg font-bold text-slate-50">
            Cargando Camera Studio...
          </p>
          <p className="mt-1 text-sm text-slate-300">
            Preparando tu base de datos local offline.
          </p>
        </div>
      </div>
    );
  } else if (!initialized && !loading && errorMessage !== null) {
    content = (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-950 px-4 py-8 text-slate-100">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
              <Aperture className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-base font-bold text-slate-50">
              No se pudo iniciar Camera Studio
            </h1>
          </div>

          <ErrorBanner message={errorMessage} />

          <Button
            variant="primary"
            size="md"
            onClick={handleRetry}
            className="min-h-11 w-full"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Reintentar</span>
          </Button>
        </div>
      </div>
    );
  } else if (!initialized) {
    content = (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen w-full items-center justify-center bg-slate-950 px-4 text-slate-100"
      >
        <p className="text-base font-semibold text-slate-200">
          Cargando Camera Studio...
        </p>
      </div>
    );
  } else {
    let activeView: ReactNode;

    switch (activeTab) {
      case 'sessions':
        activeView =
          selectedSessionId !== null ? (
            <SessionDetailView sessionId={selectedSessionId} />
          ) : (
            <SessionsView />
          );
        break;
      case 'developing':
        activeView =
          activeDevSessionId !== null ? (
            <DevTimerView devSessionId={activeDevSessionId} />
          ) : (
            <DevelopingView />
          );
        break;
      case 'rolls':
        activeView = <FilmRollsView />;
        break;
      case 'kits':
        activeView = <KitsView />;
        break;
      case 'gear':
        activeView = <GearView />;
        break;
      case 'catalogs':
        activeView = <CatalogsView />;
        break;
      case 'backup':
        activeView = <BackupView />;
        break;
    }

    content = <AppShell>{activeView}</AppShell>;
  }

  return <AppErrorBoundary>{content}</AppErrorBoundary>;
}

export default App;
