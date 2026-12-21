import {
  DEFAULT_USER_CATEGORIES,
  isValidCategory,
  type CategoryId,
} from './categories.js';

export interface KeywordAlert {
  keyword: string;
  maxPrice: number | null;
}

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

export function normalizeUserDoc(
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
            Boolean(a) &&
            typeof a.keyword === 'string' &&
            a.keyword.trim().length > 0
        )
        .map((a) => ({
          keyword: a.keyword.trim(),
          maxPrice:
            typeof a.maxPrice === 'number' && a.maxPrice > 0 ? a.maxPrice : null,
        }))
        .slice(0, MAX_ALERTS_PER_USER)
    : [];

  return {
    chatId,
    username: data.username ?? fallbackUsername,
    categories,
    paused: Boolean(data.paused),
    minDiscount,
    onlyHistoric,
    maxPrice,
    alerts,
    awaitingAlert: Boolean(data.awaitingAlert),
  };
}
