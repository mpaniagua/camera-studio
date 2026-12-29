import { describe, expect, it } from 'vitest';
import {
  completeDevSession,
  createDevSession,
  detectCrossProcessRolls,
  type CreateDevSessionInput,
} from './devSessionRules';
import {
  CrossProcessConfirmationError,
  EntityNotFoundError,
  InvalidStateTransitionError,
  RollAssignmentError,
  ValidationError,
} from './errors';
import { startDevTimer } from './timerEngine';
import type {
  DevFormula,
  DevProcess,
  DevSession,
  FilmRoll,
  FilmStock,
} from './types';

const NOW_MS = 1_767_000_000_000;
const NOW_ISO = '2026-12-29T10:00:00.000Z';

function makeProcess(overrides: Partial<DevProcess> = {}): DevProcess {
  return {
    id: 'proc-bw',
    name: 'B&N',
    description: 'Blanco y negro',
    status: 'Activo',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeFormula(overrides: Partial<DevFormula> = {}): DevFormula {
  return {
    id: 'form-d76',
    name: 'Kodak D-76',
    processId: 'proc-bw',
    preparationNotes: '',
    baseDilution: '1+1',
    targetTempC: 20,
    steps: [
      {
        id: 'fs-1',
        order: 1,
        name: 'Revelado',
        durationSeconds: 600,
        agitationNotes: 'Inicial 30s, luego 10s cada minuto',
        agitationConfig: {
          initialSeconds: 30,
          intervalSeconds: 60,
          durationSeconds: 10,
        },
      },
      {
        id: 'fs-2',
        order: 2,
        name: 'Fijado',
        durationSeconds: 300,
        agitationNotes: '',
        agitationConfig: null,
      },
    ],
    status: 'Activo',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeStock(overrides: Partial<FilmStock> = {}): FilmStock {
  return {
    id: 'stock-trix',
    name: 'Kodak Tri-X 400',
    manufacturerId: 'mfr-kodak',
    nominalIso: 400,
    recommendedProcessId: 'proc-bw',
    availableCategories: ['35mm', 'Formato Medio 120', 'Gran Formato'],
    notes: '',
    status: 'Activo',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeRoll(overrides: Partial<FilmRoll> = {}): FilmRoll {
  return {
    id: 'roll-35-1',
    code: '35-2026-001',
    filmStockId: 'stock-trix',
    formatId: 'fmt-35',
    formatCategory: '35mm',
    modality: 'Rollo',
    expectedExposures: 36,
    plannedEffectiveIso: 400,
    holderLabel: '',
    status: 'Expuesto (Por revelar)',
    sessionId: 'sess-1',
    devSessionId: null,
    archiveReason: '',
    notes: '',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeBaseInput(
  overrides: Partial<CreateDevSessionInput> = {},
): CreateDevSessionInput {
  return {
    mode: 'Temporizador',
    filmRollIds: ['roll-35-1'],
    processId: 'proc-bw',
    formulaId: 'form-d76',
    dilution: '1+1',
    actualTempC: 20,
    pushPullStops: 0,
    chemistryPrepNotes: 'Agua destilada',
    crossProcessConfirmed: false,
    steps: [
      {
        name: 'Revelado',
        plannedDurationSeconds: 600,
        agitationNotes: 'Inicial 30s',
        agitationConfig: {
          initialSeconds: 30,
          intervalSeconds: 60,
          durationSeconds: 10,
        },
      },
      {
        name: 'Fijado',
        plannedDurationSeconds: 300,
        agitationNotes: '',
        agitationConfig: null,
      },
    ],
    resultNotes: '',
    ...overrides,
  };
}

describe('devSessionRules', () => {
  const procBw = makeProcess();
  const procC41 = makeProcess({ id: 'proc-c41', name: 'C-41' });
  const procE6 = makeProcess({ id: 'proc-e6', name: 'E-6' });
  const formulaD76 = makeFormula();
  const formulaC41 = makeFormula({
    id: 'form-c41',
    name: 'C-41 Estándar',
    processId: 'proc-c41',
  });
  const stockBw = makeStock();
  const stockE6 = makeStock({
    id: 'stock-provia',
    name: 'Fujifilm Provia 100F',
    recommendedProcessId: 'proc-e6',
    nominalIso: 100,
  });

  describe('detectCrossProcessRolls', () => {
    it('returns deduplicated rolls whose recommended process differs from target', () => {
      const rollBw = makeRoll({ id: 'r1', code: '35-2026-001', filmStockId: stockBw.id });
      const rollE6 = makeRoll({ id: 'r2', code: '35-2026-005', filmStockId: stockE6.id });

      const mismatched = detectCrossProcessRolls(
        [rollBw.id, rollE6.id, rollE6.id, 'missing-roll'],
        procC41.id,
        {
          filmRolls: [rollBw, rollE6],
          filmStocks: [stockBw, stockE6],
        },
      );

      expect(mismatched.map((r) => r.code)).toEqual(['35-2026-001', '35-2026-005']);
    });
  });

  describe('createDevSession', () => {
    it('AC-035.1: creates a mixed 35mm + 120 batch session in Temporizador mode', () => {
      const roll35 = makeRoll({ id: 'r-35', code: '35-2026-001' });
      const roll120 = makeRoll({
        id: 'r-120',
        code: '120-2026-002',
        formatId: 'fmt-120',
        formatCategory: 'Formato Medio 120',
      });

      const result = createDevSession(
        'dev-1',
        makeBaseInput({
          filmRollIds: [roll35.id, roll120.id, roll35.id],
          pushPullStops: 1,
          steps: [
            {
              name: 'Revelado',
              plannedDurationSeconds: 780,
              agitationNotes: 'Push +1',
              agitationConfig: {
                initialSeconds: 30,
                intervalSeconds: 60,
                durationSeconds: 10,
              },
            },
            {
              id: 'custom-step-2',
              name: 'Fijado',
              plannedDurationSeconds: 300,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
        }),
        ['step-1'],
        {
          filmRolls: [roll35, roll120],
          filmStocks: [stockBw],
          processes: [procBw],
          formulas: [formulaD76],
          existingDevSessions: [],
        },
        NOW_MS,
        NOW_ISO,
      );

      expect(result.devSession.status).toBe('Pausada');
      expect(result.devSession.filmRollIds).toEqual(['r-35', 'r-120']);
      expect(result.devSession.pushPullStops).toBe(1);
      expect(result.devSession.completedAt).toBeNull();
      expect(result.devSession.timerState).toEqual({
        activeStepIndex: 0,
        segmentStartedAtMs: null,
        accumulatedBeforeSegmentMs: 0,
        lastUpdatedAtMs: NOW_MS,
      });
      expect(result.devSession.steps).toHaveLength(2);
      expect(result.devSession.steps[0]?.id).toBe('step-1');
      expect(result.devSession.steps[0]?.status).toBe('Pendiente');
      expect(result.devSession.steps[0]?.actualDurationMs).toBe(0);
      expect(result.devSession.steps[1]?.id).toBe('custom-step-2');

      expect(result.updatedRolls).toHaveLength(2);
      for (const roll of result.updatedRolls) {
        expect(roll.status).toBe('Expuesto (Por revelar)');
        expect(roll.devSessionId).toBe('dev-1');
        expect(roll.updatedAt).toBe(NOW_ISO);
      }
    });

    it('AC-036.1: throws CrossProcessConfirmationError for E-6 roll in C-41 unless confirmed', () => {
      const rollE6 = makeRoll({
        id: 'r-e6',
        code: '35-2026-005',
        filmStockId: stockE6.id,
      });

      const ctx = {
        filmRolls: [rollE6],
        filmStocks: [stockE6],
        processes: [procC41, procE6],
        formulas: [formulaC41],
        existingDevSessions: [],
      };

      expect(() =>
        createDevSession(
          'dev-cp',
          makeBaseInput({
            filmRollIds: [rollE6.id],
            processId: procC41.id,
            formulaId: formulaC41.id,
            crossProcessConfirmed: false,
          }),
          ['s1', 's2'],
          ctx,
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(CrossProcessConfirmationError);

      const confirmed = createDevSession(
        'dev-cp',
        makeBaseInput({
          filmRollIds: [rollE6.id],
          processId: procC41.id,
          formulaId: formulaC41.id,
          crossProcessConfirmed: true,
        }),
        ['s1', 's2'],
        ctx,
        NOW_MS,
        NOW_ISO,
      );

      expect(confirmed.devSession.crossProcessConfirmed).toBe(true);
      expect(confirmed.devSession.processId).toBe(procC41.id);
    });

    it('AC-036.2: rejects a roll already included in an active (En curso or Pausada) dev session', () => {
      const roll = makeRoll();
      const activeSession: DevSession = {
        id: 'dev-active',
        mode: 'Temporizador',
        status: 'En curso',
        filmRollIds: [roll.id],
        processId: procBw.id,
        formulaId: formulaD76.id,
        dilution: '1+1',
        actualTempC: 20,
        pushPullStops: 0,
        chemistryPrepNotes: '',
        crossProcessConfirmed: false,
        steps: [],
        timerState: {
          activeStepIndex: 0,
          segmentStartedAtMs: NOW_MS,
          accumulatedBeforeSegmentMs: 0,
          lastUpdatedAtMs: NOW_MS,
        },
        resultNotes: '',
        startedAt: NOW_ISO,
        completedAt: null,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      };

      expect(() =>
        createDevSession(
          'dev-2',
          makeBaseInput({ filmRollIds: [roll.id] }),
          ['s1', 's2'],
          {
            filmRolls: [roll],
            filmStocks: [stockBw],
            processes: [procBw],
            formulas: [formulaD76],
            existingDevSessions: [activeSession],
          },
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(RollAssignmentError);
    });

    it('AC-040.1: Manual mode completes immediately and transitions rolls to Revelado', () => {
      const plate = makeRoll({
        id: 'plate-1',
        code: '4X5-2026-001',
        formatId: 'fmt-4x5',
        formatCategory: 'Gran Formato',
        modality: 'Placa/Chasis',
        expectedExposures: 1,
      });

      const result = createDevSession(
        'dev-manual',
        makeBaseInput({
          mode: 'Manual',
          filmRollIds: [plate.id],
          resultNotes: '  Densidad correcta  ',
          steps: [
            {
              name: 'Revelado',
              plannedDurationSeconds: 600,
              actualDurationSeconds: 615.5,
              agitationNotes: '',
              agitationConfig: null,
            },
            {
              name: 'Fijado',
              plannedDurationSeconds: 300,
              agitationNotes: '',
              agitationConfig: null,
            },
          ],
        }),
        ['s1', 's2'],
        {
          filmRolls: [plate],
          filmStocks: [stockBw],
          processes: [procBw],
          formulas: [formulaD76],
          existingDevSessions: [],
        },
        NOW_MS,
        NOW_ISO,
      );

      expect(result.devSession.status).toBe('Completada');
      expect(result.devSession.timerState).toBeNull();
      expect(result.devSession.completedAt).toBe(NOW_ISO);
      expect(result.devSession.resultNotes).toBe('Densidad correcta');
      expect(result.devSession.steps[0]?.status).toBe('Completado');
      expect(result.devSession.steps[0]?.actualDurationMs).toBe(615_500);
      expect(result.devSession.steps[1]?.actualDurationMs).toBe(300_000);
      expect(result.updatedRolls[0]?.status).toBe('Revelado');
      expect(result.updatedRolls[0]?.devSessionId).toBe('dev-manual');
    });

    it('rejects empty roll list, missing/archived process or formula, and formula/process mismatch', () => {
      const roll = makeRoll();
      const baseCtx = {
        filmRolls: [roll],
        filmStocks: [stockBw],
        processes: [procBw, procC41],
        formulas: [formulaD76, formulaC41],
        existingDevSessions: [],
      };

      expect(() =>
        createDevSession('d1', makeBaseInput({ filmRollIds: [] }), ['s1', 's2'], baseCtx, NOW_MS, NOW_ISO),
      ).toThrowError(ValidationError);

      expect(() =>
        createDevSession('d1', makeBaseInput({ processId: 'missing' }), ['s1', 's2'], baseCtx, NOW_MS, NOW_ISO),
      ).toThrowError(EntityNotFoundError);

      expect(() =>
        createDevSession(
          'd1',
          makeBaseInput({ formulaId: formulaC41.id }),
          ['s1', 's2'],
          baseCtx,
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(ValidationError);

      expect(() =>
        createDevSession(
          'd1',
          makeBaseInput({ actualTempC: Number.NaN }),
          ['s1', 's2'],
          baseCtx,
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(ValidationError);
    });

    it('rejects rolls not in Expuesto (Por revelar) status', () => {
      const rollStock = makeRoll({ status: 'En Stock' });
      expect(() =>
        createDevSession(
          'd1',
          makeBaseInput({ filmRollIds: [rollStock.id] }),
          ['s1', 's2'],
          {
            filmRolls: [rollStock],
            filmStocks: [stockBw],
            processes: [procBw],
            formulas: [formulaD76],
            existingDevSessions: [],
          },
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(InvalidStateTransitionError);
    });

    it('rejects empty steps, invalid agitation configs, and insufficient stepIds', () => {
      const roll = makeRoll();
      const ctx = {
        filmRolls: [roll],
        filmStocks: [stockBw],
        processes: [procBw],
        formulas: [formulaD76],
        existingDevSessions: [],
      };

      expect(() =>
        createDevSession('d1', makeBaseInput({ steps: [] }), [], ctx, NOW_MS, NOW_ISO),
      ).toThrowError(ValidationError);

      expect(() =>
        createDevSession(
          'd1',
          makeBaseInput({
            steps: [
              {
                name: 'Revelado',
                plannedDurationSeconds: 600,
                agitationNotes: '',
                agitationConfig: {
                  initialSeconds: 10,
                  intervalSeconds: 0,
                  durationSeconds: 5,
                },
              },
            ],
          }),
          ['s1'],
          ctx,
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(ValidationError);

      expect(() =>
        createDevSession(
          'd1',
          makeBaseInput({
            steps: [
              {
                name: 'Revelado',
                plannedDurationSeconds: 600,
                agitationNotes: '',
                agitationConfig: {
                  initialSeconds: 10,
                  intervalSeconds: 30,
                  durationSeconds: 45,
                },
              },
            ],
          }),
          ['s1'],
          ctx,
          NOW_MS,
          NOW_ISO,
        ),
      ).toThrowError(ValidationError);

      expect(() =>
        createDevSession('d1', makeBaseInput(), ['only-one-id'], ctx, NOW_MS, NOW_ISO),
      ).toThrowError(ValidationError);
    });
  });

  describe('completeDevSession', () => {
    it('AC-041.1: completes a running timer session and transitions all rolls atomically', () => {
      const roll35 = makeRoll({ id: 'r-35', code: '35-2026-001' });
      const roll120 = makeRoll({
        id: 'r-120',
        code: '120-2026-002',
        formatId: 'fmt-120',
        formatCategory: 'Formato Medio 120',
      });

      const created = createDevSession(
        'dev-run',
        makeBaseInput({ filmRollIds: [roll35.id, roll120.id] }),
        ['s1', 's2'],
        {
          filmRolls: [roll35, roll120],
          filmStocks: [stockBw],
          processes: [procBw],
          formulas: [formulaD76],
          existingDevSessions: [],
        },
        NOW_MS,
        NOW_ISO,
      );

      const running = startDevTimer(created.devSession, NOW_MS, NOW_ISO);
      const endMs = NOW_MS + 42_500;
      const endIso = '2026-12-29T10:00:42.500Z';

      const completed = completeDevSession(
        running,
        '  Negativos limpios  ',
        created.updatedRolls,
        endMs,
        endIso,
      );

      expect(completed.devSession.status).toBe('Completada');
      expect(completed.devSession.timerState).toBeNull();
      expect(completed.devSession.resultNotes).toBe('Negativos limpios');
      expect(completed.devSession.completedAt).toBe(endIso);
      expect(completed.devSession.steps[0]?.status).toBe('Completado');
      expect(completed.devSession.steps[0]?.actualDurationMs).toBe(42_500);
      expect(completed.updatedRolls.map((r) => r.status)).toEqual([
        'Revelado',
        'Revelado',
      ]);
    });

    it('completes a paused timer session using accumulated elapsed ms', () => {
      const roll = makeRoll();
      const created = createDevSession(
        'dev-paused',
        makeBaseInput({ filmRollIds: [roll.id] }),
        ['s1', 's2'],
        {
          filmRolls: [roll],
          filmStocks: [stockBw],
          processes: [procBw],
          formulas: [formulaD76],
          existingDevSessions: [],
        },
        NOW_MS,
        NOW_ISO,
      );

      const pausedWithAccumulated: DevSession = {
        ...created.devSession,
        timerState: {
          activeStepIndex: 0,
          segmentStartedAtMs: null,
          accumulatedBeforeSegmentMs: 12_000,
          lastUpdatedAtMs: NOW_MS + 12_000,
        },
      };

      const completed = completeDevSession(
        pausedWithAccumulated,
        'Ok',
        created.updatedRolls,
        NOW_MS + 60_000,
        NOW_ISO,
      );

      expect(completed.devSession.steps[0]?.actualDurationMs).toBe(12_000);
      expect(completed.devSession.steps[0]?.status).toBe('Completado');
      expect(completed.updatedRolls[0]?.status).toBe('Revelado');
    });

    it('throws InvalidStateTransitionError if session is already completed', () => {
      const roll = makeRoll();
      const manual = createDevSession(
        'dev-done',
        makeBaseInput({ mode: 'Manual', filmRollIds: [roll.id] }),
        ['s1', 's2'],
        {
          filmRolls: [roll],
          filmStocks: [stockBw],
          processes: [procBw],
          formulas: [formulaD76],
          existingDevSessions: [],
        },
        NOW_MS,
        NOW_ISO,
      );

      expect(() =>
        completeDevSession(manual.devSession, 'Again', manual.updatedRolls, NOW_MS, NOW_ISO),
      ).toThrowError(InvalidStateTransitionError);
    });
  });
});
