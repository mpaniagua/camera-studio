// src/domain/seedData.test.ts

import { describe, expect, it } from 'vitest';
import { createEmptyDataset, createSeedDataset } from './seedData';
import type { DatasetEntityKey } from './types';

const NOW_ISO = '2026-12-29T05:00:00.000Z';

const ALL_DATASET_KEYS: readonly DatasetEntityKey[] = [
  'negativeFormats',
  'lensMounts',
  'accessoryTypes',
  'filmManufacturers',
  'filmStocks',
  'devProcesses',
  'devFormulas',
  'suppliers',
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

const MASTER_KEYS: readonly DatasetEntityKey[] = [
  'negativeFormats',
  'lensMounts',
  'accessoryTypes',
  'filmManufacturers',
  'filmStocks',
  'devProcesses',
  'devFormulas',
];

const OPERATIONAL_KEYS: readonly DatasetEntityKey[] = [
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

describe('seedData (REQ-001, REQ-045)', () => {
  it('createEmptyDataset devuelve las 17 colecciones como arreglos vacíos', () => {
    const empty = createEmptyDataset();
    expect(ALL_DATASET_KEYS).toHaveLength(17);
    expect(Object.keys(empty).sort()).toEqual([...ALL_DATASET_KEYS].sort());
    for (const key of ALL_DATASET_KEYS) {
      expect(empty[key]).toEqual([]);
    }
    expect(empty.suppliers).toEqual([]);
  });

  it('createSeedDataset genera exactamente los conteos esperados de catálogos maestros e inicia suppliers vacío', () => {
    const seed = createSeedDataset(NOW_ISO);
    expect(seed.negativeFormats).toHaveLength(16);
    expect(seed.lensMounts).toHaveLength(12);
    expect(seed.accessoryTypes).toHaveLength(8);
    expect(seed.filmManufacturers).toHaveLength(10);
    expect(seed.devProcesses).toHaveLength(4);
    expect(seed.filmStocks).toHaveLength(13);
    expect(seed.devFormulas).toHaveLength(5);
    expect(seed.suppliers).toEqual([]);
  });

  it('todas las colecciones operativas inician vacías', () => {
    const seed = createSeedDataset(NOW_ISO);
    for (const key of OPERATIONAL_KEYS) {
      expect(seed[key]).toEqual([]);
    }
  });

  it('todos los registros maestros son Activos, usan IDs seed-* deterministas y únicos y timestamps inyectados', () => {
    const seedA = createSeedDataset(NOW_ISO);
    const seedB = createSeedDataset(NOW_ISO);
    expect(seedA).toEqual(seedB);

    for (const key of MASTER_KEYS) {
      const collection = seedA[key] as readonly {
        readonly id: string;
        readonly status: string;
        readonly createdAt: string;
        readonly updatedAt: string;
      }[];
      const ids = collection.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const item of collection) {
        expect(item.id.startsWith('seed-')).toBe(true);
        expect(item.status).toBe('Activo');
        expect(item.createdAt).toBe(NOW_ISO);
        expect(item.updatedAt).toBe(NOW_ISO);
      }
    }
  });

  it('mantiene 100% de integridad referencial en filmStocks y devFormulas', () => {
    const seed = createSeedDataset(NOW_ISO);
    const manufacturerIds = new Set(seed.filmManufacturers.map((m) => m.id));
    const processIds = new Set(seed.devProcesses.map((p) => p.id));

    for (const stock of seed.filmStocks) {
      expect(manufacturerIds.has(stock.manufacturerId)).toBe(true);
      expect(processIds.has(stock.recommendedProcessId)).toBe(true);
    }

    for (const formula of seed.devFormulas) {
      expect(processIds.has(formula.processId)).toBe(true);
    }
  });

  it('cumple reglas de Gran Formato (cap 1) y Digital (codePrefix null, standardCapacity null)', () => {
    const seed = createSeedDataset(NOW_ISO);
    const largeFormats = seed.negativeFormats.filter((f) => f.category === 'Gran Formato');
    const digitalFormats = seed.negativeFormats.filter((f) => f.category === 'Digital');
    const rollFormats = seed.negativeFormats.filter(
      (f) => f.category === '35mm' || f.category === 'Formato Medio 120',
    );

    expect(largeFormats).toHaveLength(3);
    for (const fmt of largeFormats) {
      expect(fmt.standardCapacity).toBe(1);
      expect(fmt.codePrefix).toBeTruthy();
    }

    expect(digitalFormats).toHaveLength(4);
    for (const fmt of digitalFormats) {
      expect(fmt.codePrefix).toBeNull();
      expect(fmt.standardCapacity).toBeNull();
    }

    expect(rollFormats).toHaveLength(9);
    for (const fmt of rollFormats) {
      expect(fmt.codePrefix).toBeTruthy();
      expect(fmt.standardCapacity).toBeGreaterThan(0);
    }
  });

  it('cumple invariantes de pasos y agitationConfig en todas las fórmulas y Kodak D-76 tiene 5 pasos', () => {
    const seed = createSeedDataset(NOW_ISO);

    for (const formula of seed.devFormulas) {
      expect(formula.steps.length).toBeGreaterThanOrEqual(1);
      const stepIds = formula.steps.map((s) => s.id);
      expect(new Set(stepIds).size).toBe(stepIds.length);

      formula.steps.forEach((step, idx) => {
        expect(step.order).toBe(idx + 1);
        expect(step.durationSeconds).toBeGreaterThan(0);
        expect(Number.isInteger(step.durationSeconds)).toBe(true);

        if (step.agitationConfig !== null) {
          const { initialSeconds, intervalSeconds, durationSeconds } = step.agitationConfig;
          expect(initialSeconds).toBeGreaterThanOrEqual(0);
          expect(intervalSeconds).toBeGreaterThanOrEqual(0);
          expect(durationSeconds).toBeGreaterThanOrEqual(0);
          if (intervalSeconds === 0) {
            expect(durationSeconds).toBe(0);
          } else {
            expect(durationSeconds).toBeLessThanOrEqual(intervalSeconds);
          }
        }
      });
    }

    const d76 = seed.devFormulas.find((f) => f.name === 'Kodak D-76 (1+1)');
    expect(d76).toBeDefined();
    expect(d76?.steps).toHaveLength(5);
    const d76DevelopStep = d76?.steps.find((s) => s.name === 'Revelado');
    expect(d76DevelopStep?.agitationConfig).toEqual({
      initialSeconds: 30,
      intervalSeconds: 60,
      durationSeconds: 10,
    });
  });

  it('filmStocks solo contienen categorías analógicas válidas sin duplicados e ISO positivo', () => {
    const seed = createSeedDataset(NOW_ISO);
    const allowedCategories = new Set(['35mm', 'Formato Medio 120', 'Gran Formato']);

    for (const stock of seed.filmStocks) {
      expect(stock.nominalIso).toBeGreaterThan(0);
      expect(Number.isInteger(stock.nominalIso)).toBe(true);
      expect(stock.availableCategories.length).toBeGreaterThan(0);
      expect(new Set(stock.availableCategories).size).toBe(stock.availableCategories.length);

      for (const category of stock.availableCategories) {
        expect(allowedCategories.has(category)).toBe(true);
        expect(category).not.toBe('Digital');
      }
    }
  });
});
