import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DuplicateNameError,
  EntityNotFoundError,
  ValidationError,
} from '../domain/errors';
import { createEmptyDataset } from '../domain/seedData';
import type {
  AnalogFormatCategory,
  CameraStudioDataset,
  SupplierCategory,
} from '../domain/types';
import { IndexedDbRepository } from '../infrastructure/db/indexedDbRepository';
import type { AppDependencies } from './appServices';
import {
  saveAccessoryType,
  saveDevFormula,
  saveDevProcess,
  saveFilmManufacturer,
  saveFilmStock,
  saveLensMount,
  saveNegativeFormat,
  saveSupplier,
  toggleMasterCatalogStatus,
} from './catalogUseCases';

interface TestHarness {
  readonly deps: AppDependencies;
  readonly repo: IndexedDbRepository;
  readonly advanceTime: (iso: string) => void;
}

function createTestHarness(dbName: string): TestHarness {
  let currentIso = '2026-12-29T10:00:00.000Z';
  let currentMs = Date.parse(currentIso);
  let seq = 0;

  const repo = new IndexedDbRepository({
    dbName,
    idbFactory: new IDBFactory(),
  });

  const deps: AppDependencies = {
    repository: repo,
    clock: {
      nowMs: () => currentMs,
      nowIso: () => currentIso,
      currentLocalYear: () => 2026,
    },
    idGenerator: {
      generateId: () => {
        seq += 1;
        return `id-${seq}`;
      },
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
      readTextFile: vi.fn(),
    },
    wakeLock: {
      acquire: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
    },
  };

  return {
    deps,
    repo,
    advanceTime: (iso: string) => {
      currentIso = iso;
      currentMs = Date.parse(iso);
    },
  };
}

describe('catalogUseCases', () => {
  const reposToClose: IndexedDbRepository[] = [];

  function makeHarness(name: string): TestHarness {
    const harness = createTestHarness(`camera-studio-catalog-${name}-${Math.random()}`);
    reposToClose.push(harness.repo);
    return harness;
  }

  afterEach(() => {
    while (reposToClose.length > 0) {
      reposToClose.pop()?.close();
    }
  });

  it('crea y actualiza los 7 catálogos maestros persistiendo en IndexedDB (AC-002.1, AC-004.1, AC-005.1)', async () => {
    const { deps, repo, advanceTime } = makeHarness('crud-all-7');
    let ds: CameraStudioDataset = createEmptyDataset();
    await repo.replaceAllData(ds, deps.clock.nowIso());

    // 1. NegativeFormat
    const fmtCreated = await saveNegativeFormat(ds, deps, {
      name: '35mm Full Frame',
      category: '35mm',
      codePrefix: '35',
      dimensions: '24x36 mm',
      standardCapacity: 36,
    });
    expect(fmtCreated.record.id).toBe('id-1');
    expect(ds.negativeFormats).toHaveLength(0);
    ds = fmtCreated.dataset;

    advanceTime('2026-12-29T10:05:00.000Z');
    const fmtUpdated = await saveNegativeFormat(
      ds,
      deps,
      {
        name: '35mm Full Frame (24×36)',
        category: '35mm',
        codePrefix: '35',
        dimensions: '24×36 mm',
        standardCapacity: 36,
      },
      fmtCreated.record.id,
    );
    expect(fmtUpdated.record.updatedAt).toBe('2026-12-29T10:05:00.000Z');
    ds = fmtUpdated.dataset;

    // 2. LensMount
    const mountCreated = await saveLensMount(ds, deps, {
      name: 'Nikon F',
      notesOrDescription: 'Bayoneta clásica',
    });
    ds = mountCreated.dataset;
    const mountUpdated = await saveLensMount(
      ds,
      deps,
      {
        name: 'Nikon F',
        notesOrDescription: 'Bayoneta F actualizada',
      },
      mountCreated.record.id,
    );
    ds = mountUpdated.dataset;

    // 3. AccessoryType
    const accTypeCreated = await saveAccessoryType(ds, deps, {
      name: 'Filtro',
      notesOrDescription: 'Filtros ópticos',
    });
    ds = accTypeCreated.dataset;
    const accTypeUpdated = await saveAccessoryType(
      ds,
      deps,
      {
        name: 'Filtros',
        notesOrDescription: 'Filtros roscados y cuadrados',
      },
      accTypeCreated.record.id,
    );
    ds = accTypeUpdated.dataset;

    // 4. FilmManufacturer
    const mfgCreated = await saveFilmManufacturer(ds, deps, {
      name: 'Kodak',
      notesOrDescription: 'EE. UU.',
    });
    ds = mfgCreated.dataset;
    const mfgUpdated = await saveFilmManufacturer(
      ds,
      deps,
      {
        name: 'Kodak Alaris',
        notesOrDescription: 'EE. UU. / Reino Unido',
      },
      mfgCreated.record.id,
    );
    ds = mfgUpdated.dataset;

    // 5. DevProcess
    const procCreated = await saveDevProcess(ds, deps, {
      name: 'B&N',
      notesOrDescription: 'Blanco y negro',
    });
    ds = procCreated.dataset;
    const procUpdated = await saveDevProcess(
      ds,
      deps,
      {
        name: 'B&N',
        notesOrDescription: 'Proceso blanco y negro estándar',
      },
      procCreated.record.id,
    );
    ds = procUpdated.dataset;

    // 6. FilmStock
    const stockCreated = await saveFilmStock(ds, deps, {
      name: 'Tri-X 400',
      manufacturerId: mfgUpdated.record.id,
      nominalIso: 400,
      recommendedProcessId: procUpdated.record.id,
      availableCategories: ['35mm', 'Formato Medio 120'],
      notes: 'Clásica',
    });
    ds = stockCreated.dataset;
    const stockUpdated = await saveFilmStock(
      ds,
      deps,
      {
        name: 'Tri-X 400',
        manufacturerId: mfgUpdated.record.id,
        nominalIso: 400,
        recommendedProcessId: procUpdated.record.id,
        availableCategories: ['35mm', 'Formato Medio 120', 'Gran Formato'],
        notes: 'Clásica de grano marcado',
      },
      stockCreated.record.id,
    );
    ds = stockUpdated.dataset;

    // 7. DevFormula (genera IDs para pasos sin id explícito)
    const formulaCreated = await saveDevFormula(ds, deps, {
      name: 'D-76 1+1',
      processId: procUpdated.record.id,
      preparationNotes: 'Mezclar 1 parte D-76 + 1 parte agua',
      baseDilution: '1+1',
      targetTempC: 20,
      steps: [
        {
          name: 'Revelador',
          durationSeconds: 585,
          agitationNotes: 'Inicial 30s, luego 10s cada minuto',
          agitationConfig: {
            initialSeconds: 30,
            intervalSeconds: 60,
            durationSeconds: 10,
          },
        },
        {
          id: 'custom-step-id',
          name: 'Fijador',
          durationSeconds: 300,
          agitationNotes: 'Constante',
          agitationConfig: null,
        },
      ],
    });
    expect(formulaCreated.record.steps[0]?.id).toMatch(/^id-\d+$/);
    expect(formulaCreated.record.steps[1]?.id).toBe('custom-step-id');
    ds = formulaCreated.dataset;

    const formulaUpdated = await saveDevFormula(
      ds,
      deps,
      {
        name: 'D-76 1+1',
        processId: procUpdated.record.id,
        preparationNotes: 'Actualizado',
        baseDilution: '1+1',
        targetTempC: 20,
        steps: [
          {
            id: formulaCreated.record.steps[0]!.id,
            name: 'Revelador',
            durationSeconds: 600,
            agitationNotes: 'Inicial 30s',
            agitationConfig: {
              initialSeconds: 30,
              intervalSeconds: 60,
              durationSeconds: 10,
            },
          },
        ],
      },
      formulaCreated.record.id,
    );
    ds = formulaUpdated.dataset;

    const persisted = await repo.loadDataset();
    expect(persisted.negativeFormats).toHaveLength(1);
    expect(persisted.negativeFormats[0]?.name).toBe('35mm Full Frame (24×36)');
    expect(persisted.lensMounts[0]?.notes).toBe('Bayoneta F actualizada');
    expect(persisted.accessoryTypes[0]?.name).toBe('Filtros');
    expect(persisted.filmManufacturers[0]?.name).toBe('Kodak Alaris');
    expect(persisted.devProcesses[0]?.description).toBe(
      'Proceso blanco y negro estándar',
    );
    expect(persisted.filmStocks[0]?.availableCategories).toEqual([
      '35mm',
      'Formato Medio 120',
      'Gran Formato',
    ]);
    expect(persisted.devFormulas[0]?.steps).toHaveLength(1);
    expect(persisted.devFormulas[0]?.steps[0]?.durationSeconds).toBe(600);
  });

  it('permite actualizar el codePrefix de un formato analógico (AC-002.2)', async () => {
    const { deps, repo } = makeHarness('update-prefix');
    let ds = createEmptyDataset();

    const created = await saveNegativeFormat(ds, deps, {
      name: 'Gran Formato 4×5',
      category: 'Gran Formato',
      codePrefix: '4x5',
      dimensions: '4×5"',
      standardCapacity: 1,
    });
    expect(created.record.codePrefix).toBe('4X5');
    ds = created.dataset;

    const updated = await saveNegativeFormat(
      ds,
      deps,
      {
        name: 'Gran Formato 4×5',
        category: 'Gran Formato',
        codePrefix: 'gf45',
        dimensions: '4×5"',
        standardCapacity: 1,
      },
      created.record.id,
    );
    expect(updated.record.codePrefix).toBe('GF45');

    const persisted = await repo.loadDataset();
    expect(persisted.negativeFormats[0]?.codePrefix).toBe('GF45');
  });

  it('rechaza nombres duplicados activos sin modificar IndexedDB (AC-003.1)', async () => {
    const { deps, repo } = makeHarness('duplicate-name');
    const created = await saveLensMount(createEmptyDataset(), deps, {
      name: 'Leica M',
      notesOrDescription: 'Bayoneta M',
    });

    await expect(
      saveLensMount(created.dataset, deps, {
        name: 'leica m',
        notesOrDescription: 'Duplicada',
      }),
    ).rejects.toBeInstanceOf(DuplicateNameError);

    const persisted = await repo.loadDataset();
    expect(persisted.lensMounts).toHaveLength(1);
    expect(persisted.lensMounts[0]?.name).toBe('Leica M');
  });

  it('rechaza tipos de película y fórmulas inválidas sin tocar IndexedDB (AC-004.2, AC-005.2)', async () => {
    const { deps, repo } = makeHarness('invalid-stock-formula');
    let ds = createEmptyDataset();

    const mfg = await saveFilmManufacturer(ds, deps, {
      name: 'Ilford',
      notesOrDescription: 'UK',
    });
    ds = mfg.dataset;
    const proc = await saveDevProcess(ds, deps, {
      name: 'B&N',
      notesOrDescription: '',
    });
    ds = proc.dataset;

    await expect(
      saveFilmStock(ds, deps, {
        name: 'HP5 Plus',
        manufacturerId: mfg.record.id,
        nominalIso: 0,
        recommendedProcessId: proc.record.id,
        availableCategories: ['35mm'],
        notes: '',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      saveFilmStock(ds, deps, {
        name: 'Digital Film',
        manufacturerId: mfg.record.id,
        nominalIso: 400,
        recommendedProcessId: proc.record.id,
        availableCategories: ['Digital' as unknown as AnalogFormatCategory],
        notes: '',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      saveDevFormula(ds, deps, {
        name: 'Fórmula sin pasos',
        processId: proc.record.id,
        preparationNotes: '',
        baseDilution: 'Stock',
        targetTempC: 20,
        steps: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      saveDevFormula(ds, deps, {
        name: 'Fórmula duración inválida',
        processId: proc.record.id,
        preparationNotes: '',
        baseDilution: 'Stock',
        targetTempC: 20,
        steps: [
          {
            name: 'Revelador',
            durationSeconds: 0,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const persisted = await repo.loadDataset();
    expect(persisted.filmStocks).toHaveLength(0);
    expect(persisted.devFormulas).toHaveLength(0);
  });

  it('archiva, reactiva y bloquea reactivación si existe otro activo con el mismo nombre (AC-006.1, AC-006.2)', async () => {
    const { deps, repo, advanceTime } = makeHarness('archive-reactivate');
    let ds = createEmptyDataset();

    const first = await saveFilmManufacturer(ds, deps, {
      name: 'Foma',
      notesOrDescription: 'Chequia',
    });
    ds = first.dataset;

    advanceTime('2026-12-29T10:10:00.000Z');
    const archived = await toggleMasterCatalogStatus(
      ds,
      deps,
      'filmManufacturers',
      first.record.id,
      'Archivado',
    );
    expect(archived.record.status).toBe('Archivado');
    expect(archived.record.updatedAt).toBe('2026-12-29T10:10:00.000Z');
    ds = archived.dataset;

    // Permite reactivar cuando no hay conflicto
    advanceTime('2026-12-29T10:15:00.000Z');
    const reactivated = await toggleMasterCatalogStatus(
      ds,
      deps,
      'filmManufacturers',
      first.record.id,
      'Activo',
    );
    expect(reactivated.record.status).toBe('Activo');
    ds = reactivated.dataset;

    // Archivar de nuevo y crear un nuevo registro activo con el mismo nombre (otra capitalización)
    advanceTime('2026-12-29T10:20:00.000Z');
    ds = (
      await toggleMasterCatalogStatus(
        ds,
        deps,
        'filmManufacturers',
        first.record.id,
        'Archivado',
      )
    ).dataset;

    advanceTime('2026-12-29T10:25:00.000Z');
    ds = (
      await saveFilmManufacturer(ds, deps, {
        name: 'foma',
        notesOrDescription: 'Nuevo registro activo',
      })
    ).dataset;

    await expect(
      toggleMasterCatalogStatus(
        ds,
        deps,
        'filmManufacturers',
        first.record.id,
        'Activo',
      ),
    ).rejects.toBeInstanceOf(DuplicateNameError);

    const persisted = await repo.loadDataset();
    expect(persisted.filmManufacturers).toHaveLength(2);
    expect(
      persisted.filmManufacturers.find((m) => m.id === first.record.id)?.status,
    ).toBe('Archivado');
  });

  it('lanza EntityNotFoundError cuando el ID solicitado no existe', async () => {
    const { deps } = makeHarness('not-found');
    const ds = createEmptyDataset();

    await expect(
      saveNegativeFormat(
        ds,
        deps,
        {
          name: 'Inexistente',
          category: '35mm',
          codePrefix: '35',
          dimensions: '24×36 mm',
          standardCapacity: 36,
        },
        'missing-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      toggleMasterCatalogStatus(ds, deps, 'lensMounts', 'missing-id', 'Archivado'),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });

  it('crea y actualiza proveedores persistiendo en IndexedDB (AC-045.1, AC-045.2)', async () => {
    const { deps, repo, advanceTime } = makeHarness('suppliers-crud');
    let ds = createEmptyDataset();
    await repo.replaceAllData(ds, deps.clock.nowIso());

    const created = await saveSupplier(ds, deps, {
      name: '  Foto Analógica MX  ',
      categories: ['Película', 'Laboratorio', 'Película'],
      contactInfo: 'hola@fotoanalogica.example',
      address: 'Av. Reforma 123',
      website: 'https://fotoanalogica.example',
      notes: 'Envíos rápidos',
    });
    expect(created.record.id).toBe('id-1');
    expect(created.record.name).toBe('Foto Analógica MX');
    expect(created.record.categories).toEqual(['Película', 'Laboratorio']);
    expect(created.record.status).toBe('Activo');
    expect(ds.suppliers).toHaveLength(0);
    ds = created.dataset;

    advanceTime('2026-12-29T10:30:00.000Z');
    const updated = await saveSupplier(
      ds,
      deps,
      {
        name: 'Foto Analógica MX',
        categories: ['Película', 'Química', 'Servicio / Reparación'],
        contactInfo: '+52 55 0000 0000',
        address: 'Calle Juárez 45',
        website: 'https://fotoanalogica.example/tienda',
        notes: 'También vende química B&N',
      },
      created.record.id,
    );
    expect(updated.record.createdAt).toBe('2026-12-29T10:00:00.000Z');
    expect(updated.record.updatedAt).toBe('2026-12-29T10:30:00.000Z');
    expect(updated.record.categories).toEqual([
      'Película',
      'Química',
      'Servicio / Reparación',
    ]);

    const persisted = await repo.loadDataset();
    expect(persisted.suppliers).toHaveLength(1);
    expect(persisted.suppliers[0]?.contactInfo).toBe('+52 55 0000 0000');
    expect(persisted.suppliers[0]?.address).toBe('Calle Juárez 45');
  });

  it('rechaza proveedor duplicado activo, nombre vacío y categoría inválida sin modificar IndexedDB (AC-045.2)', async () => {
    const { deps, repo } = makeHarness('suppliers-validation');
    const created = await saveSupplier(createEmptyDataset(), deps, {
      name: 'Lab Central',
      categories: ['Laboratorio'],
      contactInfo: '',
      address: '',
      website: '',
      notes: '',
    });

    await expect(
      saveSupplier(created.dataset, deps, {
        name: '  lab central  ',
        categories: ['Equipo'],
        contactInfo: '',
        address: '',
        website: '',
        notes: '',
      }),
    ).rejects.toBeInstanceOf(DuplicateNameError);

    await expect(
      saveSupplier(created.dataset, deps, {
        name: '   ',
        categories: ['Otro'],
        contactInfo: '',
        address: '',
        website: '',
        notes: '',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      saveSupplier(created.dataset, deps, {
        name: 'Proveedor Inválido',
        categories: ['Mayorista' as unknown as SupplierCategory],
        contactInfo: '',
        address: '',
        website: '',
        notes: '',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const persisted = await repo.loadDataset();
    expect(persisted.suppliers).toHaveLength(1);
    expect(persisted.suppliers[0]?.name).toBe('Lab Central');
  });

  it('archiva, reactiva y bloquea reactivación de proveedor cuando existe otro activo con el mismo nombre (AC-045.2, AC-045.3)', async () => {
    const { deps, repo, advanceTime } = makeHarness('suppliers-archive-reactivate');
    let ds = createEmptyDataset();

    const first = await saveSupplier(ds, deps, {
      name: 'Taller Óptico',
      categories: ['Servicio / Reparación'],
      contactInfo: '',
      address: '',
      website: '',
      notes: 'Mantenimiento',
    });
    ds = first.dataset;

    advanceTime('2026-12-29T11:00:00.000Z');
    const archived = await toggleMasterCatalogStatus(
      ds,
      deps,
      'suppliers',
      first.record.id,
      'Archivado',
    );
    expect(archived.record.status).toBe('Archivado');
    expect(archived.record.updatedAt).toBe('2026-12-29T11:00:00.000Z');
    ds = archived.dataset;

    advanceTime('2026-12-29T11:05:00.000Z');
    const reactivated = await toggleMasterCatalogStatus(
      ds,
      deps,
      'suppliers',
      first.record.id,
      'Activo',
    );
    expect(reactivated.record.status).toBe('Activo');
    ds = reactivated.dataset;

    advanceTime('2026-12-29T11:10:00.000Z');
    ds = (
      await toggleMasterCatalogStatus(
        ds,
        deps,
        'suppliers',
        first.record.id,
        'Archivado',
      )
    ).dataset;

    advanceTime('2026-12-29T11:15:00.000Z');
    ds = (
      await saveSupplier(ds, deps, {
        name: 'taller óptico',
        categories: ['Equipo'],
        contactInfo: '',
        address: '',
        website: '',
        notes: 'Nuevo activo',
      })
    ).dataset;

    await expect(
      toggleMasterCatalogStatus(ds, deps, 'suppliers', first.record.id, 'Activo'),
    ).rejects.toBeInstanceOf(DuplicateNameError);

    const persisted = await repo.loadDataset();
    expect(persisted.suppliers).toHaveLength(2);
    expect(persisted.suppliers.find((s) => s.id === first.record.id)?.status).toBe(
      'Archivado',
    );
  });

  it('lanza EntityNotFoundError cuando el proveedor solicitado no existe', async () => {
    const { deps } = makeHarness('suppliers-not-found');
    const ds = createEmptyDataset();

    await expect(
      saveSupplier(
        ds,
        deps,
        {
          name: 'Inexistente',
          categories: [],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
        },
        'missing-supplier-id',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      toggleMasterCatalogStatus(
        ds,
        deps,
        'suppliers',
        'missing-supplier-id',
        'Archivado',
      ),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });
});
