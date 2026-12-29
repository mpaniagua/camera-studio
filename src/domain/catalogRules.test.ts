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
  forbidPhysicalDelete,
  setMasterRecordStatus,
  updateAccessoryType,
  updateDevFormula,
  updateDevProcess,
  updateFilmManufacturer,
  updateFilmStock,
  updateLensMount,
  updateNegativeFormat,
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
});
