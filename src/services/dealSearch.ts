import type { FeedSource } from '../config/categories.js';
import type { KeywordAlert, UserDoc } from '../config/userTypes.js';
import { findMatchingAlert, matchesUserFilters } from './dealFilter.js';
import { fetchDealsFromSource } from './rssFetcher.js';
import type { DealMessageData } from './telegram.js';

/** Tiempo máximo de búsqueda: deja margen dentro del maxDuration del webhook. */
export const SEARCH_BUDGET_MS = 7000;
export const MAX_SEARCH_RESULTS = 4;
/** Pausa entre feeds de CamelCamelCamel para no provocar HTTP 429. */
const AMAZON_PAUSE_MS = 1200;

export interface SearchResult {
  deal: DealMessageData;
  matchedAlert: KeywordAlert | null;
}

/**
 * Consulta las fuentes con un límite de tiempo global y devuelve lo recogido hasta entonces.
 * Las fuentes rápidas van en paralelo; las de Amazon, de una en una y con pausa.
 */
export async function collectDeals(
  sources: FeedSource[],
  affiliateTag?: string,
  budgetMs = SEARCH_BUDGET_MS
): Promise<DealMessageData[]> {
  const collected: DealMessageData[] = [];
  let expired = false;

  const load = async (source: FeedSource): Promise<void> => {
    try {
      const deals = await fetchDealsFromSource(source, affiliateTag, 20);
      if (!expired) collected.push(...deals);
    } catch (error) {
      console.warn(`[Buscar] Error en ${source.name}:`, (error as Error).message);
    }
  };

  const loadAmazon = async (): Promise<void> => {
    const amazonSources = sources.filter((s) => s.type === 'amazon_rss');
    for (let i = 0; i < amazonSources.length && !expired; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, AMAZON_PAUSE_MS));
      if (!expired) await load(amazonSources[i]);
    }
  };

  const work = Promise.all([
    ...sources.filter((s) => s.type !== 'amazon_rss').map(load),
    loadAmazon(),
  ]);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, budgetMs);
  });
  await Promise.race([work, deadline]);
  expired = true;
  clearTimeout(timer);

  return collected;
}

/** Elige los mejores resultados: primero los que coinciden con una alerta, luego por descuento. */
export function pickSearchResults(
  deals: DealMessageData[],
  user: UserDoc,
  limit = MAX_SEARCH_RESULTS
): SearchResult[] {
  const seen = new Set<string>();
  const results: SearchResult[] = [];

  for (const deal of deals) {
    if (seen.has(deal.id)) continue;
    const matchedAlert = findMatchingAlert(deal, user.alerts);
    const matchesCategory =
      user.categories.includes(deal.category) && matchesUserFilters(deal, user);
    if (!matchedAlert && !matchesCategory) continue;
    seen.add(deal.id);
    results.push({ deal, matchedAlert });
  }

  return results
    .sort(
      (a, b) =>
        Number(Boolean(b.matchedAlert)) - Number(Boolean(a.matchedAlert)) ||
        (b.deal.discountPercent ?? 0) - (a.deal.discountPercent ?? 0)
    )
    .slice(0, limit);
}
