// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../../application/appServices';
import { useCameraStudioStore } from '../../application/store';
import {
  createBackupFile,
  serializeBackupFile,
} from '../../domain/backupValidator';
import { createSeedDataset } from '../../domain/seedData';
import type { CameraStudioDataset } from '../../domain/types';
import { BrowserFileTransferAdapter } from '../../infrastructure/browser/browserAdapters';
import { IndexedDbRepository } from '../../infrastructure/db/indexedDbRepository';
import { BackupView } from './BackupView';

const FIXED_NOW_ISO = '2026-12-28T20:10:22.000Z';

function createTestDeps(dbName: string): {
  deps: AppDependencies;
  downloadJson: ReturnType<typeof vi.fn<(filename: string, content: string) => void>>;
} {
  let idCounter = 1;
  const downloadJson = vi.fn<(filename: string, content: string) => void>();

  const deps: AppDependencies = {
    repository: new IndexedDbRepository({
      dbName,
      idbFactory: new IDBFactory(),
    }),
    clock: {
      nowMs: () => Date.parse(FIXED_NOW_ISO),
      nowIso: () => FIXED_NOW_ISO,
      currentLocalYear: () => 2026,
    },
    idGenerator: {
      generateId: () => `test-id-${idCounter++}`,
    },
    audioAlert: {
      playAgitationStart: vi.fn(),
      playAgitationEnd: vi.fn(),
      playStepComplete: vi.fn(),
      vibrate: vi.fn(),
      setMuted: vi.fn(),
      isMuted: () => false,
    },
    fileTransfer: {
      downloadJson,
      readTextFile: (file: File) =>
        new BrowserFileTransferAdapter().readTextFile(file),
    },
    wakeLock: {
      acquire: async () => undefined,
      release: async () => undefined,
    },
  };

  return { deps, downloadJson };
}

function buildValidBackupJson(customManufacturerName: string): string {
  const baseDataset = createSeedDataset(FIXED_NOW_ISO);
  const modifiedDataset: CameraStudioDataset = {
    ...baseDataset,
    filmManufacturers: [
      ...baseDataset.filmManufacturers,
      {
        id: 'mfg-backup-extra',
        name: customManufacturerName,
        countryOrNotes: 'Japón',
        status: 'Activo',
        createdAt: FIXED_NOW_ISO,
        updatedAt: FIXED_NOW_ISO,
      },
    ],
    suppliers: [
      {
        id: 'sup-backup-active',
        name: 'Foto Regis',
        categories: ['Equipo', 'Laboratorio'],
        contactInfo: 'contacto@example.com',
        address: 'Centro',
        website: 'https://example.com',
        notes: 'Proveedor activo de respaldo',
        status: 'Activo',
        createdAt: FIXED_NOW_ISO,
        updatedAt: FIXED_NOW_ISO,
      },
      {
        id: 'sup-backup-archived',
        name: 'Lab Archivo',
        categories: ['Laboratorio'],
        contactInfo: '',
        address: '',
        website: '',
        notes: 'Proveedor archivado',
        status: 'Archivado',
        createdAt: FIXED_NOW_ISO,
        updatedAt: FIXED_NOW_ISO,
      },
    ],
  };

  return serializeBackupFile(createBackupFile(modifiedDataset, FIXED_NOW_ISO));
}

function buildLegacyV1BackupJson(): string {
  const baseDataset = createSeedDataset(FIXED_NOW_ISO);
  const { suppliers: _omitted, ...v1Data } = baseDataset;
  return JSON.stringify({
    appName: 'Camera Studio',
    schemaVersion: 1,
    exportedAt: FIXED_NOW_ISO,
    data: v1Data,
  });
}

afterEach(() => {
  cleanup();
});

describe('BackupView', () => {
  it('exporta el respaldo JSON v2 incluyendo proveedores mediante fileTransfer.downloadJson (AC-042.1, AC-045.4)', async () => {
    const user = userEvent.setup();
    const { deps, downloadJson } = createTestDeps('backup-view-export-test');
    const baseDataset = createSeedDataset(FIXED_NOW_ISO);
    await deps.repository.replaceAllData({
      ...baseDataset,
      suppliers: [
        {
          id: 'sup-export-1',
          name: 'Tienda Analógica',
          categories: ['Película'],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
          status: 'Activo',
          createdAt: FIXED_NOW_ISO,
          updatedAt: FIXED_NOW_ISO,
        },
        {
          id: 'sup-export-2',
          name: 'Taller Vintage',
          categories: ['Servicio / Reparación'],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
          status: 'Archivado',
          createdAt: FIXED_NOW_ISO,
          updatedAt: FIXED_NOW_ISO,
        },
      ],
    }, FIXED_NOW_ISO);
    await useCameraStudioStore.getState().initialize(deps);

    render(<BackupView />);

    const localSuppliersLabel = screen.getByText('Proveedores');
    expect(localSuppliersLabel.nextElementSibling?.textContent).toBe('2');

    await user.click(
      screen.getByRole('button', { name: /Exportar respaldo JSON/i }),
    );

    expect(downloadJson).toHaveBeenCalledTimes(1);
    const [filename, content] = downloadJson.mock.calls[0] ?? [];
    expect(filename).toBe('camera-studio-backup-2026-12-28.json');
    expect(typeof content).toBe('string');
    const parsed = JSON.parse(content as string) as {
      appName: string;
      schemaVersion: number;
      data: { suppliers: unknown[] };
    };
    expect(parsed.appName).toBe('Camera Studio');
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.data.suppliers).toHaveLength(2);

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('camera-studio-backup-2026-12-28.json');
    expect(status.textContent).toContain('2026-12-28 20:10:22 UTC');
  });

  it('muestra resumen cuantitativo y diálogo de confirmación; cancelar preserva datos locales (AC-043.2)', async () => {
    const user = userEvent.setup();
    const { deps } = createTestDeps('backup-view-cancel-test');
    await useCameraStudioStore.getState().initialize(deps);

    const originalManufacturerCount =
      useCameraStudioStore.getState().dataset.filmManufacturers.length;

    render(<BackupView />);

    const validJson = buildValidBackupJson('Fabricante Respaldo Cancelado');
    const file = new File([validJson], 'respaldo-valido.json', {
      type: 'application/json',
    });

    const input = screen.getByLabelText(
      /Seleccionar archivo de respaldo JSON/i,
    );
    await user.upload(input, file);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Reemplazar el 100 % de los datos locales');
    expect(dialog.textContent).toContain('v2');
    expect(dialog.textContent).toContain('respaldo-valido.json');
    const dialogSuppliersLabel = within(dialog).getByText('Proveedores');
    expect(dialogSuppliersLabel.nextElementSibling?.textContent).toBe('2');

    await user.click(
      within(dialog).getByRole('button', { name: /Cancelar y conservar datos/i }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    const currentManufacturers =
      useCameraStudioStore.getState().dataset.filmManufacturers;
    expect(currentManufacturers).toHaveLength(originalManufacturerCount);
    expect(
      currentManufacturers.some(
        (m) => m.name === 'Fabricante Respaldo Cancelado',
      ),
    ).toBe(false);
  });

  it('reemplaza atómicamente los datos locales al confirmar un respaldo válido (AC-043.1)', async () => {
    const user = userEvent.setup();
    const { deps } = createTestDeps('backup-view-restore-test');
    await useCameraStudioStore.getState().initialize(deps);

    render(<BackupView />);

    const validJson = buildValidBackupJson('Fabricante Restaurado OK');
    const file = new File([validJson], 'mi-respaldo.json', {
      type: 'application/json',
    });

    const input = screen.getByLabelText(
      /Seleccionar archivo de respaldo JSON/i,
    );
    await user.upload(input, file);

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(/Fabricantes de película/i),
    ).toBeTruthy();
    expect(within(dialog).getByText('Proveedores')).toBeTruthy();

    await user.click(
      within(dialog).getByRole('button', {
        name: /Sí, reemplazar todos los datos/i,
      }),
    );

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Respaldo restaurado correctamente');
    expect(status.textContent).toContain('mi-respaldo.json');

    const currentManufacturers =
      useCameraStudioStore.getState().dataset.filmManufacturers;
    expect(
      currentManufacturers.some((m) => m.name === 'Fabricante Restaurado OK'),
    ).toBe(true);
    expect(useCameraStudioStore.getState().dataset.suppliers).toHaveLength(2);

    const persistedDataset = await deps.repository.loadDataset();
    expect(
      persistedDataset.filmManufacturers.some(
        (m) => m.name === 'Fabricante Restaurado OK',
      ),
    ).toBe(true);
    expect(persistedDataset.suppliers).toHaveLength(2);
  });

  it('valida y restaura de forma retrocompatible un respaldo v1 sin suppliers normalizándolo a [] (AC-045.4)', async () => {
    const user = userEvent.setup();
    const { deps } = createTestDeps('backup-view-v1-compat-test');
    const baseDataset = createSeedDataset(FIXED_NOW_ISO);
    await deps.repository.replaceAllData({
      ...baseDataset,
      suppliers: [
        {
          id: 'sup-local-before-v1',
          name: 'Proveedor Local Previo',
          categories: ['Laboratorio'],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
          status: 'Activo',
          createdAt: FIXED_NOW_ISO,
          updatedAt: FIXED_NOW_ISO,
        },
      ],
    }, FIXED_NOW_ISO);
    await useCameraStudioStore.getState().initialize(deps);
    expect(useCameraStudioStore.getState().dataset.suppliers).toHaveLength(1);

    render(<BackupView />);

    const v1Json = buildLegacyV1BackupJson();
    const file = new File([v1Json], 'respaldo-v1.json', {
      type: 'application/json',
    });

    const input = screen.getByLabelText(
      /Seleccionar archivo de respaldo JSON/i,
    );
    await user.upload(input, file);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('v1');
    const dialogSuppliersLabel = within(dialog).getByText('Proveedores');
    expect(dialogSuppliersLabel.nextElementSibling?.textContent).toBe('0');

    await user.click(
      within(dialog).getByRole('button', {
        name: /Sí, reemplazar todos los datos/i,
      }),
    );

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Respaldo restaurado correctamente');
    expect(status.textContent).toContain('respaldo-v1.json');

    expect(useCameraStudioStore.getState().dataset.suppliers).toEqual([]);
    const persistedDataset = await deps.repository.loadDataset();
    expect(persistedDataset.suppliers).toEqual([]);
  });

  it('muestra la lista de errores y deja intactos los datos locales ante un JSON corrupto o inválido (AC-044.1)', async () => {
    const user = userEvent.setup();
    const { deps } = createTestDeps('backup-view-invalid-test');
    await useCameraStudioStore.getState().initialize(deps);

    const initialCount =
      useCameraStudioStore.getState().dataset.filmManufacturers.length;

    render(<BackupView />);

    const corruptFile = new File(['{ json invalido'], 'corrupto.json', {
      type: 'application/json',
    });

    const input = screen.getByLabelText(
      /Seleccionar archivo de respaldo JSON/i,
    );
    await user.upload(input, corruptFile);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('corrupto.json');
    expect(alert.textContent).toContain('NO fueron modificados');

    expect(screen.getByText(/Errores detectados/i)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    const currentCount =
      useCameraStudioStore.getState().dataset.filmManufacturers.length;
    expect(currentCount).toBe(initialCount);
  });
});
