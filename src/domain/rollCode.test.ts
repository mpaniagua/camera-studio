import { describe, expect, it } from 'vitest';
import type { CodeSequence } from './types';
import { ValidationError } from './errors';
import {
  allocateNextRollCode,
  buildSequenceKey,
  formatRollCode,
  normalizeCodePrefix,
} from './rollCode';

describe('rollCode (INV-01, REQ-002, REQ-020)', () => {
  describe('normalizeCodePrefix', () => {
    it('recorta espacios y convierte a mayúsculas prefijos alfanuméricos válidos', () => {
      expect(normalizeCodePrefix(' 4x5 ')).toBe('4X5');
      expect(normalizeCodePrefix('35')).toBe('35');
      expect(normalizeCodePrefix('120')).toBe('120');
      expect(normalizeCodePrefix('8x10')).toBe('8X10');
    });

    it('rechaza prefijos vacíos o con caracteres no alfanuméricos con ValidationError', () => {
      expect(() => normalizeCodePrefix('')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('   ')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('4-5')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('4 5')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('4x5!')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('áéí')).toThrow(ValidationError);
      expect(() => normalizeCodePrefix('120_mm')).toThrow(ValidationError);
    });
  });

  describe('buildSequenceKey', () => {
    it('construye la clave determinista PREFIJO:AÑO normalizando el prefijo', () => {
      expect(buildSequenceKey('35', 2026)).toBe('35:2026');
      expect(buildSequenceKey(' 4x5 ', 2026)).toBe('4X5:2026');
    });

    it('rechaza años fuera de 1000..9999 o no enteros con ValidationError', () => {
      expect(() => buildSequenceKey('35', 99)).toThrow(ValidationError);
      expect(() => buildSequenceKey('35', 999)).toThrow(ValidationError);
      expect(() => buildSequenceKey('35', 10000)).toThrow(ValidationError);
      expect(() => buildSequenceKey('35', 2026.5)).toThrow(ValidationError);
      expect(() => buildSequenceKey('35', Number.NaN)).toThrow(ValidationError);
    });
  });

  describe('formatRollCode', () => {
    it('formatea con relleno de ceros a al menos 3 dígitos y sin truncar >= 1000 (AC-020.2)', () => {
      expect(formatRollCode('35', 2026, 1)).toBe('35-2026-001');
      expect(formatRollCode('4x5', 2026, 12)).toBe('4X5-2026-012');
      expect(formatRollCode('35', 2026, 999)).toBe('35-2026-999');
      expect(formatRollCode('35', 2026, 1000)).toBe('35-2026-1000');
      expect(formatRollCode('35', 2026, 12345)).toBe('35-2026-12345');
    });

    it('rechaza números secuenciales inválidos con ValidationError', () => {
      expect(() => formatRollCode('35', 2026, 0)).toThrow(ValidationError);
      expect(() => formatRollCode('35', 2026, -1)).toThrow(ValidationError);
      expect(() => formatRollCode('35', 2026, 1.5)).toThrow(ValidationError);
      expect(() => formatRollCode('35', 2026, Number.POSITIVE_INFINITY)).toThrow(ValidationError);
    });

    it('rechaza prefijos o años inválidos con ValidationError', () => {
      expect(() => formatRollCode('35-mm', 2026, 1)).toThrow(ValidationError);
      expect(() => formatRollCode('35', 99, 1)).toThrow(ValidationError);
    });
  });

  describe('allocateNextRollCode', () => {
    it('AC-019.1: asigna 35-2026-001 y lastNumber 1 cuando no hay secuencias previas', () => {
      const result = allocateNextRollCode('35', 2026, []);
      expect(result.code).toBe('35-2026-001');
      expect(result.updatedSequence).toEqual({
        key: '35:2026',
        prefix: '35',
        year: 2026,
        lastNumber: 1,
      });
    });

    it('AC-019.2: normaliza el prefijo en minúsculas a mayúsculas (4x5 -> 4X5-2026-001)', () => {
      const result = allocateNextRollCode('4x5', 2026, []);
      expect(result.code).toBe('4X5-2026-001');
      expect(result.updatedSequence).toEqual({
        key: '4X5:2026',
        prefix: '4X5',
        year: 2026,
        lastNumber: 1,
      });
    });

    it('AC-020.1: incrementa secuencias independientes por prefijo y año sin mutar el arreglo de entrada', () => {
      const initialSeq: CodeSequence = {
        key: '35:2026',
        prefix: '35',
        year: 2026,
        lastNumber: 2,
      };
      const existing: readonly CodeSequence[] = [initialSeq];
      const snapshot = existing.map((s) => ({ ...s }));

      const next35 = allocateNextRollCode('35', 2026, existing);
      expect(next35.code).toBe('35-2026-003');
      expect(next35.updatedSequence).toEqual({
        key: '35:2026',
        prefix: '35',
        year: 2026,
        lastNumber: 3,
      });

      const first120 = allocateNextRollCode('120', 2026, existing);
      expect(first120.code).toBe('120-2026-001');
      expect(first120.updatedSequence.key).toBe('120:2026');

      const nextYear35 = allocateNextRollCode('35', 2027, existing);
      expect(nextYear35.code).toBe('35-2027-001');
      expect(nextYear35.updatedSequence.key).toBe('35:2027');

      // Verificar inmutabilidad
      expect(existing).toEqual(snapshot);
      expect(initialSeq.lastNumber).toBe(2);
    });

    it('AC-020.2: avanza de 999 a 1000 sin truncar el código', () => {
      const existing: readonly CodeSequence[] = [
        { key: '35:2026', prefix: '35', year: 2026, lastNumber: 999 },
      ];
      const result = allocateNextRollCode('35', 2026, existing);
      expect(result.code).toBe('35-2026-1000');
      expect(result.updatedSequence.lastNumber).toBe(1000);
    });

    it('AC-002.2: cambiar el prefijo de 4X5 a 45 inicia secuencia independiente sin alterar 4X5:2026', () => {
      const existing: readonly CodeSequence[] = [
        { key: '4X5:2026', prefix: '4X5', year: 2026, lastNumber: 5 },
      ];
      const result = allocateNextRollCode('45', 2026, existing);
      expect(result.code).toBe('45-2026-001');
      expect(result.updatedSequence).toEqual({
        key: '45:2026',
        prefix: '45',
        year: 2026,
        lastNumber: 1,
      });
      expect(existing[0]?.lastNumber).toBe(5);
    });

    it('rechaza una secuencia existente con lastNumber negativo o no entero', () => {
      expect(() =>
        allocateNextRollCode('35', 2026, [
          { key: '35:2026', prefix: '35', year: 2026, lastNumber: -1 },
        ]),
      ).toThrow(ValidationError);

      expect(() =>
        allocateNextRollCode('35', 2026, [
          { key: '35:2026', prefix: '35', year: 2026, lastNumber: 1.2 },
        ]),
      ).toThrow(ValidationError);
    });
  });
});
