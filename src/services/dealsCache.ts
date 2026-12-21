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
 * Hash determinista puro en JS (FNV-1a 64-bit, sin dependencia de node:crypto)
 * para compatibilidad con Node.js y Cloudflare Workers.
 */
export function stableShortHash(value: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < value.length; i++) {
    hash ^= BigInt(value.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0').slice(0, 14);
}

/**
 * Normaliza una URL eliminando parámetros de tracking/afiliado (utm_*, awc, ref...)
 * para obtener una clave estable entre ejecuciones.
 */
export function canonicalizeUrlForId(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return rawUrl.split(/[?#]/)[0].trim().toLowerCase();
  }
}

/**
 * Convierte un dealId (ej. "amz:B09Y2MYL5C") en una clave segura para mapas
 * y fieldPaths de Firestore (solo [a-zA-Z0-9_], empezando por letra o '_').
 */
export function toDealCacheKey(dealId: string): string {
  const cleaned = dealId.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 118);
  if (!cleaned) return 'd_empty';
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `d_${cleaned}`;
}

export function makeTitleDedupId(title: string): string {
  const normalized = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `ttl:${stableShortHash(normalized)}`;
}

export function makeLinkDedupId(url: string): string {
  return `lnk:${stableShortHash(canonicalizeUrlForId(url))}`;
}

/**
 * Devuelve todas las claves de deduplicación asociadas a un chollo
 * (ID principal + hash del título + hash de la URL del artículo RSS si existe).
 */
export function getAllDedupIds(deal: {
  id: string;
  title: string;
  sourceItemUrl?: string;
}): string[] {
  const ids = [deal.id, makeTitleDedupId(deal.title)];
  if (deal.sourceItemUrl) {
    ids.push(makeLinkDedupId(deal.sourceItemUrl));
  }
  return ids;
}

/**
 * Determina si un chollo debe enviarse consultando el mapa en memoria (0 lecturas extra):
 * - Si ya se envió en los últimos `dedupDays` días, NO se vuelve a enviar.
 * - Solo para fuentes de Amazon con precio histórico verificado (`amz:*`), permite
 *   reenviar si el precio ha bajado al menos un 10% adicional.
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
    dealId.startsWith('amz:') &&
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
 * Comprueba todas las claves de un chollo (ID, título y enlace RSS).
 * Si cualquiera de ellas ya se envió recientemente, devuelve false.
 */
export function shouldSendDealWithAllKeys(
  cache: DealCacheMap,
  deal: { id: string; title: string; currentPrice: number | null; sourceItemUrl?: string },
  dedupDays = 7,
  nowMs = Date.now()
): boolean {
  const ids = getAllDedupIds(deal);
  for (const id of ids) {
    if (!shouldSendFromCache(cache, id, deal.currentPrice, dedupDays, nowMs)) {
      return false;
    }
  }
  return true;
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
