// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { AppDependencies } from './application/appServices';
import { useCameraStudioStore } from './application/store';
import type { BackupFile, DatasetEntityKey } from './domain/types';
import { IndexedDbRepository } from './infrastructure/db/indexedDbRepository';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  WakeLockPort,
} from './infrastructure/ports';

interface CapturedDownload {
  readonly filename: string;
  readonly content: string;
}

interface TestDepsBundle {
  readonly deps: AppDependencies;
  readonly repository: IndexedDbRepository;
  readonly downloads: CapturedDownload[];
  readonly audioAlert: AudioAlertPort;
  readonly wakeLock: WakeLockPort;
}

const ALL_MASTER_KEYS: readonly DatasetEntityKey[] = [
  'negativeFormats',
  'lensMounts',
  'accessoryTypes',
  'filmManufacturers',
  'filmStocks',
  'devProcesses',
  'devFormulas',
];

const ALL_OPERATIONAL_KEYS: readonly DatasetEntityKey[] = [
  'cameraBodies',
  'lenses',
  'accessories',
  'kits',
  'codeSequences',
  'filmRolls',
  'photoSessions',
  'exposures',
  'devSessions',
];

function createTestDeps(
  idbFactory: IDBFactory,
  dbName: string,
  initialIso = '2026-06-15T12:00:00.000Z',
): TestDepsBundle {
  const repository = new IndexedDbRepository({ dbName, idbFactory });
  const baseMs = Date.parse(initialIso);
  let tick = 0;

  const clock: ClockPort = {
    nowMs: () => baseMs + tick * 1000,
    nowIso: () => new Date(baseMs + tick++ * 1000).toISOString(),
    currentLocalYear: () => 2026,
  };

  let nextId = 0;
  const idGenerator = {
    generateId: () => `id-${++nextId}`,
  };

  let muted = false;
  const audioAlert: AudioAlertPort = {
    playAgitationStart: vi.fn(),
    playAgitationEnd: vi.fn(),
    playStepComplete: vi.fn(),
    vibrate: vi.fn(),
    setMuted: vi.fn((next: boolean) => {
      muted = next;
    }),
    isMuted: () => muted,
  };

  const downloads: CapturedDownload[] = [];
  const fileTransfer: FileTransferPort = {
    downloadJson: vi.fn((filename: string, content: string) => {
      downloads.push({ filename, content });
    }),
    readTextFile: vi.fn(async (file: File) => {
      if (typeof file.text === 'function') {
        return file.text();
      }
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
        reader.readAsText(file);
      });
    }),
  };

  const wakeLock: WakeLockPort = {
    acquire: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };

  return {
    deps: {
      repository,
      clock,
      idGenerator,
      audioAlert,
      fileTransfer,
      wakeLock,
    },
    repository,
    downloads,
    audioAlert,
    wakeLock,
  };
}

function getSidebarNav() {
  return within(screen.getByRole('complementary', { name: 'Navegación principal' }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createJsonFile(content: string, filename = 'backup.json'): File {
  const file = new File([content], filename, { type: 'application/json' });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => content,
    });
  }
  return file;
}

afterEach(() => {
  cleanup();
  useCameraStudioStore.setState({
    initialized: false,
    loading: false,
    errorMessage: null,
    activeTab: 'sessions',
    selectedSessionId: null,
    activeDevSessionId: null,
  });
});

describe('Camera Studio — Pruebas E2E offline (TASK-39)', () => {
  it('arranque en frío en Sesiones, semilla idempotente y preservación de ediciones y archivados tras recarga (AC-001.1, AC-001.2, AC-025.1)', async () => {
    const idbFactory = new IDBFactory();
    const dbName = 'camera-studio-e2e-seed';

    const bundle1 = createTestDeps(idbFactory, dbName);
    const { unmount } = render(<App deps={bundle1.deps} />);

    // Debe aterrizar directamente en la vista principal de Sesiones
    expect(
      await screen.findByRole('heading', { name: 'Sesiones fotográficas' }),
    ).toBeTruthy();

    const initialDataset = useCameraStudioStore.getState().dataset;
    expect(Object.keys(initialDataset)).toHaveLength(17);
    expect(initialDataset.negativeFormats).toHaveLength(16);
    expect(initialDataset.lensMounts).toHaveLength(12);
    expect(initialDataset.accessoryTypes).toHaveLength(8);
    expect(initialDataset.filmManufacturers).toHaveLength(10);
    expect(initialDataset.filmStocks).toHaveLength(13);
    expect(initialDataset.devProcesses).toHaveLength(4);
    expect(initialDataset.devFormulas).toHaveLength(5);
    expect(initialDataset.suppliers).toHaveLength(0);

    for (const key of ALL_MASTER_KEYS) {
      for (const item of initialDataset[key]) {
        expect((item as { readonly status: string }).status).toBe('Activo');
      }
    }
    for (const key of ALL_OPERATIONAL_KEYS) {
      expect(initialDataset[key]).toHaveLength(0);
    }

    // Editar una fórmula y archivar un fabricante
    const targetFormula = initialDataset.devFormulas[0];
    const targetManufacturer = initialDataset.filmManufacturers[0];
    expect(targetFormula).toBeDefined();
    expect(targetManufacturer).toBeDefined();

    await act(async () => {
      await useCameraStudioStore.getState().saveDevFormula(
        {
          name: 'Fórmula personalizada usuario',
          processId: targetFormula!.processId,
          preparationNotes: 'Editada por el usuario antes de recargar.',
          baseDilution: targetFormula!.baseDilution,
          targetTempC: targetFormula!.targetTempC,
          steps: targetFormula!.steps.map((step) => ({
            id: step.id,
            order: step.order,
            name: step.name,
            durationSeconds: step.durationSeconds,
            agitationNotes: step.agitationNotes,
            agitationConfig: step.agitationConfig,
          })),
        },
        targetFormula!.id,
      );

      await useCameraStudioStore
        .getState()
        .toggleMasterCatalogStatus(
          'filmManufacturers',
          targetManufacturer!.id,
          'Archivado',
        );
    });

    // Desmontar y volver a montar con nuevas deps sobre el mismo IDBFactory y dbName
    unmount();
    useCameraStudioStore.setState({ initialized: false, loading: false });

    const bundle2 = createTestDeps(idbFactory, dbName);
    render(<App deps={bundle2.deps} />);

    expect(
      await screen.findByRole('heading', { name: 'Sesiones fotográficas' }),
    ).toBeTruthy();

    await waitFor(() => {
      const reloaded = useCameraStudioStore.getState().dataset;
      expect(Object.keys(reloaded)).toHaveLength(17);
      expect(reloaded.negativeFormats).toHaveLength(16);
      expect(reloaded.lensMounts).toHaveLength(12);
      expect(reloaded.accessoryTypes).toHaveLength(8);
      expect(reloaded.filmManufacturers).toHaveLength(10);
      expect(reloaded.filmStocks).toHaveLength(13);
      expect(reloaded.devProcesses).toHaveLength(4);
      expect(reloaded.devFormulas).toHaveLength(5);
      expect(reloaded.suppliers).toHaveLength(0);

      const persistedFormula = reloaded.devFormulas.find(
        (f) => f.id === targetFormula!.id,
      );
      expect(persistedFormula?.name).toBe('Fórmula personalizada usuario');
      expect(persistedFormula?.preparationNotes).toBe(
        'Editada por el usuario antes de recargar.',
      );

      const persistedManufacturer = reloaded.filmManufacturers.find(
        (m) => m.id === targetManufacturer!.id,
      );
      expect(persistedManufacturer?.status).toBe('Archivado');
    });
  });

  it('ciclo completo offline: equipo -> kit -> rollo 35-2026-001 -> sesión -> exposición -> revelado -> exportación -> restauración en BD vacía -> 35-2026-002 (REQ-014, REQ-020, REQ-025, REQ-026, REQ-029, REQ-032, REQ-041, REQ-042, REQ-043)', async () => {
    const user = userEvent.setup();
    const idbFactory1 = new IDBFactory();
    const bundle1 = createTestDeps(idbFactory1, 'camera-studio-e2e-full');

    const { unmount } = render(<App deps={bundle1.deps} />);

    expect(
      await screen.findByRole('heading', { name: 'Sesiones fotográficas' }),
    ).toBeTruthy();

    const seedState = useCameraStudioStore.getState().dataset;
    const nikonMount = seedState.lensMounts.find((m) =>
      m.name.toLowerCase().includes('nikon f'),
    );
    const triXStock = seedState.filmStocks.find((s) =>
      s.name.toLowerCase().includes('tri-x'),
    );
    const format35 = seedState.negativeFormats.find(
      (f) => f.category === '35mm' && f.codePrefix === '35',
    );
    const bnProcess = seedState.devProcesses.find((p) =>
      p.name.toLowerCase().includes('b&n'),
    );
    const bnFormula = seedState.devFormulas.find(
      (f) => f.processId === bnProcess?.id,
    );

    expect(nikonMount).toBeDefined();
    expect(triXStock).toBeDefined();
    expect(format35).toBeDefined();
    expect(bnProcess).toBeDefined();
    expect(bnFormula).toBeDefined();

    // 1. Navegar a Equipo y crear cuerpo analógico Nikon FM2n + lente Nikkor 50mm f/1.4 (REQ-014)
    await user.click(getSidebarNav().getByRole('button', { name: 'Equipo' }));
    await user.click(
      screen.getAllByRole('button', { name: /Nuevo cuerpo/i })[0]!,
    );

    const bodyDialog = within(
      await screen.findByRole('dialog', { name: 'Nuevo cuerpo / cámara' }),
    );
    await user.type(bodyDialog.getByLabelText(/Marca/i), 'Nikon');
    await user.type(bodyDialog.getByLabelText(/Modelo/i), 'FM2n');
    await user.selectOptions(
      bodyDialog.getByLabelText(/Tecnología/i),
      'Analógica',
    );
    await user.click(
      bodyDialog.getByRole('checkbox', {
        name: new RegExp(escapeRegExp(format35!.name)),
      }),
    );
    await user.selectOptions(
      bodyDialog.getByLabelText(/Montura/i),
      nikonMount!.id,
    );
    await user.click(bodyDialog.getByRole('button', { name: 'Guardar cuerpo' }));

    await waitFor(() => {
      expect(
        useCameraStudioStore
          .getState()
          .dataset.cameraBodies.some(
            (b) => b.brand === 'Nikon' && b.model === 'FM2n',
          ),
      ).toBe(true);
    });

    // Cambiar a subpestaña Lentes y crear Nikkor 50mm f/1.4
    await user.click(screen.getByRole('tab', { name: /Lentes/i }));
    await user.click(
      screen.getAllByRole('button', { name: /Nuevo lente/i })[0]!,
    );

    const lensDialog = within(
      await screen.findByRole('dialog', { name: 'Nuevo lente' }),
    );
    await user.type(lensDialog.getByLabelText(/Marca/i), 'Nikkor');
    await user.type(lensDialog.getByLabelText(/Modelo/i), '50mm f/1.4 AI-S');
    await user.type(lensDialog.getByLabelText(/Focal mín/i), '50');
    await user.type(lensDialog.getByLabelText(/Focal máx/i), '50');
    await user.type(lensDialog.getByLabelText(/Apertura máx/i), '1.4');
    await user.selectOptions(
      lensDialog.getByLabelText(/Montura/i),
      nikonMount!.id,
    );
    await user.click(lensDialog.getByRole('button', { name: 'Guardar lente' }));

    await waitFor(() => {
      expect(
        useCameraStudioStore
          .getState()
          .dataset.lenses.some(
            (l) => l.brand === 'Nikkor' && l.model === '50mm f/1.4 AI-S',
          ),
      ).toBe(true);
    });

    const createdBody = useCameraStudioStore.getState().dataset.cameraBodies[0]!;
    const createdLens = useCameraStudioStore.getState().dataset.lenses[0]!;

    // 2. Navegar a Kits y crear Kit "Calle 35mm" (REQ-014)
    await user.click(getSidebarNav().getByRole('button', { name: 'Kits' }));
    await user.click(screen.getByRole('button', { name: /Nuevo Kit/i }));

    const kitDialog = within(
      await screen.findByRole('dialog', { name: 'Nuevo Kit' }),
    );
    await user.type(kitDialog.getByLabelText(/Nombre/i), 'Calle 35mm');
    await user.selectOptions(kitDialog.getByLabelText(/Cuerpo/i), createdBody.id);
    await user.selectOptions(
      kitDialog.getByLabelText(/Lente por defecto/i),
      createdLens.id,
    );
    await user.click(kitDialog.getByRole('button', { name: 'Crear Kit' }));

    await waitFor(() => {
      expect(
        useCameraStudioStore
          .getState()
          .dataset.kits.some((k) => k.name === 'Calle 35mm'),
      ).toBe(true);
    });
    const createdKit = useCameraStudioStore.getState().dataset.kits[0]!;

    // 3. Navegar a Rollos y Placas y dar de alta Kodak Tri-X 400 -> 35-2026-001 (REQ-020)
    await user.click(
      getSidebarNav().getByRole('button', { name: 'Rollos y Placas' }),
    );
    await user.click(
      screen.getAllByRole('button', { name: /Nuevo rollo \/ placa/i })[0]!,
    );

    const rollDialog = within(
      await screen.findByRole('dialog', { name: 'Nuevo rollo / placa' }),
    );
    await user.selectOptions(
      rollDialog.getByLabelText(/Película/i),
      triXStock!.id,
    );
    await user.selectOptions(
      rollDialog.getByLabelText(/Formato/i),
      format35!.id,
    );
    await user.click(rollDialog.getByRole('button', { name: 'Crear en Stock' }));

    await waitFor(() => {
      expect(
        useCameraStudioStore
          .getState()
          .dataset.filmRolls.some((r) => r.code === '35-2026-001'),
      ).toBe(true);
    });
    expect((await screen.findAllByText('35-2026-001')).length).toBeGreaterThanOrEqual(1);

    const createdRoll = useCameraStudioStore.getState().dataset.filmRolls[0]!;
    expect(createdRoll.status).toBe('En Stock');

    // 4. Navegar a Sesiones e iniciar sesión analógica -> rollo pasa a Cargado (REQ-026)
    await user.click(getSidebarNav().getByRole('button', { name: 'Sesiones' }));
    await user.click(
      screen.getAllByRole('button', { name: /Nueva sesión/i })[0]!,
    );

    const sessionDialog = within(
      await screen.findByRole('dialog', { name: 'Nueva sesión fotográfica' }),
    );
    await user.type(
      sessionDialog.getByLabelText(/Título/i),
      'Caminata centro 35mm',
    );
    await user.selectOptions(
      sessionDialog.getByLabelText(/^Kit/i),
      createdKit.id,
    );
    await user.selectOptions(
      sessionDialog.getByLabelText(/Rollo \/ Placa/i),
      createdRoll.id,
    );
    await user.click(
      sessionDialog.getByRole('button', { name: 'Iniciar sesión' }),
    );

    await waitFor(() => {
      const state = useCameraStudioStore.getState().dataset;
      expect(state.photoSessions).toHaveLength(1);
      expect(state.filmRolls[0]?.status).toBe('Cargado');
    });

    const createdSession = useCameraStudioStore.getState().dataset.photoSessions[0]!;

    // 5. Abrir detalle de sesión, registrar exposición #1 verificando herencia de lente e ISO (REQ-029)
    act(() => {
      useCameraStudioStore.getState().openSessionDetail(createdSession.id);
    });

    expect(
      await screen.findByRole('heading', { name: 'Caminata centro 35mm' }),
    ).toBeTruthy();

    await user.click(
      screen.getAllByRole('button', { name: /Nueva exposición/i })[0]!,
    );
    const expDialog = within(
      await screen.findByRole('dialog', { name: 'Nueva exposición' }),
    );

    const lensSelect = expDialog.getByLabelText(/Lente/i) as HTMLSelectElement;
    const isoInput = expDialog.getByLabelText(/ISO/i) as HTMLInputElement;
    expect(lensSelect.value).toBe(createdLens.id);
    expect(isoInput.value).toBe(String(triXStock!.nominalIso));

    await user.type(expDialog.getByLabelText(/Velocidad/i), '1/250');
    await user.type(expDialog.getByLabelText(/Apertura/i), 'f/8');
    await user.click(
      expDialog.getByRole('button', { name: 'Registrar exposición' }),
    );

    await waitFor(() => {
      expect(useCameraStudioStore.getState().dataset.exposures).toHaveLength(1);
    });
    const createdExposure = useCameraStudioStore.getState().dataset.exposures[0]!;
    expect(createdExposure.frameNumber).toBe(1);
    expect(createdExposure.lensId).toBe(createdLens.id);
    expect(createdExposure.effectiveIso).toBe(triXStock!.nominalIso);

    // Finalizar sesión -> rollo pasa atómicamente a Expuesto (Por revelar) (REQ-032)
    await user.click(screen.getByRole('button', { name: 'Finalizar sesión' }));
    const confirmFinishDialog = within(
      await screen.findByRole('dialog', {
        name: 'Finalizar sesión fotográfica',
      }),
    );
    await user.click(
      confirmFinishDialog.getByRole('button', { name: 'Finalizar sesión' }),
    );

    await waitFor(() => {
      const state = useCameraStudioStore.getState().dataset;
      expect(state.photoSessions[0]?.status).toBe('Finalizada');
      expect(state.filmRolls[0]?.status).toBe('Expuesto (Por revelar)');
    });

    // 6. Navegar a Revelado, verificar 35-2026-001 en cola y completar revelado Manual (REQ-041)
    await user.click(getSidebarNav().getByRole('button', { name: /Revelado/i }));
    expect(
      await screen.findByRole('heading', { name: 'Revelado casero' }),
    ).toBeTruthy();
    expect(screen.getByText('35-2026-001')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: /Nueva tanda de revelado/i }),
    );
    const devDialog = within(await screen.findByRole('dialog'));
    await user.click(devDialog.getByRole('button', { name: /Manual/i }));
    await user.click(devDialog.getByRole('checkbox', { name: /35-2026-001/i }));
    await user.selectOptions(
      devDialog.getByRole('combobox', { name: /Proceso/i }),
      bnProcess!.id,
    );
    await user.selectOptions(
      devDialog.getByRole('combobox', { name: /Fórmula/i }),
      bnFormula!.id,
    );
    await user.type(
      devDialog.getByLabelText(/Notas de resultado/i),
      'Buen contraste y densidad uniforme.',
    );
    await user.click(
      devDialog.getByRole('button', { name: 'Guardar registro manual' }),
    );

    await waitFor(() => {
      const state = useCameraStudioStore.getState().dataset;
      expect(state.devSessions).toHaveLength(1);
      expect(state.devSessions[0]?.status).toBe('Completada');
      expect(state.filmRolls[0]?.status).toBe('Revelado');
    });

    // 6b. Navegar a Catálogos -> Proveedores y dar de alta un proveedor (REQ-045, AC-045.1)
    await user.click(getSidebarNav().getByRole('button', { name: 'Catálogos' }));
    await user.click(screen.getByRole('tab', { name: 'Proveedores' }));
    await user.click(
      screen.getAllByRole('button', { name: /Nuevo proveedor/i })[0]!,
    );

    const supplierDialog = within(
      await screen.findByRole('dialog', { name: 'Nuevo proveedor' }),
    );
    await user.type(
      supplierDialog.getByLabelText(/Nombre del proveedor/i),
      'Lab Analógico Centro',
    );
    await user.click(
      supplierDialog.getByRole('checkbox', { name: 'Laboratorio' }),
    );
    await user.type(
      supplierDialog.getByLabelText(/Contacto/i),
      'lab@centro.example',
    );
    await user.type(
      supplierDialog.getByLabelText(/Sitio web de referencia/i),
      'centro.example',
    );
    await user.type(
      supplierDialog.getByLabelText(/Notas/i),
      'Revelado C-41 y venta de químicos.',
    );
    await user.click(supplierDialog.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(
        useCameraStudioStore
          .getState()
          .dataset.suppliers.some((s) => s.name === 'Lab Analógico Centro'),
      ).toBe(true);
    });
    expect(await screen.findByText('Lab Analógico Centro')).toBeTruthy();

    // 7. Navegar a Respaldo y exportar JSON completo (REQ-042, AC-045.4)
    await user.click(getSidebarNav().getByRole('button', { name: 'Respaldo' }));
    await user.click(
      screen.getByRole('button', { name: 'Exportar respaldo JSON' }),
    );

    expect(bundle1.downloads).toHaveLength(1);
    const exportedJson = bundle1.downloads[0]!.content;
    const parsedBackup = JSON.parse(exportedJson) as BackupFile;

    expect(parsedBackup.schemaVersion).toBe(2);
    expect(parsedBackup.data.suppliers).toHaveLength(1);
    expect(parsedBackup.data.suppliers[0]?.name).toBe('Lab Analógico Centro');
    expect(parsedBackup.data.suppliers[0]?.categories).toEqual(['Laboratorio']);
    expect(parsedBackup.data.kits).toHaveLength(1);
    expect(parsedBackup.data.kits[0]?.name).toBe('Calle 35mm');
    expect(parsedBackup.data.filmRolls).toHaveLength(1);
    expect(parsedBackup.data.filmRolls[0]?.code).toBe('35-2026-001');
    expect(parsedBackup.data.filmRolls[0]?.status).toBe('Revelado');
    expect(parsedBackup.data.photoSessions).toHaveLength(1);
    expect(parsedBackup.data.exposures).toHaveLength(1);
    expect(parsedBackup.data.devSessions).toHaveLength(1);
    expect(parsedBackup.data.devSessions[0]?.status).toBe('Completada');
    expect(parsedBackup.data.codeSequences.length).toBeGreaterThanOrEqual(1);

    // 8. Montar App en una nueva BD IndexedDB vacía y restaurar respaldo JSON (REQ-043)
    unmount();
    useCameraStudioStore.setState({ initialized: false, loading: false });

    const freshIdbFactory = new IDBFactory();
    const freshBundle = createTestDeps(freshIdbFactory, 'fresh-db');
    render(<App deps={freshBundle.deps} />);

    expect(
      await screen.findByRole('heading', { name: 'Sesiones fotográficas' }),
    ).toBeTruthy();
    expect(useCameraStudioStore.getState().dataset.filmRolls).toHaveLength(0);

    await user.click(getSidebarNav().getByRole('button', { name: 'Respaldo' }));
    const fileInput = screen.getByLabelText(
      'Seleccionar archivo de respaldo JSON',
    );
    fireEvent.change(fileInput, {
      target: { files: [createJsonFile(exportedJson, 'camera-studio-backup.json')] },
    });

    const restoreConfirmDialog = within(
      await screen.findByRole('dialog', {
        name: '¿Reemplazar el 100 % de los datos locales?',
      }),
    );
    await user.click(
      restoreConfirmDialog.getByRole('button', {
        name: 'Sí, reemplazar todos los datos',
      }),
    );

    expect(
      await screen.findByText('Respaldo restaurado correctamente'),
    ).toBeTruthy();

    const restoredState = useCameraStudioStore.getState().dataset;
    expect(restoredState.suppliers).toHaveLength(1);
    expect(restoredState.suppliers[0]?.name).toBe('Lab Analógico Centro');
    expect(restoredState.suppliers[0]?.categories).toEqual(['Laboratorio']);
    expect(restoredState.filmRolls).toHaveLength(1);
    expect(restoredState.filmRolls[0]?.code).toBe('35-2026-001');
    expect(restoredState.filmRolls[0]?.status).toBe('Revelado');
    expect(restoredState.photoSessions).toHaveLength(1);
    expect(restoredState.exposures).toHaveLength(1);
    expect(restoredState.devSessions).toHaveLength(1);

    // Verificar persistencia real en IndexedDB de la base fresca
    const persistedFresh = await freshBundle.repository.loadDataset();
    expect(persistedFresh.suppliers).toHaveLength(1);
    expect(persistedFresh.suppliers[0]?.name).toBe('Lab Analógico Centro');
    expect(persistedFresh.filmRolls[0]?.code).toBe('35-2026-001');

    // 9. Crear un nuevo rollo 35mm tras la restauración -> debe recibir 35-2026-002
    await user.click(
      getSidebarNav().getByRole('button', { name: 'Rollos y Placas' }),
    );
    await user.click(
      screen.getAllByRole('button', { name: /Nuevo rollo \/ placa/i })[0]!,
    );

    const rollDialog2 = within(
      await screen.findByRole('dialog', { name: 'Nuevo rollo / placa' }),
    );
    await user.selectOptions(
      rollDialog2.getByLabelText(/Película/i),
      triXStock!.id,
    );
    await user.selectOptions(
      rollDialog2.getByLabelText(/Formato/i),
      format35!.id,
    );
    await user.click(rollDialog2.getByRole('button', { name: 'Crear en Stock' }));

    await waitFor(() => {
      const rolls = useCameraStudioStore.getState().dataset.filmRolls;
      expect(rolls).toHaveLength(2);
      expect(rolls.some((r) => r.code === '35-2026-002')).toBe(true);
    });
    expect((await screen.findAllByText('35-2026-002')).length).toBeGreaterThanOrEqual(1);
  }, 20000);
});
