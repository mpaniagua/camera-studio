import { describe, expect, it } from 'vitest';
import type {
  AccessoryType,
  DevFormula,
  DevProcess,
  FilmManufacturer,
  FilmStock,
  FormatCategory,
  AnalogFormatCategory,
  LensMount,
  NegativeFormat,
  Supplier,
  SupplierCategory,
} from './types';
import {
  DuplicateNameError,
  EntityNotFoundError,
  PhysicalDeleteForbiddenError,
  ValidationError,
} from './errors';
import {
  createAccessoryType,
  createDevFormula,
  createDevProcess,
  createFilmManufacturer,
  createFilmStock,
  createLensMount,
  createNegativeFormat,
  createSupplier,
  forbidPhysicalDelete,
  setMasterRecordStatus,
  updateAccessoryType,
  updateDevFormula,
  updateDevProcess,
  updateFilmManufacturer,
  updateFilmStock,
  updateLensMount,
  updateNegativeFormat,
  updateSupplier,
} from './catalogRules';

const NOW = '2026-12-28T12:00:00.000Z';
const LATER = '2026-12-29T12:00:00.000Z';

describe('catalogRules', () => {
  describe('NegativeFormat (REQ-002 / AC-002.1, AC-002.2)', () => {
    it('AC-002.1: creates an analog Formato Medio 120 format normalized', () => {
      const created = createNegativeFormat(
        'fmt-612',
        {
          name: '  6×12 Panorámico  ',
          category: 'Formato Medio 120',
          codePrefix: ' 120 ',
          dimensions: ' 56×112 mm ',
          standardCapacity: 6,
        },
        [],
        NOW,
      );

      expect(created).toEqual({
        id: 'fmt-612',
        name: '6×12 Panorámico',
        category: 'Formato Medio 120',
        codePrefix: '120',
        dimensions: '56×112 mm',
        standardCapacity: 6,
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      });
    });

    it('AC-002.2: allows updating codePrefix on an existing analog format without mutating original', () => {
      const original: NegativeFormat = createNegativeFormat(
        'fmt-4x5',
        {
          name: 'Gran Formato 4×5"',
          category: 'Gran Formato',
          codePrefix: '4x5',
          dimensions: '4×5"',
          standardCapacity: 1,
        },
        [],
        NOW,
      );
      expect(original.codePrefix).toBe('4X5');

      const updated = updateNegativeFormat(
        original,
        {
          name: original.name,
          category: 'Gran Formato',
          codePrefix: '45',
          dimensions: original.dimensions,
          standardCapacity: 1,
        },
        [original],
        LATER,
      );

      expect(original.codePrefix).toBe('4X5');
      expect(updated.codePrefix).toBe('45');
      expect(updated.updatedAt).toBe(LATER);
    });

    it('creates a Digital format with null codePrefix and null standardCapacity', () => {
      const digital = createNegativeFormat(
        'fmt-dig',
        {
          name: 'Digital Full Frame',
          category: 'Digital',
          codePrefix: null,
          dimensions: '24×36 mm',
          standardCapacity: null,
        },
        [],
        NOW,
      );

      expect(digital.codePrefix).toBeNull();
      expect(digital.standardCapacity).toBeNull();
    });

    it('rejects non-null codePrefix or standardCapacity on Digital format', () => {
      expect(() =>
        createNegativeFormat(
          'fmt-dig-bad1',
          {
            name: 'Digital Malo 1',
            category: 'Digital',
            codePrefix: 'DIG',
            dimensions: '',
            standardCapacity: null,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createNegativeFormat(
          'fmt-dig-bad2',
          {
            name: 'Digital Malo 2',
            category: 'Digital',
            codePrefix: null,
            dimensions: '',
            standardCapacity: 36,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('rejects missing/invalid codePrefix on analog format and invalid capacity', () => {
      expect(() =>
        createNegativeFormat(
          'fmt-a1',
          {
            name: '35mm Sin Prefijo',
            category: '35mm',
            codePrefix: null,
            dimensions: '24×36 mm',
            standardCapacity: 36,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createNegativeFormat(
          'fmt-gf-bad',
          {
            name: 'Gran Formato 8×10"',
            category: 'Gran Formato',
            codePrefix: '8X10',
            dimensions: '8×10"',
            standardCapacity: 2,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createNegativeFormat(
          'fmt-35-badcap',
          {
            name: '35mm Mal Cap',
            category: '35mm',
            codePrefix: '35',
            dimensions: '24×36 mm',
            standardCapacity: 0,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('allows null standardCapacity on 35mm and rejects invalid category at runtime', () => {
      const fmt = createNegativeFormat(
        'fmt-35-null',
        {
          name: '35mm Variable',
          category: '35mm',
          codePrefix: '35',
          dimensions: '24×36 mm',
          standardCapacity: null,
        },
        [],
        NOW,
      );
      expect(fmt.standardCapacity).toBeNull();

      expect(() =>
        createNegativeFormat(
          'fmt-bad-cat',
          {
            name: 'Desconocido',
            category: '70mm' as FormatCategory,
            codePrefix: '70',
            dimensions: '',
            standardCapacity: 10,
          },
          [],
          NOW,
        ),
      ).toThrow(ValidationError);
    });
  });

  describe('Simple Catalogs (REQ-003 / AC-003.1)', () => {
    it('AC-003.1: rejects duplicate active LensMount case-insensitively', () => {
      const nikonF = createLensMount(
        'mnt-1',
        { name: 'Nikon F', notesOrDescription: 'Clásica' },
        [],
        NOW,
      );

      expect(() =>
        createLensMount(
          'mnt-2',
          { name: 'nikon f', notesOrDescription: 'Duplicada' },
          [nikonF],
          NOW,
        ),
      ).toThrow(DuplicateNameError);
    });

    it('allows reusing name of an Archived record and updating keeping own name', () => {
      const oldMount = setMasterRecordStatus(
        createLensMount(
          'mnt-1',
          { name: 'M42', notesOrDescription: 'Rosca' },
          [],
          NOW,
        ),
        'Archivado',
        LATER,
      );

      const newMount = createLensMount(
        'mnt-2',
        { name: 'm42', notesOrDescription: 'Reactivada como nueva' },
        [oldMount],
        LATER,
      );
      expect(newMount.status).toBe('Activo');

      const updatedSelf = updateLensMount(
        newMount,
        { name: 'M42', notesOrDescription: 'Actualizada' },
        [oldMount, newMount],
        LATER,
      );
      expect(updatedSelf.notes).toBe('Actualizada');
    });

    it('creates and updates AccessoryType, FilmManufacturer, and DevProcess', () => {
      const acc: AccessoryType = createAccessoryType(
        'acc-1',
        { name: 'Flash', notesOrDescription: 'Iluminación' },
        [],
        NOW,
      );
      expect(updateAccessoryType(acc, { name: 'Flash', notesOrDescription: 'Zapata' }, [acc], LATER).description).toBe('Zapata');

      const mfg: FilmManufacturer = createFilmManufacturer(
        'mfg-1',
        { name: 'Ilford', notesOrDescription: 'UK' },
        [],
        NOW,
      );
      expect(updateFilmManufacturer(mfg, { name: 'Ilford', notesOrDescription: 'Reino Unido' }, [mfg], LATER).countryOrNotes).toBe('Reino Unido');

      const proc: DevProcess = createDevProcess(
        'proc-1',
        { name: 'B&N', notesOrDescription: 'Blanco y Negro' },
        [],
        NOW,
      );
      expect(updateDevProcess(proc, { name: 'B&N', notesOrDescription: 'Monocromo' }, [proc], LATER).description).toBe('Monocromo');

      expect(() =>
        createLensMount('mnt-empty', { name: '   ', notesOrDescription: '' }, [], NOW),
      ).toThrow(ValidationError);
    });
  });

  describe('FilmStock (REQ-004 / AC-004.1, AC-004.2)', () => {
    const ilford = createFilmManufacturer('mfg-ilford', { name: 'Ilford', notesOrDescription: 'UK' }, [], NOW);
    const archivedMfg = setMasterRecordStatus(
      createFilmManufacturer('mfg-old', { name: 'OldFilm', notesOrDescription: '' }, [], NOW),
      'Archivado',
      NOW,
    );
    const bn = createDevProcess('proc-bn', { name: 'B&N', notesOrDescription: '' }, [], NOW);
    const archivedProc = setMasterRecordStatus(
      createDevProcess('proc-old', { name: 'OldProc', notesOrDescription: '' }, [], NOW),
      'Archivado',
      NOW,
    );

    it('AC-004.1: creates FilmStock with deduplicated analog categories', () => {
      const stock = createFilmStock(
        'fs-1',
        {
          name: 'Ilford Delta 3200',
          manufacturerId: ilford.id,
          nominalIso: 3200,
          recommendedProcessId: bn.id,
          availableCategories: ['35mm', 'Formato Medio 120', '35mm'],
          notes: ' Alta sensibilidad ',
        },
        {
          existingStocks: [],
          manufacturers: [ilford, archivedMfg],
          processes: [bn, archivedProc],
        },
        NOW,
      );

      expect(stock.availableCategories).toEqual(['35mm', 'Formato Medio 120']);
      expect(stock.notes).toBe('Alta sensibilidad');
    });

    it('AC-004.2: rejects ISO <= 0, non-integer ISO, empty categories, and Digital category', () => {
      const ctx = {
        existingStocks: [],
        manufacturers: [ilford],
        processes: [bn],
      };

      expect(() =>
        createFilmStock(
          'fs-bad-iso',
          {
            name: 'Película ISO 0',
            manufacturerId: ilford.id,
            nominalIso: 0,
            recommendedProcessId: bn.id,
            availableCategories: ['35mm'],
            notes: '',
          },
          ctx,
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createFilmStock(
          'fs-bad-cat',
          {
            name: 'Película Digital',
            manufacturerId: ilford.id,
            nominalIso: 400,
            recommendedProcessId: bn.id,
            availableCategories: ['Digital' as AnalogFormatCategory],
            notes: '',
          },
          ctx,
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createFilmStock(
          'fs-empty-cat',
          {
            name: 'Sin categoría',
            manufacturerId: ilford.id,
            nominalIso: 400,
            recommendedProcessId: bn.id,
            availableCategories: [],
            notes: '',
          },
          ctx,
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('rejects missing or archived references on create, allows retaining archived references on update', () => {
      expect(() =>
        createFilmStock(
          'fs-missing-mfg',
          {
            name: 'Sin fabricante',
            manufacturerId: 'missing-id',
            nominalIso: 400,
            recommendedProcessId: bn.id,
            availableCategories: ['35mm'],
            notes: '',
          },
          { existingStocks: [], manufacturers: [ilford], processes: [bn] },
          NOW,
        ),
      ).toThrow(EntityNotFoundError);

      expect(() =>
        createFilmStock(
          'fs-archived-mfg',
          {
            name: 'Fabricante archivado',
            manufacturerId: archivedMfg.id,
            nominalIso: 400,
            recommendedProcessId: bn.id,
            availableCategories: ['35mm'],
            notes: '',
          },
          { existingStocks: [], manufacturers: [ilford, archivedMfg], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);

      const legacyStock: FilmStock = {
        id: 'fs-legacy',
        name: 'Legacy Film',
        manufacturerId: archivedMfg.id,
        nominalIso: 100,
        recommendedProcessId: archivedProc.id,
        availableCategories: ['35mm'],
        notes: '',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      };

      const updated = updateFilmStock(
        legacyStock,
        {
          name: 'Legacy Film',
          manufacturerId: archivedMfg.id,
          nominalIso: 125,
          recommendedProcessId: archivedProc.id,
          availableCategories: ['35mm'],
          notes: 'Retiene refs archivadas',
        },
        {
          existingStocks: [legacyStock],
          manufacturers: [ilford, archivedMfg],
          processes: [bn, archivedProc],
        },
        LATER,
      );

      expect(updated.nominalIso).toBe(125);
      expect(updated.manufacturerId).toBe(archivedMfg.id);
      expect(updated.recommendedProcessId).toBe(archivedProc.id);
    });
  });

  describe('DevFormula (REQ-005 / AC-005.1, AC-005.2)', () => {
    const bn = createDevProcess('proc-bn', { name: 'B&N', notesOrDescription: '' }, [], NOW);
    const archivedProc = setMasterRecordStatus(
      createDevProcess('proc-old', { name: 'Old', notesOrDescription: '' }, [], NOW),
      'Archivado',
      NOW,
    );

    it('AC-005.1: creates DevFormula with ordered steps and valid agitation config', () => {
      const formula = createDevFormula(
        'form-1',
        {
          name: 'Caffenol-C-M',
          processId: bn.id,
          preparationNotes: 'Café, vitamina C y carbonato',
          baseDilution: '1+0',
          targetTempC: 20,
          steps: [
            {
              name: 'Pre-lavado',
              durationSeconds: 60,
              agitationNotes: 'Continua suave',
              agitationConfig: null,
            },
            {
              name: 'Revelado',
              durationSeconds: 720,
              agitationNotes: '30s inicial, 10s cada min',
              agitationConfig: {
                initialSeconds: 30,
                intervalSeconds: 60,
                durationSeconds: 10,
              },
            },
            {
              name: 'Paro',
              durationSeconds: 60,
              agitationNotes: 'Continua',
              agitationConfig: {
                initialSeconds: 60,
                intervalSeconds: 0,
                durationSeconds: 0,
              },
            },
            {
              name: 'Fijado',
              durationSeconds: 300,
              agitationNotes: '30s inicial, 10s cada min',
              agitationConfig: {
                initialSeconds: 30,
                intervalSeconds: 60,
                durationSeconds: 10,
              },
            },
          ],
        },
        ['s1', 's2', 's3', 's4'],
        { existingFormulas: [], processes: [bn] },
        NOW,
      );

      expect(formula.steps.map((s) => s.order)).toEqual([1, 2, 3, 4]);
      expect(formula.steps.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4']);
    });

    it('AC-005.2: rejects formula without steps or with durationSeconds <= 0', () => {
      expect(() =>
        createDevFormula(
          'form-empty',
          {
            name: 'Sin pasos',
            processId: bn.id,
            preparationNotes: '',
            baseDilution: '1+1',
            targetTempC: 20,
            steps: [],
          },
          [],
          { existingFormulas: [], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createDevFormula(
          'form-zero',
          {
            name: 'Paso cero',
            processId: bn.id,
            preparationNotes: '',
            baseDilution: '1+1',
            targetTempC: 20,
            steps: [
              {
                name: 'Revelado',
                durationSeconds: 0,
                agitationNotes: '',
                agitationConfig: null,
              },
            ],
          },
          ['s1'],
          { existingFormulas: [], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('validates agitationConfig constraints and insufficient stepIds', () => {
      expect(() =>
        createDevFormula(
          'form-ag-bad1',
          {
            name: 'Agitación inválida 1',
            processId: bn.id,
            preparationNotes: '',
            baseDilution: '1+1',
            targetTempC: 20,
            steps: [
              {
                name: 'Revelado',
                durationSeconds: 300,
                agitationNotes: '',
                agitationConfig: {
                  initialSeconds: 10,
                  intervalSeconds: 0,
                  durationSeconds: 5,
                },
              },
            ],
          },
          ['s1'],
          { existingFormulas: [], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createDevFormula(
          'form-ag-bad2',
          {
            name: 'Agitación inválida 2',
            processId: bn.id,
            preparationNotes: '',
            baseDilution: '1+1',
            targetTempC: 20,
            steps: [
              {
                name: 'Revelado',
                durationSeconds: 300,
                agitationNotes: '',
                agitationConfig: {
                  initialSeconds: 10,
                  intervalSeconds: 30,
                  durationSeconds: 45,
                },
              },
            ],
          },
          ['s1'],
          { existingFormulas: [], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createDevFormula(
          'form-ids',
          {
            name: 'Sin IDs suficientes',
            processId: bn.id,
            preparationNotes: '',
            baseDilution: '1+1',
            targetTempC: 20,
            steps: [
              { name: 'Paso 1', durationSeconds: 60, agitationNotes: '', agitationConfig: null },
              { name: 'Paso 2', durationSeconds: 60, agitationNotes: '', agitationConfig: null },
            ],
          },
          ['only-one'],
          { existingFormulas: [], processes: [bn] },
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('updates DevFormula keeping existing step IDs and archived process reference', () => {
      const legacyFormula: DevFormula = {
        id: 'form-legacy',
        name: 'Fórmula Vieja',
        processId: archivedProc.id,
        preparationNotes: '',
        baseDilution: 'Stock',
        targetTempC: 20,
        steps: [
          {
            id: 'existing-step-1',
            order: 1,
            name: 'Revelado',
            durationSeconds: 360,
            agitationNotes: '',
            agitationConfig: null,
          },
        ],
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      };

      const updated = updateDevFormula(
        legacyFormula,
        {
          name: 'Fórmula Vieja',
          processId: archivedProc.id,
          preparationNotes: 'Actualizada',
          baseDilution: '1+1',
          targetTempC: 20,
          steps: [
            {
              id: 'existing-step-1',
              name: 'Revelado',
              durationSeconds: 420,
              agitationNotes: '',
              agitationConfig: null,
            },
            {
              name: 'Fijado',
              durationSeconds: 300,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
        },
        ['new-step-2'],
        { existingFormulas: [legacyFormula], processes: [bn, archivedProc] },
        LATER,
      );

      expect(updated.steps.map((s) => s.id)).toEqual(['existing-step-1', 'new-step-2']);
      expect(updated.steps.map((s) => s.order)).toEqual([1, 2]);
      expect(updated.processId).toBe(archivedProc.id);
    });
  });

  describe('Archive/Reactivate & Physical Delete Prohibition (REQ-006, REQ-007)', () => {
    it('AC-006.1 & AC-006.2: archives and reactivates master record immutably', () => {
      const mount: LensMount = createLensMount(
        'mnt-m42',
        { name: 'M42', notesOrDescription: '' },
        [],
        NOW,
      );

      const archived = setMasterRecordStatus(mount, 'Archivado', LATER);
      expect(archived.status).toBe('Archivado');
      expect(archived.updatedAt).toBe(LATER);
      expect(mount.status).toBe('Activo');

      const reactivated = setMasterRecordStatus(archived, 'Activo', '2026-12-30T12:00:00.000Z');
      expect(reactivated.status).toBe('Activo');
      expect(reactivated.updatedAt).toBe('2026-12-30T12:00:00.000Z');
    });

    it('AC-007.1: forbidPhysicalDelete throws PhysicalDeleteForbiddenError', () => {
      expect(() => forbidPhysicalDelete('Monturas de Lente')).toThrow(
        PhysicalDeleteForbiddenError,
      );
    });
  });

  describe('Supplier (REQ-045 / AC-045.1, AC-045.2, AC-045.3)', () => {
    it('AC-045.1: creates a Supplier with deduplicated categories and trimmed optional fields', () => {
      const created: Supplier = createSupplier(
        'sup-1',
        {
          name: '  Foto Regis  ',
          categories: ['Equipo', 'Película', 'Equipo'],
          contactInfo: '  ventas@ejemplo.test  ',
          address: '  CDMX  ',
          website: '  fotoregis.example  ',
          notes: '  Entrega local  ',
        },
        [],
        NOW,
      );

      expect(created).toEqual({
        id: 'sup-1',
        name: 'Foto Regis',
        categories: ['Equipo', 'Película'],
        contactInfo: 'ventas@ejemplo.test',
        address: 'CDMX',
        website: 'fotoregis.example',
        notes: 'Entrega local',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: NOW,
      });
    });

    it('AC-045.1: creates a Supplier without categories', () => {
      const created = createSupplier(
        'sup-2',
        {
          name: 'Lab Analógico Centro',
          categories: [],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
        },
        [],
        NOW,
      );

      expect(created.categories).toEqual([]);
      expect(created.status).toBe('Activo');
    });

    it('AC-045.1: updates a Supplier preserving id, createdAt, and status', () => {
      const original = createSupplier(
        'sup-1',
        {
          name: 'Foto Regis',
          categories: ['Equipo'],
          contactInfo: 'ventas@ejemplo.test',
          address: 'CDMX',
          website: 'fotoregis.example',
          notes: 'Inicial',
        },
        [],
        NOW,
      );

      const updated = updateSupplier(
        original,
        {
          name: 'Foto Regis Centro',
          categories: ['Equipo', 'Química'],
          contactInfo: '  contacto@ejemplo.test  ',
          address: '  Centro CDMX  ',
          website: '  fotoregis.example/centro  ',
          notes: '  Actualizado  ',
        },
        [original],
        LATER,
      );

      expect(updated).toEqual({
        id: 'sup-1',
        name: 'Foto Regis Centro',
        categories: ['Equipo', 'Química'],
        contactInfo: 'contacto@ejemplo.test',
        address: 'Centro CDMX',
        website: 'fotoregis.example/centro',
        notes: 'Actualizado',
        status: 'Activo',
        createdAt: NOW,
        updatedAt: LATER,
      });
      expect(original.name).toBe('Foto Regis');
    });

    it('AC-045.2: rejects empty name, case-insensitive active duplicate, and invalid category', () => {
      const existing = createSupplier(
        'sup-1',
        {
          name: 'Foto Regis',
          categories: ['Equipo', 'Película'],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
        },
        [],
        NOW,
      );

      expect(() =>
        createSupplier(
          'sup-empty',
          {
            name: '   ',
            categories: [],
            contactInfo: '',
            address: '',
            website: '',
            notes: '',
          },
          [existing],
          NOW,
        ),
      ).toThrow(ValidationError);

      expect(() =>
        createSupplier(
          'sup-dup',
          {
            name: 'foto regis',
            categories: ['Laboratorio'],
            contactInfo: '',
            address: '',
            website: '',
            notes: '',
          },
          [existing],
          NOW,
        ),
      ).toThrow(DuplicateNameError);

      expect(() =>
        createSupplier(
          'sup-bad-cat',
          {
            name: 'Proveedor Inválido',
            categories: ['Categoría Inexistente' as SupplierCategory],
            contactInfo: '',
            address: '',
            website: '',
            notes: '',
          },
          [existing],
          NOW,
        ),
      ).toThrow(ValidationError);
    });

    it('AC-045.2: allows creating Supplier with same name when previous is Archivado', () => {
      const archived = setMasterRecordStatus(
        createSupplier(
          'sup-old',
          {
            name: 'Foto Regis',
            categories: ['Equipo'],
            contactInfo: '',
            address: '',
            website: '',
            notes: '',
          },
          [],
          NOW,
        ),
        'Archivado',
        LATER,
      );

      const created = createSupplier(
        'sup-new',
        {
          name: 'foto regis',
          categories: ['Película'],
          contactInfo: '',
          address: '',
          website: '',
          notes: '',
        },
        [archived],
        LATER,
      );

      expect(created.id).toBe('sup-new');
      expect(created.status).toBe('Activo');
    });

    it('AC-045.3: archives and reactivates Supplier via setMasterRecordStatus and forbids physical delete', () => {
      const supplier = createSupplier(
        'sup-lab',
        {
          name: 'Lab Analógico Centro',
          categories: ['Laboratorio'],
          contactInfo: 'lab@ejemplo.test',
          address: 'Centro',
          website: 'lab.example',
          notes: 'C-41 y B&N',
        },
        [],
        NOW,
      );

      const archived = setMasterRecordStatus(supplier, 'Archivado', LATER);
      expect(archived.status).toBe('Archivado');
      expect(archived.updatedAt).toBe(LATER);
      expect(supplier.status).toBe('Activo');

      const reactivated = setMasterRecordStatus(archived, 'Activo', '2026-12-30T12:00:00.000Z');
      expect(reactivated.status).toBe('Activo');
      expect(reactivated.name).toBe('Lab Analógico Centro');
      expect(reactivated.updatedAt).toBe('2026-12-30T12:00:00.000Z');

      expect(() => forbidPhysicalDelete('Proveedores')).toThrow(PhysicalDeleteForbiddenError);
    });
  });
});
