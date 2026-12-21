import type { DealMessageData } from './telegram.js';
import type { KeywordAlert, UserDoc } from './users.js';

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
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
