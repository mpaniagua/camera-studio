import { describe, expect, it } from 'vitest';
import type {
  CodeSequence,
  FilmRoll,
  FilmRollStatus,
  FilmStock,
  NegativeFormat,
} from './types';
import {
  EntityNotFoundError,
  InvalidStateTransitionError,
  ValidationError,
} from './errors';
import {
  archiveFilmRoll,
  assertValidFilmRollTransition,
  createFilmRoll,
  isRollCompatibleWithFrameFormat,
  isValidFilmRollTransition,
} from './filmRollRules';

const NOW = '2026-06-15T12:00:00.000Z';
const LATER = '2026-06-20T18:30:00.000Z';

const ALL_STATUSES: readonly FilmRollStatus[] = [
  'En Stock',
  'Cargado',
  'Expuesto (Por revelar)',
  'Revelado',
  'Archivado',
];

const EXPECTED_ALLOWED: Readonly<
  Record<FilmRollStatus, readonly FilmRollStatus[]>
> = {
  'En Stock': ['Cargado', 'Archivado'],
  Cargado: ['Expuesto (Por revelar)'],
  'Expuesto (Por revelar)': ['Revelado'],
  Revelado: ['Archivado'],
  Archivado: [],
};

const FORMATS: readonly NegativeFormat[] = [
  {
    id: 'fmt-35ff',
    name: '35mm Full Frame (24×36)',
    category: '35mm',
    codePrefix: '35',
    dimensions: '24×36 mm',
    standardCapacity: 36,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-35hf',
    name: '35mm Half-Frame (18×24)',
    category: '35mm',
    codePrefix: '35',
    dimensions: '18×24 mm',
    standardCapacity: 72,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-120-6x6',
    name: '120 6×6',
    category: 'Formato Medio 120',
    codePrefix: '120',
    dimensions: '56×56 mm',
    standardCapacity: 12,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-120-6x7',
    name: '120 6×7',
    category: 'Formato Medio 120',
    codePrefix: '120',
    dimensions: '56×69.5 mm',
    standardCapacity: 10,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-4x5',
    name: 'Gran Formato 4×5"',
    category: 'Gran Formato',
    codePrefix: '4X5',
    dimensions: '4×5"',
    standardCapacity: 1,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-5x7',
    name: 'Gran Formato 5×7"',
    category: 'Gran Formato',
    codePrefix: '5X7',
    dimensions: '5×7"',
    standardCapacity: 1,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-digital',
    name: 'Digital Full Frame',
    category: 'Digital',
    codePrefix: null,
    dimensions: '36×24 mm',
    standardCapacity: null,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-archived',
    name: '35mm Archivado',
    category: '35mm',
    codePrefix: '35',
    dimensions: '24×36 mm',
    standardCapacity: 36,
    status: 'Archivado',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'fmt-no-prefix',
    name: '35mm Sin Prefijo',
    category: '35mm',
    codePrefix: null,
    dimensions: '24×36 mm',
    standardCapacity: 36,
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const STOCKS: readonly FilmStock[] = [
  {
    id: 'stock-trix',
    name: 'Kodak Tri-X 400',
    manufacturerId: 'mfr-kodak',
    nominalIso: 400,
    recommendedProcessId: 'proc-bn',
    availableCategories: ['35mm', 'Formato Medio 120'],
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'stock-fp4',
    name: 'Ilford FP4 Plus 125',
    manufacturerId: 'mfr-ilford',
    nominalIso: 125,
    recommendedProcessId: 'proc-bn',
    availableCategories: ['35mm', 'Formato Medio 120', 'Gran Formato'],
    notes: '',
    status: 'Activo',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'stock-archived',
    name: 'Película Archivada',
    manufacturerId: 'mfr-kodak',
    nominalIso: 200,
    recommendedProcessId: 'proc-bn',
    availableCategories: ['35mm'],
    notes: '',
    status: 'Archivado',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

function makeRoll(overrides: Partial<FilmRoll> = {}): FilmRoll {
  return {
    id: 'roll-1',
    code: '35-2026-001',
    filmStockId: 'stock-trix',
    formatId: 'fmt-35ff',
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: 400,
    holderLabel: '',
    status: 'En Stock',
    sessionId: null,
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function getFormat(id: string): NegativeFormat {
  const found = FORMATS.find((f) => f.id === id);
  if (!found) {
    throw new Error(`Missing test format: ${id}`);
  }
  return found;
}

describe('isValidFilmRollTransition y assertValidFilmRollTransition (matriz 5×5)', () => {
  for (const from of ALL_STATUSES) {
    for (const to of ALL_STATUSES) {
      const expected = EXPECTED_ALLOWED[from].includes(to);
      it(`${from} → ${to} debe ser ${expected ? 'válida' : 'rechazada'}`, () => {
        expect(isValidFilmRollTransition(from, to)).toBe(expected);
        if (expected) {
          expect(() => assertValidFilmRollTransition(from, to)).not.toThrow();
        } else {
          expect(() => assertValidFilmRollTransition(from, to)).toThrow(
            InvalidStateTransitionError,
          );
        }
      });
    }
  }
});

describe('isRollCompatibleWithFrameFormat', () => {
  it('valida rollo 35mm contra full-frame, half-frame, 120, 4x5 y digital', () => {
    const roll35 = makeRoll({
      formatId: 'fmt-35ff',
      formatCategory: '35mm',
      modality: 'Rollo',
    });

    expect(isRollCompatibleWithFrameFormat(roll35, getFormat('fmt-35ff'))).toBe(true);
    expect(isRollCompatibleWithFrameFormat(roll35, getFormat('fmt-35hf'))).toBe(true);
    expect(isRollCompatibleWithFrameFormat(roll35, getFormat('fmt-120-6x6'))).toBe(false);
    expect(isRollCompatibleWithFrameFormat(roll35, getFormat('fmt-4x5'))).toBe(false);
    expect(isRollCompatibleWithFrameFormat(roll35, getFormat('fmt-digital'))).toBe(false);
  });

  it('valida rollo 120 contra 6x6, 6x7, 35mm y digital', () => {
    const roll120 = makeRoll({
      code: '120-2026-001',
      formatId: 'fmt-120-6x6',
      formatCategory: 'Formato Medio 120',
      modality: 'Rollo',
    });

    expect(isRollCompatibleWithFrameFormat(roll120, getFormat('fmt-120-6x6'))).toBe(true);
    expect(isRollCompatibleWithFrameFormat(roll120, getFormat('fmt-120-6x7'))).toBe(true);
    expect(isRollCompatibleWithFrameFormat(roll120, getFormat('fmt-35ff'))).toBe(false);
    expect(isRollCompatibleWithFrameFormat(roll120, getFormat('fmt-digital'))).toBe(false);
  });

  it('valida placa de Gran Formato exigiendo coincidencia exacta de formatId', () => {
    const plate4x5 = makeRoll({
      code: '4X5-2026-001',
      filmStockId: 'stock-fp4',
      formatId: 'fmt-4x5',
      formatCategory: 'Gran Formato',
      modality: 'Placa/Chasis',
      expectedExposures: 1,
    });

    expect(isRollCompatibleWithFrameFormat(plate4x5, getFormat('fmt-4x5'))).toBe(true);
    expect(isRollCompatibleWithFrameFormat(plate4x5, getFormat('fmt-5x7'))).toBe(false);
    expect(isRollCompatibleWithFrameFormat(plate4x5, getFormat('fmt-35ff'))).toBe(false);
    expect(isRollCompatibleWithFrameFormat(plate4x5, getFormat('fmt-digital'))).toBe(false);
  });
});

describe('createFilmRoll', () => {
  it('AC-019.1: crea un rollo 35mm en stock con código secuencial', () => {
    const { roll, updatedSequence } = createFilmRoll(
      'roll-100',
      {
        filmStockId: 'stock-trix',
        formatId: 'fmt-35ff',
        expectedExposures: 36,
        plannedEffectiveIso: 400,
        holderLabel: '  Lote A  ',
        notes: '  Para calle  ',
      },
      {
        filmStocks: STOCKS,
        formats: FORMATS,
        sequences: [],
        year: 2026,
      },
      NOW,
    );

    expect(roll).toEqual({
      id: 'roll-100',
      code: '35-2026-001',
      filmStockId: 'stock-trix',
      formatId: 'fmt-35ff',
      formatCategory: '35mm',
      modality: 'Rollo',
      expectedExposures: 36,
      plannedEffectiveIso: 400,
      holderLabel: 'Lote A',
      status: 'En Stock',
      sessionId: null,
      devSessionId: null,
      archiveReason: '',
      notes: 'Para calle',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(updatedSequence).toEqual({
      key: '35:2026',
      prefix: '35',
      year: 2026,
      lastNumber: 1,
    });
  });

  it('AC-019.2: crea placa Gran Formato forzando expectedExposures = 1 incluso si se envía 12', () => {
    const { roll, updatedSequence } = createFilmRoll(
      'plate-1',
      {
        filmStockId: 'stock-fp4',
        formatId: 'fmt-4x5',
        expectedExposures: 12,
        plannedEffectiveIso: 125,
        holderLabel: '  Chasis #3 - Lado A  ',
        notes: '',
      },
      {
        filmStocks: STOCKS,
        formats: FORMATS,
        sequences: [],
        year: 2026,
      },
      NOW,
    );

    expect(roll.code).toBe('4X5-2026-001');
    expect(roll.modality).toBe('Placa/Chasis');
    expect(roll.expectedExposures).toBe(1);
    expect(roll.holderLabel).toBe('Chasis #3 - Lado A');
    expect(roll.status).toBe('En Stock');
    expect(updatedSequence.key).toBe('4X5:2026');
    expect(updatedSequence.lastNumber).toBe(1);
  });

  it('asigna consecutivos secuenciales usando rollCode.ts', () => {
    const existing: readonly CodeSequence[] = [
      { key: '35:2026', prefix: '35', year: 2026, lastNumber: 2 },
    ];
    const { roll, updatedSequence } = createFilmRoll(
      'roll-3',
      {
        filmStockId: 'stock-trix',
        formatId: 'fmt-35ff',
        expectedExposures: 24,
        plannedEffectiveIso: 800,
        holderLabel: '',
        notes: '',
      },
      {
        filmStocks: STOCKS,
        formats: FORMATS,
        sequences: existing,
        year: 2026,
      },
      NOW,
    );

    expect(roll.code).toBe('35-2026-003');
    expect(updatedSequence.lastNumber).toBe(3);
  });

  it('rechaza tipo de película inexistente o archivado', () => {
    expect(() =>
      createFilmRoll(
        'r1',
        {
          filmStockId: 'missing',
          formatId: 'fmt-35ff',
          expectedExposures: 36,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
        NOW,
      ),
    ).toThrow(EntityNotFoundError);

    expect(() =>
      createFilmRoll(
        'r2',
        {
          filmStockId: 'stock-archived',
          formatId: 'fmt-35ff',
          expectedExposures: 36,
          plannedEffectiveIso: 200,
          holderLabel: '',
          notes: '',
        },
        { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
        NOW,
      ),
    ).toThrow(ValidationError);
  });

  it('rechaza formato inexistente, archivado, digital o sin prefijo', () => {
    for (const [formatId, expectedError] of [
      ['missing', EntityNotFoundError],
      ['fmt-archived', ValidationError],
      ['fmt-digital', ValidationError],
      ['fmt-no-prefix', ValidationError],
    ] as const) {
      expect(() =>
        createFilmRoll(
          'r-err',
          {
            filmStockId: 'stock-trix',
            formatId,
            expectedExposures: 36,
            plannedEffectiveIso: 400,
            holderLabel: '',
            notes: '',
          },
          { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
          NOW,
        ),
      ).toThrow(expectedError);
    }
  });

  it('rechaza categoría incompatible con el tipo de película', () => {
    expect(() =>
      createFilmRoll(
        'r-incomp',
        {
          filmStockId: 'stock-trix',
          formatId: 'fmt-4x5',
          expectedExposures: 1,
          plannedEffectiveIso: 400,
          holderLabel: '',
          notes: '',
        },
        { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
        NOW,
      ),
    ).toThrow(ValidationError);
  });

  it('rechaza exposiciones esperadas o ISO efectivo inválidos en rollo', () => {
    for (const expectedExposures of [0, -1, 12.5, Number.NaN]) {
      expect(() =>
        createFilmRoll(
          'r-exp',
          {
            filmStockId: 'stock-trix',
            formatId: 'fmt-35ff',
            expectedExposures,
            plannedEffectiveIso: 400,
            holderLabel: '',
            notes: '',
          },
          { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
          NOW,
        ),
      ).toThrow(ValidationError);
    }

    for (const plannedEffectiveIso of [0, -100, 400.5, Number.NaN]) {
      expect(() =>
        createFilmRoll(
          'r-iso',
          {
            filmStockId: 'stock-trix',
            formatId: 'fmt-35ff',
            expectedExposures: 36,
            plannedEffectiveIso,
            holderLabel: '',
            notes: '',
          },
          { filmStocks: STOCKS, formats: FORMATS, sequences: [], year: 2026 },
          NOW,
        ),
      ).toThrow(ValidationError);
    }
  });
});

describe('archiveFilmRoll', () => {
  it('AC-023.1: archiva un rollo en stock registrando el motivo', () => {
    const roll = makeRoll({ status: 'En Stock', code: '35-2026-004' });
    const archived = archiveFilmRoll(roll, '  Velado al abrir empaque  ', LATER);

    expect(archived.status).toBe('Archivado');
    expect(archived.archiveReason).toBe('Velado al abrir empaque');
    expect(archived.code).toBe('35-2026-004');
    expect(archived.updatedAt).toBe(LATER);
    expect(archived.createdAt).toBe(NOW);
  });

  it('AC-023.2: archiva un rollo revelado preservando código y vínculos históricos', () => {
    const roll = makeRoll({
      status: 'Revelado',
      code: '35-2026-001',
      sessionId: 'sess-1',
      devSessionId: 'dev-1',
    });
    const archived = archiveFilmRoll(roll, 'Guardado en carpeta 2026', LATER);

    expect(archived.status).toBe('Archivado');
    expect(archived.code).toBe('35-2026-001');
    expect(archived.sessionId).toBe('sess-1');
    expect(archived.devSessionId).toBe('dev-1');
    expect(archived.archiveReason).toBe('Guardado en carpeta 2026');
    expect(archived.updatedAt).toBe(LATER);
  });

  it('AC-021.1: rechaza archivar desde Cargado, Expuesto (Por revelar) o Archivado', () => {
    for (const status of ['Cargado', 'Expuesto (Por revelar)', 'Archivado'] as const) {
      const roll = makeRoll({ status });
      expect(() => archiveFilmRoll(roll, 'Motivo', LATER)).toThrow(
        InvalidStateTransitionError,
      );
    }
  });
});
