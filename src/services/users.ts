import { FieldValue } from 'firebase-admin/firestore';
import {
  DEFAULT_USER_CATEGORIES,
  isValidCategory,
  type CategoryId,
} from '../config/categories.js';
import { getDb } from './firebase.js';
import {
  isLocalStorageMode,
  readLocalDb,
  writeLocalDb,
  type KeywordAlert,
} from './localDb.js';

export type { KeywordAlert };

export const ALLOWED_DISCOUNTS = [20, 30, 40, 50, 60] as const;
export const ALLOWED_MAX_PRICES = [null, 30, 100, 300] as const;
export const MAX_ALERTS_PER_USER = 10;

export const DEFAULT_MIN_DISCOUNT = 40;
export const DEFAULT_ONLY_HISTORIC = false;
export const DEFAULT_MAX_PRICE: number | null = null;

export interface UserDoc {
  chatId: number;
  username?: string;
  categories: CategoryId[];
  paused: boolean;
  minDiscount: number;
  onlyHistoric: boolean;
  maxPrice: number | null;
  alerts: KeywordAlert[];
  awaitingAlert: boolean;
}

export interface UserSettingsPatch {
  minDiscount?: number;
  onlyHistoric?: boolean;
  maxPrice?: number | null;
}

const USERS_COLLECTION = 'users';

function normalizeUser(
  chatId: number,
  data: Partial<UserDoc>,
  fallbackUsername?: string
): UserDoc {
  const categories = Array.isArray(data.categories)
    ? data.categories.filter(isValidCategory)
    : [...DEFAULT_USER_CATEGORIES];

  const minDiscount =
    typeof data.minDiscount === 'number' && data.minDiscount >= 10
      ? data.minDiscount
      : DEFAULT_MIN_DISCOUNT;

  const onlyHistoric =
    typeof data.onlyHistoric === 'boolean'
      ? data.onlyHistoric
      : DEFAULT_ONLY_HISTORIC;

  const maxPrice =
    typeof data.maxPrice === 'number' && data.maxPrice > 0
      ? data.maxPrice
      : DEFAULT_MAX_PRICE;

  const alerts: KeywordAlert[] = Array.isArray(data.alerts)
    ? data.alerts
        .filter(
          (a): a is KeywordAlert =>
            Boolean(a) && typeof a.keyword === 'string' && a.keyword.trim().length > 0
        )
        .map((a) => ({
          keyword: a.keyword.trim(),
          maxPrice:
            typeof a.maxPrice === 'number' && a.maxPrice > 0
              ? a.maxPrice
              : null,
        }))
    : [];

  return {
    chatId,
    ...(data.username ?? fallbackUsername
      ? { username: data.username ?? fallbackUsername }
      : {}),
    categories,
    paused: Boolean(data.paused),
    minDiscount,
    onlyHistoric,
    maxPrice,
    alerts,
    awaitingAlert: Boolean(data.awaitingAlert),
  };
}

export async function ensureUser(
  chatId: number,
  username?: string
): Promise<UserDoc> {
  if (isLocalStorageMode()) {
    const db = readLocalDb();
    const key = String(chatId);
    const existing = db.users[key];
    if (existing) {
      return normalizeUser(chatId, existing, username);
    }

    const created = normalizeUser(chatId, {}, username);
    db.users[key] = { ...created, updatedAt: Date.now() };
    writeLocalDb(db);
    return created;
  }

  const db = getDb();
  const ref = db.collection(USERS_COLLECTION).doc(String(chatId));
  const snap = await ref.get();

  if (snap.exists) {
    return normalizeUser(chatId, snap.data() as Partial<UserDoc>, username);
  }

  const newUser = normalizeUser(chatId, {}, username);

  await ref.set({
    ...newUser,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return newUser;
}

export async function toggleUserCategory(
  chatId: number,
  categoryId: CategoryId
): Promise<UserDoc> {
  const user = await ensureUser(chatId);
  const exists = user.categories.includes(categoryId);
  const nextCategories = exists
    ? user.categories.filter((c) => c !== categoryId)
    : [...user.categories, categoryId];

  const updated: UserDoc = { ...user, categories: nextCategories };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return updated;
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      categories: nextCategories,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return updated;
}

export async function setUserPaused(
  chatId: number,
  paused: boolean
): Promise<UserDoc> {
  const user = await ensureUser(chatId);
  const updated: UserDoc = { ...user, paused };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return updated;
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      paused,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return updated;
}

export async function updateUserSettings(
  chatId: number,
  patch: UserSettingsPatch
): Promise<UserDoc> {
  const user = await ensureUser(chatId);
  const updated: UserDoc = {
    ...user,
    minDiscount: patch.minDiscount ?? user.minDiscount,
    onlyHistoric: patch.onlyHistoric ?? user.onlyHistoric,
    maxPrice: patch.maxPrice !== undefined ? patch.maxPrice : user.maxPrice,
  };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return updated;
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      minDiscount: updated.minDiscount,
      onlyHistoric: updated.onlyHistoric,
      maxPrice: updated.maxPrice,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return updated;
}

export async function setUserAwaitingAlert(
  chatId: number,
  awaitingAlert: boolean
): Promise<UserDoc> {
  const user = await ensureUser(chatId);
  const updated: UserDoc = { ...user, awaitingAlert };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return updated;
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      awaitingAlert,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return updated;
}

export async function addUserAlert(
  chatId: number,
  keyword: string,
  maxPrice: number | null
): Promise<{ user: UserDoc; limitReached: boolean }> {
  const user = await ensureUser(chatId);
  const clean = keyword.trim().toLowerCase();
  const filtered = user.alerts.filter(
    (a) => a.keyword.toLowerCase() !== clean
  );

  if (filtered.length >= MAX_ALERTS_PER_USER) {
    return { user, limitReached: true };
  }

  const nextAlerts: KeywordAlert[] = [...filtered, { keyword: clean, maxPrice }];
  const updated: UserDoc = { ...user, alerts: nextAlerts };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return { user: updated, limitReached: false };
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      alerts: nextAlerts,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { user: updated, limitReached: false };
}

export async function removeUserAlert(
  chatId: number,
  keyword: string
): Promise<UserDoc> {
  const user = await ensureUser(chatId);
  const clean = keyword.trim().toLowerCase();
  const nextAlerts = user.alerts.filter(
    (a) => a.keyword.toLowerCase() !== clean
  );
  const updated: UserDoc = { ...user, alerts: nextAlerts };

  if (isLocalStorageMode()) {
    const db = readLocalDb();
    db.users[String(chatId)] = { ...updated, updatedAt: Date.now() };
    writeLocalDb(db);
    return updated;
  }

  const db = getDb();
  await db.collection(USERS_COLLECTION).doc(String(chatId)).set(
    {
      chatId,
      alerts: nextAlerts,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return updated;
}

export async function getAllActiveUsers(): Promise<UserDoc[]> {
  if (isLocalStorageMode()) {
    const db = readLocalDb();
    return Object.values(db.users)
      .map((u) => normalizeUser(u.chatId, u))
      .filter((u) => !u.paused);
  }

  const db = getDb();
  const snapshot = await db
    .collection(USERS_COLLECTION)
    .where('paused', '==', false)
    .get();

  return snapshot.docs
    .map((doc) => {
      const id = Number(doc.id);
      if (!Number.isFinite(id)) return null;
      return normalizeUser(id, doc.data() as Partial<UserDoc>);
    })
    .filter((u): u is UserDoc => u !== null);
}

export async function getSubscribersForCategory(
  categoryId: CategoryId
): Promise<UserDoc[]> {
  if (isLocalStorageMode()) {
    const db = readLocalDb();
    return Object.values(db.users)
      .map((u) => normalizeUser(u.chatId, u))
      .filter((u) => !u.paused && u.categories.includes(categoryId));
  }

  const db = getDb();
  const snapshot = await db
    .collection(USERS_COLLECTION)
    .where('paused', '==', false)
    .where('categories', 'array-contains', categoryId)
    .get();

  return snapshot.docs
    .map((doc) => {
      const id = Number(doc.id);
      if (!Number.isFinite(id)) return null;
      return normalizeUser(id, doc.data() as Partial<UserDoc>);
    })
    .filter((u): u is UserDoc => u !== null);
}
