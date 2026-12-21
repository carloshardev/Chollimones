import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { CategoryId } from '../config/categories.js';
import { getDb } from './firebase.js';
import { isLocalStorageMode, readLocalDb, writeLocalDb } from './localDb.js';

const DEALS_COLLECTION = 'deals_seen';

interface DealSeenDoc {
  id: string;
  category: CategoryId;
  title: string;
  lastPrice: number | null;
  lastSentAt: Timestamp;
}

/**
 * Sanitiza un ID de chollo para usarlo como clave de documento en Firestore.
 */
function sanitizeDocId(dealId: string): string {
  return dealId.replace(/[/\\#?[\]]/g, '_').slice(0, 120);
}

/**
 * Determina si un chollo debe enviarse:
 * - Nunca se ha enviado antes, O
 * - Han pasado más de `dedupDays` días desde el último envío, O
 * - El precio actual ha bajado al menos un 10% respecto al último precio enviado.
 */
export async function shouldSendDeal(
  dealId: string,
  currentPrice: number | null,
  dedupDays = 7
): Promise<boolean> {
  const key = sanitizeDocId(dealId);
  const dedupWindowMs = dedupDays * 24 * 60 * 60 * 1000;

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    const record = db.deals_seen[key];
    if (!record) return true;

    const ageMs = Date.now() - record.lastSentAt;
    if (ageMs >= dedupWindowMs) return true;

    if (
      currentPrice !== null &&
      typeof record.lastPrice === 'number' &&
      record.lastPrice > 0 &&
      currentPrice <= record.lastPrice * 0.9
    ) {
      return true;
    }

    return false;
  }

  const db = getDb();
  const snap = await db.collection(DEALS_COLLECTION).doc(key).get();

  if (!snap.exists) {
    return true;
  }

  const data = snap.data() as Partial<DealSeenDoc>;
  const lastSentMs = data.lastSentAt?.toMillis?.() ?? 0;
  const ageMs = Date.now() - lastSentMs;

  if (ageMs >= dedupWindowMs) {
    return true;
  }

  if (
    currentPrice !== null &&
    typeof data.lastPrice === 'number' &&
    data.lastPrice > 0 &&
    currentPrice <= data.lastPrice * 0.9
  ) {
    return true;
  }

  return false;
}

export async function markDealSent(params: {
  id: string;
  category: CategoryId;
  title: string;
  price: number | null;
}): Promise<void> {
  const key = sanitizeDocId(params.id);

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.deals_seen[key] = {
      id: params.id,
      category: params.category,
      title: params.title,
      lastPrice: params.price,
      lastSentAt: Date.now(),
    };
    writeLocalDb(db);
    return;
  }

  const db = getDb();
  await db.collection(DEALS_COLLECTION).doc(key).set(
    {
      id: params.id,
      category: params.category,
      title: params.title,
      lastPrice: params.price,
      lastSentAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}
