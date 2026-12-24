import type { DealMessageData } from './telegram.js';
import type { KeywordAlert, UserDoc } from '../config/userTypes.js';

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Parsea entradas naturales de alerta separando marca/producto y precio máximo opcional,
 * sin confundir números del modelo (ej. "FC 27", "iPhone 16", "AirPods Max").
 *
 * Ejemplos válidos:
 * - "FC 27" -> { keyword: "FC 27", maxPrice: null }
 * - "FC 27 a 40 euros" -> { keyword: "FC 27", maxPrice: 40 }
 * - "nike 60€" -> { keyword: "nike", maxPrice: 60 }
 * - "monitor menos de 200" -> { keyword: "monitor", maxPrice: 200 }
 * - "AirPods Max 450€" -> { keyword: "AirPods Max", maxPrice: 450 }
 */
export function parseAlertInput(rawArgs: string): {
  keyword: string;
  maxPrice: number | null;
} {
  const input = rawArgs.trim();

  // 1) Preposición explícita de precio al final: "a 40 euros", "por 40€", "menos de 60", "<= 200", "hasta 50 eur"
  const prepMatch = input.match(
    /^(.*?)\s+(?:a|por|hasta|menos\s+de|por\s+debajo\s+de|<=|<)\s*(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur)?$/i
  );
  if (prepMatch && prepMatch[1].trim().length >= 2) {
    const parsed = Number.parseFloat(prepMatch[2].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      return { keyword: prepMatch[1].trim(), maxPrice: parsed };
    }
  }

  // 2) Número con símbolo/moneda explícita al final: "nike 60€", "AirPods Max 450 euros"
  const currencyMatch = input.match(
    /^(.*?)\s+(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur)$/i
  );
  if (currencyMatch && currencyMatch[1].trim().length >= 2) {
    const parsed = Number.parseFloat(currencyMatch[2].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      return { keyword: currencyMatch[1].trim(), maxPrice: parsed };
    }
  }

  // 3) Si no lleva indicador de precio, conservamos todo como nombre del producto (ej. "FC 27", "iPhone 16")
  return { keyword: input, maxPrice: null };
}

export function matchesUserFilters(
  deal: DealMessageData,
  user: Pick<UserDoc, 'minDiscount' | 'onlyHistoric' | 'maxPrice'>
): boolean {
  // Los juegos 100% gratis siempre pasan los filtros de descuento y precio
  if (deal.currentPrice === 0 && deal.discountPercent === 100) {
    return true;
  }

  if (user.onlyHistoric && !deal.isPriceDropSource) {
    return false;
  }

  if (deal.discountPercent === null || deal.discountPercent < user.minDiscount) {
    return false;
  }

  if (user.maxPrice !== null) {
    if (deal.currentPrice === null || deal.currentPrice > user.maxPrice) {
      return false;
    }
  }

  return true;
}

function tokenize(text: string): string[] {
  return normalizeSearchText(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Compara palabras completas admitiendo el plural español (-s / -es) en ambos sentidos. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 4 || !/^[a-z]+$/.test(short)) return false;
  return long === `${short}s` || long === `${short}es`;
}

/**
 * Exige todas las palabras de la alerta, en cualquier orden y como palabras completas
 * ("apple" no coincide con "pineapple"). Un número debe ir justo detrás de la palabra
 * que lo precede en la alerta, para que "iPhone 16" no coincida con "iPhone 13 ... 16 GB".
 */
export function matchesKeyword(title: string, keyword: string): boolean {
  const titleWords = tokenize(title);
  const keywordWords = tokenize(keyword);
  if (keywordWords.length === 0) return false;

  return keywordWords.every((word, i) => {
    const previous = i > 0 && /^\d+$/.test(word) ? keywordWords[i - 1] : null;
    return titleWords.some(
      (titleWord, j) =>
        sameWord(titleWord, word) &&
        (previous === null || (j > 0 && sameWord(titleWords[j - 1], previous)))
    );
  });
}

/**
 * Comprueba si un chollo coincide con alguna palabra clave guardada por el usuario.
 * Ignora mayúsculas, acentos y orden de las palabras, y respeta el precio máximo de la alerta si se especificó.
 */
export function findMatchingAlert(
  deal: DealMessageData,
  alerts: KeywordAlert[]
): KeywordAlert | null {
  if (alerts.length === 0) return null;

  for (const alert of alerts) {
    if (!matchesKeyword(deal.title, alert.keyword)) {
      continue;
    }

    if (alert.maxPrice !== null) {
      if (deal.currentPrice === null || deal.currentPrice > alert.maxPrice) {
        continue;
      }
    }

    return alert;
  }

  return null;
}

export interface DealRecipient {
  user: UserDoc;
  matchedAlert: KeywordAlert | null;
}

/** Usuarios a los que les interesa el chollo, por alerta o por categoría y filtros. */
export function findRecipients(
  deal: DealMessageData,
  users: UserDoc[]
): DealRecipient[] {
  const recipients: DealRecipient[] = [];
  for (const user of users) {
    const matchedAlert = findMatchingAlert(deal, user.alerts);
    const matchesCategory =
      user.categories.includes(deal.category) && matchesUserFilters(deal, user);
    if (matchedAlert || matchesCategory) recipients.push({ user, matchedAlert });
  }
  return recipients;
}
