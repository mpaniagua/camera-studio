import { isRollCompatibleWithFrameFormat } from '../domain/filmRollRules';
import type {
  Accessory,
  AnalogFormatCategory,
  BodyTechnology,
  CameraBody,
  CameraStudioDataset,
  DevSession,
  EntityId,
  Exposure,
  FilmModality,
  FilmRoll,
  FilmRollStatus,
  FilmStock,
  Lens,
  NegativeFormat,
  PhotoSession,
  RecordStatus,
  SessionStatus,
} from '../domain/types';

/**
 * Filtros opcionales para listar y buscar sesiones fotográficas.
 * @see REQ-025 (AC-025.1), NFR-002
 */
export interface SessionFilters {
  readonly query?: string;
  readonly type?: BodyTechnology | 'all';
  readonly status?: SessionStatus | 'all';
  readonly kitId?: EntityId | 'all';
  readonly includeArchived?: boolean;
}

/**
 * Resumen ordenado de exposiciones de una sesión con conteo de activas y anuladas.
 * @see REQ-031, NFR-002
 */
export interface SessionExposuresSummary {
  readonly exposures: readonly Exposure[];
  readonly activeCount: number;
  readonly annulledCount: number;
}

/**
 * Filtros opcionales para consultar el inventario de rollos y placas.
 * @see REQ-024, NFR-002
 */
export interface RollFilters {
  readonly query?: string;
  readonly status?: FilmRollStatus | 'all';
  readonly filmStockId?: EntityId | 'all';
  readonly category?: AnalogFormatCategory | 'all';
  readonly modality?: FilmModality | 'all';
}

/**
 * Filtros opcionales para consultar el inventario de equipo propio.
 * @see REQ-013, NFR-002
 */
export interface GearFilters {
  readonly query?: string;
  readonly status?: RecordStatus | 'all';
  readonly technology?: BodyTechnology | 'all';
  readonly mountId?: EntityId | 'all';
  readonly accessoryTypeId?: EntityId | 'all';
  readonly compatibleBodyId?: EntityId | 'all';
}

/**
 * Resultado agrupado del filtrado de equipo propio.
 * @see REQ-013, NFR-002
 */
export interface FilteredGearResult {
  readonly bodies: readonly CameraBody[];
  readonly lenses: readonly Lens[];
  readonly accessories: readonly Accessory[];
}

const SESSION_STATUS_PRIORITY: Readonly<Record<SessionStatus, number>> = {
  'En curso': 0,
  Finalizada: 1,
  Archivada: 2,
};

function normalizeQuery(query?: string): string {
  return query ? query.trim().toLowerCase() : '';
}

/**
 * Filtra y ordena las sesiones fotográficas priorizando `'En curso'`, luego
 * `'Finalizada'` y por último `'Archivada'`, ordenando por `startedAt` descendente
 * dentro de cada estado. Oculta `'Archivada'` por defecto salvo que se indique
 * `includeArchived === true` o `status === 'Archivada'`.
 * @see REQ-025 (AC-025.1), NFR-002
 */
export function selectSortedSessions(
  dataset: CameraStudioDataset,
  filters?: SessionFilters,
): readonly PhotoSession[] {
  const query = normalizeQuery(filters?.query);
  const typeFilter = filters?.type;
  const statusFilter = filters?.status;
  const kitIdFilter = filters?.kitId;
  const showArchived =
    filters?.includeArchived === true || statusFilter === 'Archivada';

  let rollById: Map<EntityId, FilmRoll> | null = null;
  if (query.length > 0) {
    rollById = new Map<EntityId, FilmRoll>();
    for (const roll of dataset.filmRolls) {
      rollById.set(roll.id, roll);
    }
  }

  const filtered: PhotoSession[] = [];
  for (const session of dataset.photoSessions) {
    if (!showArchived && session.status === 'Archivada') {
      continue;
    }
    if (statusFilter !== undefined && statusFilter !== 'all' && session.status !== statusFilter) {
      continue;
    }
    if (typeFilter !== undefined && typeFilter !== 'all' && session.type !== typeFilter) {
      continue;
    }
    if (kitIdFilter !== undefined && kitIdFilter !== 'all' && session.kitId !== kitIdFilter) {
      continue;
    }
    if (query.length > 0) {
      const rollCode =
        session.filmRollId !== null && rollById !== null
          ? (rollById.get(session.filmRollId)?.code ?? '')
          : '';
      const matches =
        session.title.toLowerCase().includes(query) ||
        session.location.toLowerCase().includes(query) ||
        session.notes.toLowerCase().includes(query) ||
        rollCode.toLowerCase().includes(query);
      if (!matches) {
        continue;
      }
    }
    filtered.push(session);
  }

  filtered.sort((a, b) => {
    const priorityDiff =
      SESSION_STATUS_PRIORITY[a.status] - SESSION_STATUS_PRIORITY[b.status];
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    if (a.startedAt < b.startedAt) {
      return 1;
    }
    if (a.startedAt > b.startedAt) {
      return -1;
    }
    return 0;
  });

  return filtered;
}

/**
 * Retorna las exposiciones de una sesión ordenadas por `frameNumber` ascendente
 * junto con el conteo exacto de exposiciones activas y anuladas.
 * @see REQ-031, NFR-002
 */
export function selectSessionExposures(
  dataset: CameraStudioDataset,
  sessionId: EntityId,
): SessionExposuresSummary {
  const exposures: Exposure[] = [];
  let activeCount = 0;
  let annulledCount = 0;

  for (const exposure of dataset.exposures) {
    if (exposure.sessionId !== sessionId) {
      continue;
    }
    exposures.push(exposure);
    if (exposure.status === 'Activa') {
      activeCount += 1;
    } else {
      annulledCount += 1;
    }
  }

  exposures.sort((a, b) => a.frameNumber - b.frameNumber);

  return {
    exposures,
    activeCount,
    annulledCount,
  };
}

/**
 * Retorna los rollos/placas en estado `'En Stock'` (sin sesión vinculada) que
 * son compatibles con al menos uno de los formatos admitidos por el cuerpo dado.
 * Retorna `[]` si el cuerpo no existe o es de tecnología `'Digital'`.
 * @see REQ-022, REQ-026, NFR-002
 */
export function selectEligibleRollsForBody(
  dataset: CameraStudioDataset,
  bodyId: EntityId,
): readonly FilmRoll[] {
  const body = dataset.cameraBodies.find((item) => item.id === bodyId);
  if (body === undefined || body.technology === 'Digital') {
    return [];
  }

  const formatById = new Map<EntityId, NegativeFormat>();
  for (const format of dataset.negativeFormats) {
    formatById.set(format.id, format);
  }

  const compatibleFormats: NegativeFormat[] = [];
  for (const formatId of body.compatibleFormatIds) {
    const format = formatById.get(formatId);
    if (format !== undefined) {
      compatibleFormats.push(format);
    }
  }

  if (compatibleFormats.length === 0) {
    return [];
  }

  const eligible: FilmRoll[] = [];
  for (const roll of dataset.filmRolls) {
    if (roll.status !== 'En Stock' || roll.sessionId !== null) {
      continue;
    }
    if (compatibleFormats.some((format) => isRollCompatibleWithFrameFormat(roll, format))) {
      eligible.push(roll);
    }
  }

  return eligible;
}

/**
 * Retorna únicamente los rollos/placas en estado `'Expuesto (Por revelar)'` que
 * no forman parte de una sesión de revelado `'En curso'` o `'Pausada'`.
 * @see REQ-034 (AC-034.1), REQ-036, NFR-002
 */
export function selectPendingDevRolls(
  dataset: CameraStudioDataset,
): readonly FilmRoll[] {
  const activeDevRollIds = new Set<EntityId>();
  for (const devSession of dataset.devSessions) {
    if (devSession.status === 'En curso' || devSession.status === 'Pausada') {
      for (const rollId of devSession.filmRollIds) {
        activeDevRollIds.add(rollId);
      }
    }
  }

  const pending: FilmRoll[] = [];
  for (const roll of dataset.filmRolls) {
    if (
      roll.status === 'Expuesto (Por revelar)' &&
      !activeDevRollIds.has(roll.id)
    ) {
      pending.push(roll);
    }
  }

  return pending;
}

/**
 * Retorna la primera sesión de revelado activa (`'En curso'` preferida sobre `'Pausada'`)
 * para recuperación inmediata tras recarga o cierre accidental, o `null` si no hay ninguna.
 * @see REQ-039, NFR-002
 */
export function selectActiveDevSession(
  dataset: CameraStudioDataset,
): DevSession | null {
  let pausedSession: DevSession | null = null;
  for (const devSession of dataset.devSessions) {
    if (devSession.status === 'En curso') {
      return devSession;
    }
    if (devSession.status === 'Pausada' && pausedSession === null) {
      pausedSession = devSession;
    }
  }
  return pausedSession;
}

/**
 * Filtra los rollos y placas por estado, tipo de película, categoría, modalidad
 * y búsqueda de texto insensible a mayúsculas sobre código, chasis, notas o
 * nombre del tipo de película.
 * @see REQ-024, NFR-002
 */
export function selectFilteredRolls(
  dataset: CameraStudioDataset,
  filters?: RollFilters,
): readonly FilmRoll[] {
  const query = normalizeQuery(filters?.query);
  const statusFilter = filters?.status;
  const stockIdFilter = filters?.filmStockId;
  const categoryFilter = filters?.category;
  const modalityFilter = filters?.modality;

  let stockById: Map<EntityId, FilmStock> | null = null;
  if (query.length > 0) {
    stockById = new Map<EntityId, FilmStock>();
    for (const stock of dataset.filmStocks) {
      stockById.set(stock.id, stock);
    }
  }

  const result: FilmRoll[] = [];
  for (const roll of dataset.filmRolls) {
    if (statusFilter !== undefined && statusFilter !== 'all' && roll.status !== statusFilter) {
      continue;
    }
    if (
      stockIdFilter !== undefined &&
      stockIdFilter !== 'all' &&
      roll.filmStockId !== stockIdFilter
    ) {
      continue;
    }
    if (
      categoryFilter !== undefined &&
      categoryFilter !== 'all' &&
      roll.formatCategory !== categoryFilter
    ) {
      continue;
    }
    if (
      modalityFilter !== undefined &&
      modalityFilter !== 'all' &&
      roll.modality !== modalityFilter
    ) {
      continue;
    }
    if (query.length > 0) {
      const stockName =
        stockById !== null ? (stockById.get(roll.filmStockId)?.name ?? '') : '';
      const matches =
        roll.code.toLowerCase().includes(query) ||
        roll.holderLabel.toLowerCase().includes(query) ||
        roll.notes.toLowerCase().includes(query) ||
        stockName.toLowerCase().includes(query);
      if (!matches) {
        continue;
      }
    }
    result.push(roll);
  }

  return result;
}

/**
 * Filtra cuerpos de cámara, lentes y accesorios por estado, texto libre y
 * atributos específicos de cada entidad.
 * @see REQ-013, NFR-002
 */
export function selectFilteredGear(
  dataset: CameraStudioDataset,
  filters?: GearFilters,
): FilteredGearResult {
  const query = normalizeQuery(filters?.query);
  const statusFilter = filters?.status;
  const technologyFilter = filters?.technology;
  const mountIdFilter = filters?.mountId;
  const accessoryTypeIdFilter = filters?.accessoryTypeId;
  const compatibleBodyIdFilter = filters?.compatibleBodyId;

  const bodies: CameraBody[] = [];
  for (const body of dataset.cameraBodies) {
    if (statusFilter !== undefined && statusFilter !== 'all' && body.status !== statusFilter) {
      continue;
    }
    if (
      technologyFilter !== undefined &&
      technologyFilter !== 'all' &&
      body.technology !== technologyFilter
    ) {
      continue;
    }
    if (mountIdFilter !== undefined && mountIdFilter !== 'all' && body.mountId !== mountIdFilter) {
      continue;
    }
    if (query.length > 0) {
      const matches =
        body.brand.toLowerCase().includes(query) ||
        body.model.toLowerCase().includes(query) ||
        body.nickname.toLowerCase().includes(query) ||
        body.serialNumber.toLowerCase().includes(query) ||
        body.notes.toLowerCase().includes(query);
      if (!matches) {
        continue;
      }
    }
    bodies.push(body);
  }

  const lenses: Lens[] = [];
  for (const lens of dataset.lenses) {
    if (statusFilter !== undefined && statusFilter !== 'all' && lens.status !== statusFilter) {
      continue;
    }
    if (mountIdFilter !== undefined && mountIdFilter !== 'all' && lens.mountId !== mountIdFilter) {
      continue;
    }
    if (query.length > 0) {
      const matches =
        lens.brand.toLowerCase().includes(query) ||
        lens.model.toLowerCase().includes(query) ||
        lens.notes.toLowerCase().includes(query);
      if (!matches) {
        continue;
      }
    }
    lenses.push(lens);
  }

  const accessories: Accessory[] = [];
  for (const accessory of dataset.accessories) {
    if (
      statusFilter !== undefined &&
      statusFilter !== 'all' &&
      accessory.status !== statusFilter
    ) {
      continue;
    }
    if (
      accessoryTypeIdFilter !== undefined &&
      accessoryTypeIdFilter !== 'all' &&
      accessory.accessoryTypeId !== accessoryTypeIdFilter
    ) {
      continue;
    }
    if (
      compatibleBodyIdFilter !== undefined &&
      compatibleBodyIdFilter !== 'all' &&
      !accessory.compatibleBodyIds.includes(compatibleBodyIdFilter)
    ) {
      continue;
    }
    if (query.length > 0) {
      const matches =
        accessory.name.toLowerCase().includes(query) ||
        accessory.notes.toLowerCase().includes(query);
      if (!matches) {
        continue;
      }
    }
    accessories.push(accessory);
  }

  return {
    bodies,
    lenses,
    accessories,
  };
}
