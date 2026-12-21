import type { DealMessageData } from './telegram.js';
import type { KeywordAlert, UserDoc } from './users.js';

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

  if (deal.discountPercent !== null) {
    if (deal.discountPercent < user.minDiscount) {
      return false;
    }
  } else if (user.onlyHistoric) {
    // En modo estricto de histórico exigimos % conocido
    return false;
  }

  if (user.maxPrice !== null) {
    if (deal.currentPrice === null || deal.currentPrice > user.maxPrice) {
      return false;
    }
  }

  return true;
}

/**
 * Comprueba si un chollo coincide con alguna palabra clave guardada por el usuario.
 * Ignora mayúsculas y acentos, y respeta el precio máximo de la alerta si se especificó.
 */
export function findMatchingAlert(
  deal: DealMessageData,
  alerts: KeywordAlert[]
): KeywordAlert | null {
  if (alerts.length === 0) return null;
  const normalizedTitle = normalizeSearchText(deal.title);

  for (const alert of alerts) {
    const normalizedKeyword = normalizeSearchText(alert.keyword);
    if (!normalizedKeyword) continue;

    if (!normalizedTitle.includes(normalizedKeyword)) {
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
