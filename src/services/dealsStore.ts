import type { CategoryId } from '../config/categories.js';
import {
  DEALS_CACHE_COLLECTION,
  DEALS_CACHE_DOC_ID,
  MAX_CACHE_ENTRIES,
  pruneDealsCache,
  shouldSendFromCache,
  toDealCacheKey,
  type DealCacheMap,
} from './dealsCache.js';
import { getDb } from './firebase.js';
import { isLocalStorageMode, readLocalDb, writeLocalDb } from './localDb.js';

export interface DealSentInput {
  id: string;
  category: CategoryId;
  title: string;
  price: number | null;
}

const PRUNE_THRESHOLD = 50;

/**
 * Carga el historial completo de chollos enviados en 1 sola lectura de Firestore
 * (en lugar de 1 lectura por cada chollo encontrado).
 */
export async function loadDealsCache(): Promise<DealCacheMap> {
  if (isLocalStorageMode()) {
    const db = readLocalDb();
    const cache: DealCacheMap = {};
    for (const record of Object.values(db.deals_seen)) {
      cache[toDealCacheKey(record.id)] = {
        p: record.lastPrice,
        t: record.lastSentAt,
      };
    }
    return cache;
  }

  const db = getDb();
  const snap = await db
    .collection(DEALS_CACHE_COLLECTION)
    .doc(DEALS_CACHE_DOC_ID)
    .get();

  if (!snap.exists) {
    return {};
  }

  const data = snap.data() as { items?: DealCacheMap } | undefined;
  return data?.items ? { ...data.items } : {};
}

/**
 * Guarda en lote los chollos recién enviados con 1 sola escritura en Firestore.
 * Si no hubo chollos nuevos, realiza 0 escrituras.
 */
export async function saveDealsBatch(
  entries: DealSentInput[],
  cache: DealCacheMap,
  dedupDays = 7
): Promise<void> {
  if (entries.length === 0) return;

  const nowMs = Date.now();
  const delta: DealCacheMap = {};

  for (const entry of entries) {
    const key = toDealCacheKey(entry.id);
    const record = { p: entry.price, t: nowMs };
    cache[key] = record;
    delta[key] = record;
  }

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    for (const entry of entries) {
      const key = toDealCacheKey(entry.id);
      db.deals_seen[key] = {
        id: entry.id,
        category: entry.category,
        title: entry.title,
        lastPrice: entry.price,
        lastSentAt: nowMs,
      };
    }
    writeLocalDb(db);
    return;
  }

  const db = getDb();
  const docRef = db
    .collection(DEALS_CACHE_COLLECTION)
    .doc(DEALS_CACHE_DOC_ID);

  const { pruned, removedCount } = pruneDealsCache(cache, dedupDays, nowMs);
  const needsPrune =
    removedCount >= PRUNE_THRESHOLD ||
    Object.keys(cache).length > MAX_CACHE_ENTRIES;

  if (needsPrune) {
    await docRef.set({
      items: pruned,
      updatedAt: nowMs,
    });
    return;
  }

  // Merge seguro ante escrituras concurrentes (ej. Cloudflare Worker + GitHub Actions)
  await docRef.set(
    {
      items: delta,
      updatedAt: nowMs,
    },
    { merge: true }
  );
}

/**
 * Helpers individuales compatibles con llamadas sueltas (reutilizan el documento único).
 */
export async function shouldSendDeal(
  dealId: string,
  currentPrice: number | null,
  dedupDays = 7,
  existingCache?: DealCacheMap
): Promise<boolean> {
  const cache = existingCache ?? (await loadDealsCache());
  return shouldSendFromCache(cache, dealId, currentPrice, dedupDays);
}

export async function markDealSent(
  params: DealSentInput,
  existingCache?: DealCacheMap,
  dedupDays = 7
): Promise<void> {
  const cache = existingCache ?? (await loadDealsCache());
  await saveDealsBatch([params], cache, dedupDays);
}
