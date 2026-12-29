import { getKitLensIds, validateKitComposition } from './kitRules';
import { BACKUP_SCHEMA_VERSION } from './types';
import type {
  BackupFile,
  BackupValidationResult,
  CameraBody,
  CameraStudioDataset,
  CodeSequence,
  DatasetEntityKey,
  EntityId,
  FilmRoll,
  FilmRollStatus,
  IsoTimestamp,
  Kit,
  PhotoSession,
  RecordStatus,
  SupplierCategory,
} from './types';

const ISO_8601_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const ROLL_CODE_PATTERN = /^([A-Z0-9]+)-(\d{4})-(\d{3,})$/;

const DATASET_ENTITY_KEYS: readonly DatasetEntityKey[] = [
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

const ID_ENTITY_KEYS: readonly Exclude<DatasetEntityKey, 'codeSequences'>[] = [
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
  'filmRolls',
  'photoSessions',
  'exposures',
  'devSessions',
];

const VALID_FILM_ROLL_STATUSES: ReadonlySet<string> = new Set<FilmRollStatus>([
  'En Stock',
  'Cargado',
  'Expuesto (Por revelar)',
  'Revelado',
  'Archivado',
]);

const VALID_RECORD_STATUSES: ReadonlySet<string> = new Set<RecordStatus>([
  'Activo',
  'Archivado',
]);

const VALID_SUPPLIER_CATEGORIES: ReadonlySet<string> =
  new Set<SupplierCategory>([
    'Equipo',
    'Película',
    'Química',
    'Laboratorio',
    'Servicio / Reparación',
    'Otro',
  ]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoTimestamp(value: unknown): value is IsoTimestamp {
  if (typeof value !== 'string' || !ISO_8601_PATTERN.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function invalidResult(errors: readonly string[]): BackupValidationResult {
  return {
    valid: false,
    errors,
    summary: null,
    backup: null,
  };
}

/**
 * Construye el envoltorio oficial de respaldo JSON (`BackupFile`) con versión de esquema,
 * nombre de aplicación, marca temporal ISO 8601 UTC y el conjunto completo de datos.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1), REQ-044 (AC-044.1), NFR-007, NFR-009
 */
export function createBackupFile(
  dataset: CameraStudioDataset,
  exportedAt: IsoTimestamp,
): BackupFile {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appName: 'Camera Studio',
    exportedAt,
    data: dataset,
  };
}

/**
 * Serializa un archivo de respaldo `BackupFile` a texto JSON legible.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1), REQ-044 (AC-044.1), NFR-007, NFR-009
 */
export function serializeBackupFile(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2);
}

/**
 * Analiza y valida exhaustivamente una cadena JSON de respaldo antes de restaurar datos locales (INV-09).
 * Acepta `schemaVersion` 1 (retrocompatible: normaliza `suppliers: []` si falta) y 2 (`BACKUP_SCHEMA_VERSION`).
 * Nunca lanza excepciones; devuelve siempre un `BackupValidationResult` con errores descriptivos en español.
 * @see REQ-042 (AC-042.1), REQ-043 (AC-043.1), REQ-044 (AC-044.1), REQ-045 (AC-045.4), NFR-007, NFR-009
 */
export function parseAndValidateBackupJson(rawJson: string): BackupValidationResult {
  const errors: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return invalidResult([
      'La sintaxis del archivo JSON es inválida o está corrupta.',
    ]);
  }

  if (!isPlainObject(parsed)) {
    return invalidResult([
      'La raíz del archivo de respaldo debe ser un objeto JSON válido.',
    ]);
  }

  if (parsed.appName !== 'Camera Studio') {
    errors.push(
      `El campo "appName" debe ser "Camera Studio" (se recibió ${JSON.stringify(parsed.appName)}).`,
    );
  }

  const rawSchemaVersion = parsed.schemaVersion;
  const isV1 = rawSchemaVersion === 1;
  const isV2 = rawSchemaVersion === BACKUP_SCHEMA_VERSION;
  if (!isV1 && !isV2) {
    errors.push(
      `Versión de esquema no compatible: se esperaba 1 o ${BACKUP_SCHEMA_VERSION} y se recibió ${JSON.stringify(rawSchemaVersion)}.`,
    );
  }

  if (!isValidIsoTimestamp(parsed.exportedAt)) {
    errors.push(
      `La marca temporal "exportedAt" no es una fecha ISO 8601 válida (${JSON.stringify(parsed.exportedAt)}).`,
    );
  }

  const rawData = parsed.data;
  if (!isPlainObject(rawData)) {
    errors.push(
      'El archivo de respaldo debe incluir un objeto "data" con todas las colecciones de dominio.',
    );
    return invalidResult(errors);
  }

  const normalizedData: Record<string, unknown> =
    isV1 && rawData.suppliers === undefined
      ? { ...rawData, suppliers: [] }
      : rawData;

  let hasMissingCollection = false;
  for (const key of DATASET_ENTITY_KEYS) {
    const value = normalizedData[key];
    if (!Array.isArray(value)) {
      errors.push(`La colección "${key}" falta o no es un arreglo válido.`);
      hasMissingCollection = true;
      continue;
    }
    for (let i = 0; i < value.length; i++) {
      if (!isPlainObject(value[i])) {
        errors.push(
          `El elemento en la posición ${i} de "${key}" no es un objeto válido.`,
        );
        hasMissingCollection = true;
      }
    }
  }

  if (hasMissingCollection) {
    return invalidResult(errors);
  }

  const dataset = normalizedData as unknown as CameraStudioDataset;

  // 4. Unicidad de IDs en las 15 colecciones de entidades
  for (const key of ID_ENTITY_KEYS) {
    const seenIds = new Set<string>();
    const items = dataset[key] as readonly { readonly id: unknown }[];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || !isNonEmptyString(item.id)) {
        errors.push(
          `El registro en la posición ${i} de "${key}" no tiene un identificador "id" válido.`,
        );
        continue;
      }
      if (seenIds.has(item.id)) {
        errors.push(
          `Identificador duplicado "${item.id}" en la colección "${key}".`,
        );
      } else {
        seenIds.add(item.id);
      }
    }
  }

  // Unicidad de key en codeSequences
  const sequenceMap = new Map<string, CodeSequence>();
  for (let i = 0; i < dataset.codeSequences.length; i++) {
    const seq = dataset.codeSequences[i];
    if (!seq || !isNonEmptyString(seq.key)) {
      errors.push(
        `La secuencia en la posición ${i} de "codeSequences" no tiene una clave "key" válida.`,
      );
      continue;
    }
    if (sequenceMap.has(seq.key)) {
      errors.push(
        `Clave de secuencia duplicada "${seq.key}" en "codeSequences".`,
      );
    } else {
      sequenceMap.set(seq.key, seq);
    }
  }

  // Unicidad de code en filmRolls
  const seenRollCodes = new Set<string>();
  for (const roll of dataset.filmRolls) {
    if (!isNonEmptyString(roll.code)) {
      errors.push(
        `El rollo/placa "${roll.id}" no tiene un código "code" válido.`,
      );
      continue;
    }
    if (seenRollCodes.has(roll.code)) {
      errors.push(
        `Código de rollo/placa duplicado "${roll.code}" en "filmRolls".`,
      );
    } else {
      seenRollCodes.add(roll.code);
    }
  }

  // Unicidad de (sessionId, frameNumber) en exposures
  const seenSessionFrames = new Set<string>();
  for (const exposure of dataset.exposures) {
    const compositeKey = `${exposure.sessionId}::${exposure.frameNumber}`;
    if (seenSessionFrames.has(compositeKey)) {
      errors.push(
        `Exposición duplicada: el fotograma #${exposure.frameNumber} ya existe en la sesión "${exposure.sessionId}".`,
      );
    } else {
      seenSessionFrames.add(compositeKey);
    }
  }

  // Índices en memoria para verificación O(1) de integridad referencial e invariantes
  const negativeFormatIds = new Set<EntityId>(
    dataset.negativeFormats.map((item) => item.id),
  );
  const lensMountIds = new Set<EntityId>(
    dataset.lensMounts.map((item) => item.id),
  );
  const accessoryTypeIds = new Set<EntityId>(
    dataset.accessoryTypes.map((item) => item.id),
  );
  const manufacturerIds = new Set<EntityId>(
    dataset.filmManufacturers.map((item) => item.id),
  );
  const filmStockIds = new Set<EntityId>(
    dataset.filmStocks.map((item) => item.id),
  );
  const devProcessIds = new Set<EntityId>(
    dataset.devProcesses.map((item) => item.id),
  );
  const devFormulaIds = new Set<EntityId>(
    dataset.devFormulas.map((item) => item.id),
  );
  const bodyMap = new Map<EntityId, CameraBody>();
  for (const body of dataset.cameraBodies) {
    bodyMap.set(body.id, body);
  }
  const lensIds = new Set<EntityId>(dataset.lenses.map((item) => item.id));
  const accessoryIds = new Set<EntityId>(
    dataset.accessories.map((item) => item.id),
  );
  const kitMap = new Map<EntityId, Kit>();
  const kitLensIdSetMap = new Map<EntityId, Set<EntityId>>();
  for (const kit of dataset.kits) {
    kitMap.set(kit.id, kit);
    kitLensIdSetMap.set(kit.id, new Set<EntityId>(getKitLensIds(kit)));
  }
  const rollMap = new Map<EntityId, FilmRoll>();
  for (const roll of dataset.filmRolls) {
    rollMap.set(roll.id, roll);
  }
  const sessionMap = new Map<EntityId, PhotoSession>();
  for (const session of dataset.photoSessions) {
    sessionMap.set(session.id, session);
  }
  const devSessionIds = new Set<EntityId>(
    dataset.devSessions.map((item) => item.id),
  );

  // 5. Integridad referencial completa
  for (const stock of dataset.filmStocks) {
    if (!manufacturerIds.has(stock.manufacturerId)) {
      errors.push(
        `El tipo de película "${stock.id}" referencia un fabricante inexistente ("${stock.manufacturerId}").`,
      );
    }
    if (!devProcessIds.has(stock.recommendedProcessId)) {
      errors.push(
        `El tipo de película "${stock.id}" referencia un proceso recomendado inexistente ("${stock.recommendedProcessId}").`,
      );
    }
  }

  for (const formula of dataset.devFormulas) {
    if (!devProcessIds.has(formula.processId)) {
      errors.push(
        `La fórmula "${formula.id}" referencia un proceso inexistente ("${formula.processId}").`,
      );
    }
  }

  // Validación estructural de proveedores (@see REQ-045, AC-045.4)
  for (let i = 0; i < dataset.suppliers.length; i++) {
    const supplier = dataset.suppliers[i];
    if (!supplier) {
      continue;
    }
    const label = isNonEmptyString(supplier.id) ? `"${supplier.id}"` : `en posición ${i}`;
    if (!isNonEmptyString(supplier.name)) {
      errors.push(
        `El proveedor ${label} no tiene un nombre "name" válido.`,
      );
    }
    if (!Array.isArray(supplier.categories)) {
      errors.push(
        `El proveedor ${label} tiene un campo "categories" inválido (se esperaba un arreglo).`,
      );
    } else {
      const seenCategories = new Set<string>();
      for (const category of supplier.categories) {
        if (typeof category !== 'string' || !VALID_SUPPLIER_CATEGORIES.has(category)) {
          errors.push(
            `El proveedor ${label} tiene una categoría no válida: ${JSON.stringify(category)}.`,
          );
          continue;
        }
        if (seenCategories.has(category)) {
          errors.push(
            `El proveedor ${label} tiene la categoría duplicada "${category}".`,
          );
        } else {
          seenCategories.add(category);
        }
      }
    }
    if (typeof supplier.contactInfo !== 'string') {
      errors.push(
        `El proveedor ${label} tiene un campo "contactInfo" inválido (se esperaba texto).`,
      );
    }
    if (typeof supplier.address !== 'string') {
      errors.push(
        `El proveedor ${label} tiene un campo "address" inválido (se esperaba texto).`,
      );
    }
    if (typeof supplier.website !== 'string') {
      errors.push(
        `El proveedor ${label} tiene un campo "website" inválido (se esperaba texto).`,
      );
    }
    if (typeof supplier.notes !== 'string') {
      errors.push(
        `El proveedor ${label} tiene un campo "notes" inválido (se esperaba texto).`,
      );
    }
    if (typeof supplier.status !== 'string' || !VALID_RECORD_STATUSES.has(supplier.status)) {
      errors.push(
        `El proveedor ${label} tiene un estado no válido: ${JSON.stringify(supplier.status)}.`,
      );
    }
    if (!isValidIsoTimestamp(supplier.createdAt)) {
      errors.push(
        `El proveedor ${label} tiene una marca temporal "createdAt" inválida (${JSON.stringify(supplier.createdAt)}).`,
      );
    }
    if (!isValidIsoTimestamp(supplier.updatedAt)) {
      errors.push(
        `El proveedor ${label} tiene una marca temporal "updatedAt" inválida (${JSON.stringify(supplier.updatedAt)}).`,
      );
    }
  }

  for (const body of dataset.cameraBodies) {
    if (!Array.isArray(body.compatibleFormatIds)) {
      errors.push(
        `El cuerpo "${body.id}" tiene un campo "compatibleFormatIds" inválido (se esperaba un arreglo).`,
      );
    } else {
      for (const formatId of body.compatibleFormatIds) {
        if (!negativeFormatIds.has(formatId)) {
          errors.push(
            `El cuerpo "${body.id}" referencia un formato compatible inexistente ("${formatId}").`,
          );
        }
      }
    }
    if (body.mountId !== null && !lensMountIds.has(body.mountId)) {
      errors.push(
        `El cuerpo "${body.id}" referencia una montura inexistente ("${body.mountId}").`,
      );
    }
  }

  for (const lens of dataset.lenses) {
    if (!lensMountIds.has(lens.mountId)) {
      errors.push(
        `El lente "${lens.id}" referencia una montura inexistente ("${lens.mountId}").`,
      );
    }
  }

  for (const accessory of dataset.accessories) {
    if (!accessoryTypeIds.has(accessory.accessoryTypeId)) {
      errors.push(
        `El accesorio "${accessory.id}" referencia un tipo de accesorio inexistente ("${accessory.accessoryTypeId}").`,
      );
    }
    if (!Array.isArray(accessory.compatibleBodyIds)) {
      errors.push(
        `El accesorio "${accessory.id}" tiene un campo "compatibleBodyIds" inválido (se esperaba un arreglo).`,
      );
      continue;
    }
    for (const bodyId of accessory.compatibleBodyIds) {
      if (!bodyMap.has(bodyId)) {
        errors.push(
          `El accesorio "${accessory.id}" referencia un cuerpo compatible inexistente ("${bodyId}").`,
        );
      }
    }
  }

  for (const kit of dataset.kits) {
    if (!bodyMap.has(kit.bodyId)) {
      errors.push(
        `El kit "${kit.id}" referencia un cuerpo inexistente ("${kit.bodyId}").`,
      );
    }
    if (kit.defaultLensId !== null && !lensIds.has(kit.defaultLensId)) {
      errors.push(
        `El kit "${kit.id}" referencia un lente por defecto inexistente ("${kit.defaultLensId}").`,
      );
    }
    if (!Array.isArray(kit.additionalLensIds)) {
      errors.push(
        `El kit "${kit.id}" tiene un campo "additionalLensIds" inválido (se esperaba un arreglo).`,
      );
    } else {
      for (const lensId of kit.additionalLensIds) {
        if (!lensIds.has(lensId)) {
          errors.push(
            `El kit "${kit.id}" referencia un lente adicional inexistente ("${lensId}").`,
          );
        }
      }
    }
    if (!Array.isArray(kit.accessoryIds)) {
      errors.push(
        `El kit "${kit.id}" tiene un campo "accessoryIds" inválido (se esperaba un arreglo).`,
      );
    } else {
      for (const accessoryId of kit.accessoryIds) {
        if (!accessoryIds.has(accessoryId)) {
          errors.push(
            `El kit "${kit.id}" referencia un accesorio inexistente ("${accessoryId}").`,
          );
        }
      }
    }
  }

  for (const roll of dataset.filmRolls) {
    if (!filmStockIds.has(roll.filmStockId)) {
      errors.push(
        `El rollo/placa "${roll.id}" referencia un tipo de película inexistente ("${roll.filmStockId}").`,
      );
    }
    if (!negativeFormatIds.has(roll.formatId)) {
      errors.push(
        `El rollo/placa "${roll.id}" referencia un formato inexistente ("${roll.formatId}").`,
      );
    }
    if (roll.sessionId !== null && !sessionMap.has(roll.sessionId)) {
      errors.push(
        `El rollo/placa "${roll.id}" referencia una sesión inexistente ("${roll.sessionId}").`,
      );
    }
    if (roll.devSessionId !== null && !devSessionIds.has(roll.devSessionId)) {
      errors.push(
        `El rollo/placa "${roll.id}" referencia una sesión de revelado inexistente ("${roll.devSessionId}").`,
      );
    }
  }

  for (const session of dataset.photoSessions) {
    if (!kitMap.has(session.kitId)) {
      errors.push(
        `La sesión "${session.id}" referencia un kit inexistente ("${session.kitId}").`,
      );
    }
    if (!bodyMap.has(session.bodyId)) {
      errors.push(
        `La sesión "${session.id}" referencia un cuerpo inexistente ("${session.bodyId}").`,
      );
    }
    if (session.filmRollId !== null && !rollMap.has(session.filmRollId)) {
      errors.push(
        `La sesión "${session.id}" referencia un rollo/placa inexistente ("${session.filmRollId}").`,
      );
    }
    if (
      session.frameFormatId !== null &&
      !negativeFormatIds.has(session.frameFormatId)
    ) {
      errors.push(
        `La sesión "${session.id}" referencia un formato de cuadro inexistente ("${session.frameFormatId}").`,
      );
    }
  }

  for (const exposure of dataset.exposures) {
    if (!sessionMap.has(exposure.sessionId)) {
      errors.push(
        `La exposición "${exposure.id}" referencia una sesión inexistente ("${exposure.sessionId}").`,
      );
    }
    if (exposure.lensId !== null && !lensIds.has(exposure.lensId)) {
      errors.push(
        `La exposición "${exposure.id}" referencia un lente inexistente ("${exposure.lensId}").`,
      );
    }
  }

  for (const devSession of dataset.devSessions) {
    if (!devProcessIds.has(devSession.processId)) {
      errors.push(
        `La sesión de revelado "${devSession.id}" referencia un proceso inexistente ("${devSession.processId}").`,
      );
    }
    if (!devFormulaIds.has(devSession.formulaId)) {
      errors.push(
        `La sesión de revelado "${devSession.id}" referencia una fórmula inexistente ("${devSession.formulaId}").`,
      );
    }
    if (!Array.isArray(devSession.filmRollIds)) {
      errors.push(
        `La sesión de revelado "${devSession.id}" tiene un campo "filmRollIds" inválido (se esperaba un arreglo).`,
      );
      continue;
    }
    for (const rollId of devSession.filmRollIds) {
      if (!rollMap.has(rollId)) {
        errors.push(
          `La sesión de revelado "${devSession.id}" referencia un rollo/placa inexistente ("${rollId}").`,
        );
      }
    }
  }

  // 6. Invariantes de dominio críticos

  // INV-01: Formato de código, estado oficial y consistencia con codeSequences
  const maxSeqByKey = new Map<string, number>();
  for (const roll of dataset.filmRolls) {
    if (!VALID_FILM_ROLL_STATUSES.has(roll.status)) {
      errors.push(
        `El rollo/placa "${roll.code}" tiene un estado no válido: "${String(roll.status)}".`,
      );
    }

    if (typeof roll.code !== 'string') {
      continue;
    }

    const match = ROLL_CODE_PATTERN.exec(roll.code);
    if (!match) {
      errors.push(
        `El código de rollo/placa "${roll.code}" no cumple el formato "{PREFIJO}-{AÑO}-{NNN}" (INV-01).`,
      );
      continue;
    }

    const prefix = match[1];
    const yearStr = match[2];
    const seqStr = match[3];
    if (prefix === undefined || yearStr === undefined || seqStr === undefined) {
      continue;
    }

    const seqNum = Number.parseInt(seqStr, 10);
    const seqKey = `${prefix}:${yearStr}`;
    const currentMax = maxSeqByKey.get(seqKey) ?? 0;
    if (seqNum > currentMax) {
      maxSeqByKey.set(seqKey, seqNum);
    }
  }

  for (const [seqKey, maxEmitted] of maxSeqByKey.entries()) {
    const sequence = sequenceMap.get(seqKey);
    if (!sequence) {
      errors.push(
        `Falta la secuencia "${seqKey}" en "codeSequences" para cubrir los códigos emitidos hasta ${maxEmitted} (INV-01).`,
      );
    } else if (sequence.lastNumber < maxEmitted) {
      errors.push(
        `La secuencia "${seqKey}" tiene lastNumber (${sequence.lastNumber}) menor que el código emitido (${maxEmitted}) (INV-01).`,
      );
    }
  }

  // INV-02 & INV-06: Unicidad 1:1 de filmRollId y coherencia digital/analógica en sesiones
  const rollUsedBySession = new Map<EntityId, EntityId>();
  for (const session of dataset.photoSessions) {
    const body = bodyMap.get(session.bodyId);
    if (body && body.technology !== session.type) {
      errors.push(
        `La sesión "${session.id}" tiene tipo "${session.type}" que no coincide con la tecnología "${body.technology}" de su cuerpo "${body.id}" (INV-06).`,
      );
    }

    if (session.type === 'Digital') {
      if (session.filmRollId !== null) {
        errors.push(
          `La sesión digital "${session.id}" no puede tener película asociada (filmRollId="${session.filmRollId}") (INV-06).`,
        );
      }
    } else if (session.type === 'Analógica') {
      if (session.filmRollId === null) {
        errors.push(
          `La sesión analógica "${session.id}" debe tener un rollo/placa asociado (filmRollId obligatorio) (INV-02/INV-06).`,
        );
      } else {
        const previousSessionId = rollUsedBySession.get(session.filmRollId);
        if (previousSessionId !== undefined) {
          errors.push(
            `El rollo/placa "${session.filmRollId}" está asignado a más de una sesión analógica ("${previousSessionId}" y "${session.id}") (INV-02).`,
          );
        } else {
          rollUsedBySession.set(session.filmRollId, session.id);
        }
      }
    }
  }

  // INV-03: Placas/Chasis con expectedExposures === 1 y máximo 1 exposición Activa
  const activeExposureCountBySession = new Map<EntityId, number>();
  for (const exposure of dataset.exposures) {
    if (exposure.status === 'Activa') {
      activeExposureCountBySession.set(
        exposure.sessionId,
        (activeExposureCountBySession.get(exposure.sessionId) ?? 0) + 1,
      );
    }
  }

  for (const roll of dataset.filmRolls) {
    if (roll.modality === 'Placa/Chasis') {
      if (roll.expectedExposures !== 1) {
        errors.push(
          `La placa/chasis "${roll.code}" debe tener expectedExposures igual a 1 (se recibió ${roll.expectedExposures}) (INV-03).`,
        );
      }
      if (roll.sessionId !== null) {
        const activeCount = activeExposureCountBySession.get(roll.sessionId) ?? 0;
        if (activeCount > 1) {
          errors.push(
            `La placa/chasis "${roll.code}" en la sesión "${roll.sessionId}" tiene ${activeCount} exposiciones activas (máximo permitido: 1) (INV-03).`,
          );
        }
      }
    }
  }

  // INV-04: Validación estructural estricta de Kits (permitiendo entidades archivadas)
  for (const kit of dataset.kits) {
    if (
      typeof kit.name !== 'string' ||
      !Array.isArray(kit.additionalLensIds) ||
      !Array.isArray(kit.accessoryIds)
    ) {
      errors.push(
        `Kit "${kit.id}" inválido (INV-04): estructura de campos incompleta o incorrecta.`,
      );
      continue;
    }
    try {
      validateKitComposition(
        {
          name: kit.name,
          bodyId: kit.bodyId,
          defaultLensId: kit.defaultLensId,
          additionalLensIds: kit.additionalLensIds,
          accessoryIds: kit.accessoryIds,
          notes: kit.notes,
        },
        {
          bodies: dataset.cameraBodies,
          lenses: dataset.lenses,
          accessories: dataset.accessories,
          requireActiveEntities: false,
        },
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(`Kit "${kit.id}" inválido (INV-04): ${detail}`);
    }
  }

  // INV-05: Lente de cada exposición perteneciente al Kit o null si es lente fijo
  for (const exposure of dataset.exposures) {
    const session = sessionMap.get(exposure.sessionId);
    if (!session) {
      continue;
    }
    const body = bodyMap.get(session.bodyId);
    const kitLensSet = kitLensIdSetMap.get(session.kitId);
    if (!body || !kitLensSet) {
      continue;
    }

    if (!body.interchangeableLens) {
      if (exposure.lensId !== null) {
        errors.push(
          `La exposición "${exposure.id}" corresponde a un cuerpo de lente fijo ("${body.id}") y debe tener lensId null (INV-05).`,
        );
      }
    } else if (exposure.lensId === null) {
      errors.push(
        `La exposición "${exposure.id}" corresponde a un cuerpo de lentes intercambiables ("${body.id}") y requiere un lensId perteneciente al kit (INV-05).`,
      );
    } else if (!kitLensSet.has(exposure.lensId)) {
      errors.push(
        `La exposición "${exposure.id}" utiliza el lente "${exposure.lensId}" que no pertenece al kit "${session.kitId}" (INV-05).`,
      );
    }
  }

  if (errors.length > 0) {
    return invalidResult(errors);
  }

  const counts: Record<DatasetEntityKey, number> = {
    negativeFormats: dataset.negativeFormats.length,
    lensMounts: dataset.lensMounts.length,
    accessoryTypes: dataset.accessoryTypes.length,
    filmManufacturers: dataset.filmManufacturers.length,
    filmStocks: dataset.filmStocks.length,
    devProcesses: dataset.devProcesses.length,
    devFormulas: dataset.devFormulas.length,
    suppliers: dataset.suppliers.length,
    cameraBodies: dataset.cameraBodies.length,
    lenses: dataset.lenses.length,
    accessories: dataset.accessories.length,
    kits: dataset.kits.length,
    codeSequences: dataset.codeSequences.length,
    filmRolls: dataset.filmRolls.length,
    photoSessions: dataset.photoSessions.length,
    exposures: dataset.exposures.length,
    devSessions: dataset.devSessions.length,
  };

  let totalRecords = 0;
  for (const key of DATASET_ENTITY_KEYS) {
    totalRecords += counts[key];
  }

  const resolvedSchemaVersion = isV1 ? 1 : BACKUP_SCHEMA_VERSION;
  const backup: BackupFile = {
    schemaVersion: resolvedSchemaVersion,
    appName: 'Camera Studio',
    exportedAt: parsed.exportedAt as IsoTimestamp,
    data: dataset,
  };

  return {
    valid: true,
    errors: [],
    summary: {
      schemaVersion: resolvedSchemaVersion,
      exportedAt: backup.exportedAt,
      counts,
      totalRecords,
    },
    backup,
  };
}
