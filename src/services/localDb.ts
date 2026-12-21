import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { CategoryId } from '../config/categories.js';

export interface KeywordAlert {
  keyword: string;
  maxPrice: number | null;
}

export interface LocalUserRecord {
  chatId: number;
  username?: string;
  categories: CategoryId[];
  paused: boolean;
  minDiscount: number;
  onlyHistoric: boolean;
  maxPrice: number | null;
  alerts?: KeywordAlert[];
  awaitingAlert?: boolean;
  updatedAt: number;
}

export interface LocalDealRecord {
  id: string;
  category: CategoryId;
  title: string;
  lastPrice: number | null;
  lastSentAt: number;
}

interface LocalDbSchema {
  users: Record<string, LocalUserRecord>;
  deals_seen: Record<string, LocalDealRecord>;
}

const DB_PATH = resolve(process.cwd(), 'data', 'local-db.json');

export function isLocalStorageMode(): boolean {
  return (
    process.env.STORAGE_MODE === 'local' ||
    !process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  );
}

export function readLocalDb(): LocalDbSchema {
  if (!existsSync(DB_PATH)) {
    return { users: {}, deals_seen: {} };
  }
  try {
    const raw = readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    return {
      users: parsed.users ?? {},
      deals_seen: parsed.deals_seen ?? {},
    };
  } catch {
    return { users: {}, deals_seen: {} };
  }
}

export function writeLocalDb(data: LocalDbSchema): void {
  mkdirSync(dirname(DB_PATH), { recursive: true });
  writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}
