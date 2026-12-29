// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../../application/appServices';
import { useCameraStudioStore } from '../../application/store';
import { createSeedDataset } from '../../domain/seedData';
import type { Supplier } from '../../domain/types';
import { BrowserFileTransferAdapter } from '../../infrastructure/browser/browserAdapters';
import { IndexedDbRepository } from '../../infrastructure/db/indexedDbRepository';
import { CatalogsView } from './CatalogsView';

const FIXED_NOW_ISO = '2026-12-29T06:00:00.000Z';

function createTestDeps(dbName: string): AppDependencies {
  let idCounter = 1;
  return {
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
      generateId: () => `sup-test-${idCounter++}`,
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
      downloadJson: vi.fn(),
      readTextFile: (file: File) =>
        new BrowserFileTransferAdapter().readTextFile(file),
    },
    wakeLock: {
      acquire: async () => undefined,
      release: async () => undefined,
    },
  };
}

async function seedWithSuppliers(
  deps: AppDependencies,
  suppliers: readonly Supplier[],
): Promise<void> {
  const baseDataset = createSeedDataset(FIXED_NOW_ISO);
  await deps.repository.replaceAllData(
    {
      ...baseDataset,
      suppliers,
    },
    FIXED_NOW_ISO,
  );
  await useCameraStudioStore.getState().initialize(deps);
}

afterEach(() => {
  cleanup();
});

/**
 * Pruebas de integración de componente para la pestaña Proveedores en CatalogsView.
 * @see REQ-045 (AC-045.1, AC-045.2, AC-045.3)
 */
describe('CatalogsView — Pestaña Proveedores', () => {
  it('crea, edita, filtra por texto/categoría y persiste proveedores en IndexedDB (AC-045.1)', async () => {
    const user = userEvent.setup();
    const deps = createTestDeps('catalogs-view-suppliers-crud');
    await useCameraStudioStore.getState().initialize(deps);

    render(<CatalogsView />);

    await user.click(screen.getByRole('tab', { name: 'Proveedores' }));
    const newButtons = screen.getAllByRole('button', { name: /Nuevo proveedor/i });
    await user.click(newButtons[0]!);

    const createDialog = await screen.findByRole('dialog');
    await user.type(
      within(createDialog).getByLabelText(/Nombre del proveedor/i),
      'Foto Regis',
    );
    await user.click(within(createDialog).getByLabelText('Equipo'));
    await user.click(within(createDialog).getByLabelText('Película'));
    await user.type(
      within(createDialog).getByLabelText(/^Contacto$/i),
      'ventas@ejemplo.test',
    );
    await user.type(
      within(createDialog).getByLabelText(/^Dirección$/i),
      'CDMX',
    );
    await user.type(
      within(createDialog).getByLabelText(/Sitio web de referencia/i),
      'fotoregis.example',
    );
    await user.type(
      within(createDialog).getByLabelText(/^Notas$/i),
      'Entrega local',
    );

    await user.click(within(createDialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(screen.getByText('Foto Regis')).toBeTruthy();
    expect(screen.getByText(/ventas@ejemplo\.test/)).toBeTruthy();
    expect(screen.getByText(/CDMX/)).toBeTruthy();
    expect(screen.getByText(/fotoregis\.example/)).toBeTruthy();
    expect(screen.getByText('Entrega local')).toBeTruthy();

    const storedAfterCreate = useCameraStudioStore.getState().dataset.suppliers;
    expect(storedAfterCreate).toHaveLength(1);
    expect(storedAfterCreate[0]).toMatchObject({
      name: 'Foto Regis',
      categories: ['Equipo', 'Película'],
      contactInfo: 'ventas@ejemplo.test',
      address: 'CDMX',
      website: 'fotoregis.example',
      notes: 'Entrega local',
      status: 'Activo',
    });

    // Edición posterior del proveedor
    await user.click(screen.getByRole('button', { name: /Editar/i }));
    const editDialog = await screen.findByRole('dialog');
    const notesInput = within(editDialog).getByLabelText(/^Notas$/i);
    await user.clear(notesInput);
    await user.type(notesInput, 'Entrega local y envíos');
    await user.click(within(editDialog).getByLabelText('Laboratorio'));
    await user.click(within(editDialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getByText('Entrega local y envíos')).toBeTruthy();

    // Segundo proveedor para verificar filtros de texto y categoría
    await user.click(screen.getByRole('button', { name: /Nuevo proveedor/i }));
    const secondDialog = await screen.findByRole('dialog');
    await user.type(
      within(secondDialog).getByLabelText(/Nombre del proveedor/i),
      'Taller Óptico Sur',
    );
    await user.click(
      within(secondDialog).getByLabelText('Servicio / Reparación'),
    );
    await user.click(within(secondDialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(screen.getByText('Foto Regis')).toBeTruthy();
    expect(screen.getByText('Taller Óptico Sur')).toBeTruthy();

    // Filtro por texto
    const searchInput = screen.getByLabelText(/Buscar en Proveedores/i);
    await user.type(searchInput, 'óptico');
    expect(screen.queryByText('Foto Regis')).toBeNull();
    expect(screen.getByText('Taller Óptico Sur')).toBeTruthy();
    await user.clear(searchInput);

    // Filtro por categoría
    const categorySelect = screen.getByLabelText(
      /Filtrar proveedores por categoría/i,
    );
    await user.selectOptions(categorySelect, 'Película');
    expect(screen.getByText('Foto Regis')).toBeTruthy();
    expect(screen.queryByText('Taller Óptico Sur')).toBeNull();
    await user.selectOptions(categorySelect, 'Todas');

    // Simular recarga re-hidratando el store desde IndexedDB
    await useCameraStudioStore.getState().initialize(deps);
    const reloadedSuppliers = useCameraStudioStore.getState().dataset.suppliers;
    expect(reloadedSuppliers).toHaveLength(2);
    const reloadedRegis = reloadedSuppliers.find((s) => s.name === 'Foto Regis');
    expect(reloadedRegis).toMatchObject({
      categories: ['Equipo', 'Película', 'Laboratorio'],
      notes: 'Entrega local y envíos',
      status: 'Activo',
    });

    const persistedDataset = await deps.repository.loadDataset();
    expect(persistedDataset.suppliers).toHaveLength(2);
  }, 15_000);

  it('rechaza nombre vacío y duplicado activo insensible a mayúsculas manteniendo el modal abierto (AC-045.2)', async () => {
    const user = userEvent.setup();
    const deps = createTestDeps('catalogs-view-suppliers-validation');
    await seedWithSuppliers(deps, [
      {
        id: 'sup-existing-1',
        name: 'Foto Regis',
        categories: ['Equipo'],
        contactInfo: 'ventas@ejemplo.test',
        address: 'CDMX',
        website: 'fotoregis.example',
        notes: 'Registro original intacto',
        status: 'Activo',
        createdAt: FIXED_NOW_ISO,
        updatedAt: FIXED_NOW_ISO,
      },
    ]);

    render(<CatalogsView />);
    await user.click(screen.getByRole('tab', { name: 'Proveedores' }));
    const newButtons = screen.getAllByRole('button', { name: /Nuevo proveedor/i });
    await user.click(newButtons[0]!);

    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText(/Nombre del proveedor/i);

    // Nombre vacío (solo espacios para ejercitar la validación de dominio)
    await user.type(nameInput, '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    const emptyAlert = await within(dialog).findByRole('alert');
    expect(emptyAlert.textContent).toMatch(/nombre/i);
    expect(screen.getByRole('dialog')).toBeTruthy();

    // Nombre duplicado activo insensible a mayúsculas
    await user.clear(nameInput);
    await user.type(nameInput, 'foto regis');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    const dupAlert = await within(dialog).findByRole('alert');
    expect(dupAlert.textContent).toMatch(/ya existe|duplicado|activo/i);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((nameInput as HTMLInputElement).value).toBe('foto regis');

    // Los datos previos permanecen intactos en store e IndexedDB
    const suppliers = useCameraStudioStore.getState().dataset.suppliers;
    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]?.notes).toBe('Registro original intacto');
  });

  it('archiva y reactiva un proveedor sin borrado físico ni campos monetarios (AC-045.3, INV-07, EXC-005)', async () => {
    const user = userEvent.setup();
    const deps = createTestDeps('catalogs-view-suppliers-archive');
    await seedWithSuppliers(deps, [
      {
        id: 'sup-lab-1',
        name: 'Lab Analógico Centro',
        categories: ['Laboratorio'],
        contactInfo: 'hola@lab.test',
        address: 'Centro',
        website: '',
        notes: 'Revelado C-41 y B&N',
        status: 'Activo',
        createdAt: FIXED_NOW_ISO,
        updatedAt: FIXED_NOW_ISO,
      },
    ]);

    render(<CatalogsView />);
    await user.click(screen.getByRole('tab', { name: 'Proveedores' }));

    // INV-07: no existe acción de borrado físico en la vista
    expect(screen.queryByRole('button', { name: /eliminar|borrar/i })).toBeNull();
    expect(screen.getByText('Lab Analógico Centro')).toBeTruthy();

    // EXC-005: no existen campos monetarios en el modal de proveedor
    await user.click(screen.getByRole('button', { name: /Nuevo proveedor/i }));
    const createDialog = await screen.findByRole('dialog');
    expect(
      within(createDialog).queryByLabelText(
        /precio|costo|monto|importe|gasto|moneda|valor|\$/i,
      ),
    ).toBeNull();
    await user.click(
      within(createDialog).getByRole('button', { name: 'Cancelar' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Archivar con confirmación
    await user.click(screen.getByRole('button', { name: /Archivar/i }));
    const confirmDialog = await screen.findByRole('dialog');
    expect(confirmDialog.textContent).toContain('Lab Analógico Centro');
    await user.click(
      within(confirmDialog).getByRole('button', { name: 'Archivar' }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Desaparece de Activos
    expect(screen.queryByText('Lab Analógico Centro')).toBeNull();
    expect(
      useCameraStudioStore.getState().dataset.suppliers[0]?.status,
    ).toBe('Archivado');

    // Aparece en Archivados y se puede reactivar (sin borrado físico)
    await user.click(screen.getByRole('button', { name: 'Archivados' }));
    expect(screen.getByText('Lab Analógico Centro')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /eliminar|borrar/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /Reactivar/i }));
    await waitFor(() => {
      expect(screen.queryByText('Lab Analógico Centro')).toBeNull();
    });

    // Regresa a Activos con sus datos íntegros y persiste en IndexedDB
    await user.click(screen.getByRole('button', { name: 'Activos' }));
    expect(screen.getByText('Lab Analógico Centro')).toBeTruthy();
    expect(screen.getByText('Revelado C-41 y B&N')).toBeTruthy();

    const persisted = await deps.repository.loadDataset();
    expect(persisted.suppliers[0]).toMatchObject({
      name: 'Lab Analógico Centro',
      status: 'Activo',
      notes: 'Revelado C-41 y B&N',
    });
  });
});
