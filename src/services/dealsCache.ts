export const DEALS_CACHE_COLLECTION = 'bot_state';
export const DEALS_CACHE_DOC_ID = 'deals_cache';
export const MAX_CACHE_ENTRIES = 4000;

export interface DealCacheEntry {
  /** Último precio enviado (o null si no había precio) */
  p: number | null;
  /** Timestamp en ms del último envío */
  t: number;
}

export type DealCacheMap = Record<string, DealCacheEntry>;

/**
 * Convierte un dealId (ej. "amz:B09Y2MYL5C") en una clave segura para mapas
 * y fieldPaths de Firestore (solo [a-zA-Z0-9_], empezando por letra o '_').
 */
export function toDealCacheKey(dealId: string): string {
  const cleaned = dealId.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 118);
  if (!cleaned) return 'd_empty';
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `d_${cleaned}`;
}

/**
 * Determina si un chollo debe enviarse consultando el mapa en memoria (0 lecturas extra):
 * - Nunca se ha enviado antes, O
 * - Han pasado más de `dedupDays` días desde el último envío, O
 * - El precio actual ha bajado al menos un 10% respecto al último precio enviado.
 */
export function shouldSendFromCache(
  cache: DealCacheMap,
  dealId: string,
  currentPrice: number | null,
  dedupDays = 7,
  nowMs = Date.now()
): boolean {
  const key = toDealCacheKey(dealId);
  const record = cache[key];
  if (!record) return true;

  const dedupWindowMs = dedupDays * 24 * 60 * 60 * 1000;
  const ageMs = nowMs - record.t;
  if (ageMs >= dedupWindowMs) return true;

  if (
    currentPrice !== null &&
    typeof record.p === 'number' &&
    record.p > 0 &&
    currentPrice <= record.p * 0.9
  ) {
    return true;
  }

  return false;
}

/**
 * Elimina entradas caducadas (mayores de `dedupDays`) y limita el tamaño máximo
 * para que el documento único de Firestore permanezca siempre muy por debajo de 1 MiB.
 */
export function pruneDealsCache(
  cache: DealCacheMap,
  dedupDays = 7,
  nowMs = Date.now(),
  maxEntries = MAX_CACHE_ENTRIES
): { pruned: DealCacheMap; removedCount: number } {
  const dedupWindowMs = dedupDays * 24 * 60 * 60 * 1000;
  const validEntries: Array<[string, DealCacheEntry]> = [];
  let removedCount = 0;

  for (const [key, entry] of Object.entries(cache)) {
    if (!entry || typeof entry.t !== 'number') {
      removedCount++;
      continue;
    }
    if (nowMs - entry.t >= dedupWindowMs) {
      removedCount++;
      continue;
    }
    validEntries.push([key, entry]);
  }

  if (validEntries.length > maxEntries) {
    validEntries.sort((a, b) => b[1].t - a[1].t);
    removedCount += validEntries.length - maxEntries;
    validEntries.length = maxEntries;
  }

  const pruned: DealCacheMap = {};
  for (const [key, entry] of validEntries) {
    pruned[key] = entry;
  }

  return { pruned, removedCount };
}
