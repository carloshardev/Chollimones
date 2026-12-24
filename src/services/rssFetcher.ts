import { XMLParser } from 'fast-xml-parser';
import type { CategoryId, FeedSource } from '../config/categories.js';
import {
  buildAffiliateUrl,
  cleanDealTitle,
  extractAmazonUrlsFromText,
  extractAsin,
  isAmazonOrShortUrl,
  parsePriceInfo,
  resolveFinalUrl,
} from './amazon.js';
import { classifySpanishDealCategory } from './categoryClassifier.js';
import {
  canonicalizeUrlForId,
  makeLinkDedupId,
  makeTitleDedupId,
  shouldSendFromCache,
  stableShortHash,
  type DealCacheMap,
} from './dealsCache.js';
import {
  extractDirectStoreUrl,
  isEditorialOrNewsTitle,
} from './storeLinks.js';
import type { DealMessageData } from './telegram.js';

interface RawRssItem {
  title?: string;
  link?: string | { '@_href'?: string };
  description?: string;
  summary?: string;
  'content:encoded'?: string;
  category?:
    | string
    | { '#text'?: string }
    | Array<string | { '#text'?: string }>;
}

interface CheapSharkDeal {
  dealID: string;
  title: string;
  storeID: string;
  salePrice: string;
  normalPrice: string;
  savings: string;
  dealRating: string;
}

interface GamerPowerGiveaway {
  id: number;
  title: string;
  worth: string;
  platforms: string;
  open_giveaway_url: string;
}

const CHEAPSHARK_STORES: Record<string, string> = {
  '1': 'Steam',
  '2': 'GamersGate',
  '3': 'GreenManGaming',
  '7': 'GOG',
  '8': 'EA / Origin',
  '11': 'Humble Store',
  '13': 'Ubisoft',
  '15': 'Fanatical',
  '21': 'WinGameStore',
  '23': 'GameBillet',
  '25': 'Epic Games',
  '27': 'Gamesplanet',
  '30': 'IndieGala',
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

const CACHE_TTL_MS = 10 * 60 * 1000;
const feedCache = new Map<string, { fetchedAt: number; deals: DealMessageData[] }>();
const conditionalHttpCache = new Map<
  string,
  { etag?: string; lastModified?: string }
>();

export interface FetchSourceOptions {
  /** Si es true, omite la caché de 10 min en memoria y consulta el origen usando ETag/If-Modified-Since. */
  bypassMemoryCache?: boolean;
  /** Si es true, envía If-None-Match / If-Modified-Since y devuelve [] ante HTTP 304. */
  useConditionalHttp?: boolean;
  /** Caché de chollos ya enviados para saltar redirecciones HTTP en artículos ya vistos. */
  knownCache?: DealCacheMap;
  /** Ventana de deduplicación en días (por defecto 7). */
  dedupDays?: number;
  /** Límite de items a inspeccionar por feed multitienda (por defecto 15). */
  maxItems?: number;
  /** Límite máximo de llamadas resolveFinalUrl() por feed para proteger cuota de subrequests. */
  maxRedirectResolves?: number;
  /** Descarta ofertas que nadie va a recibir antes de gastar peticiones en resolver su enlace. */
  isWanted?: (deal: DealMessageData) => boolean;
}

/** Intentos fallidos de encontrar la tienda de un artículo, para no insistir sin fin. */
const failedResolves = new Map<string, number>();
const MAX_RESOLVE_ATTEMPTS = 3;
const MAX_FAILED_RESOLVES = 500;

/** Obliga a descargar entero el feed la próxima vez, aunque no haya cambiado. */
export function forgetFeedVersion(url: string): void {
  conditionalHttpCache.delete(url);
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getItemLink(item: RawRssItem): string {
  if (typeof item.link === 'string') return item.link;
  if (item.link && typeof item.link['@_href'] === 'string') {
    return item.link['@_href'];
  }
  return '';
}

function shortHash(value: string): string {
  return stableShortHash(value);
}

/**
 * Extrae la URL destino real si viene envuelta en un redirect de afiliado (ej. digidip, awin).
 */
function unwrapRedirectTarget(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ['url', 'u', 'ued', 'dest', 'target']) {
      const inner = parsed.searchParams.get(key);
      if (inner && /^https?:\/\//i.test(inner)) {
        return inner;
      }
    }
  } catch {
    // ignore
  }
  return rawUrl;
}

/**
 * Para feeds españoles cuyo RSS solo trae texto sin enlace directo a tienda
 * (Blogdechollos y Ofertitas), obtiene el ASIN de Amazon o la URL directa de la tienda
 * con una única petición ligera.
 */
async function resolveStoreFromBlogItem(
  itemLink: string
): Promise<{ asin: string | null; directStore: { url: string; storeName: string } | null }> {
  if (!itemLink) return { asin: null, directStore: null };

  // 1) Blogdechollos: https://www.blogdechollos.com/ofertas/...-2126220/ -> /salir/2126220/ (302 sin descargar HTML)
  const bdcMatch = itemLink.match(/blogdechollos\.com\/.*?-(\d{5,9})\/?(?:[?#]|$)/i);
  if (bdcMatch?.[1]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`https://www.blogdechollos.com/salir/${bdcMatch[1]}/`, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      const location = res.headers.get('location');
      if (location) {
        const target = unwrapRedirectTarget(location);
        const asin = extractAsin(target);
        if (asin) return { asin, directStore: null };
        const directStore = extractDirectStoreUrl(target);
        if (directStore) return { asin: null, directStore };
      }
    } catch {
      // ignore timeout/network error
    } finally {
      clearTimeout(timer);
    }
    return { asin: null, directStore: null };
  }

  // 2) Ofertitas: el primer bloque tras <h1> contiene ?asin=B0... o enlace directo a tienda
  if (/ofertitas\.es\//i.test(itemLink)) {
    const html = await fetchTextWithTimeout(itemLink, 6000, false);
    if (!html) return { asin: null, directStore: null };

    const h1Index = html.search(/<h1\b/i);
    const mainSlice =
      h1Index >= 0 ? html.slice(h1Index, h1Index + 8000) : html.slice(0, 12000);

    const asinFromSlice = extractAsin(mainSlice);
    if (asinFromSlice) {
      return { asin: asinFromSlice, directStore: null };
    }

    const directStore = extractDirectStoreUrl(mainSlice);
    if (directStore) {
      return { asin: null, directStore };
    }
  }

  return { asin: null, directStore: null };
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 10000,
  useConditionalHttp = false
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept:
        'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    };

    if (useConditionalHttp) {
      const prev = conditionalHttpCache.get(url);
      if (prev?.etag) headers['If-None-Match'] = prev.etag;
      if (prev?.lastModified) headers['If-Modified-Since'] = prev.lastModified;
    }

    const response = await fetch(url, {
      signal: controller.signal,
      headers,
    });

    if (response.status === 304) {
      return null;
    }

    if (!response.ok) {
      console.warn(`[Fetcher] ${url} devolvió HTTP ${response.status}`);
      return null;
    }

    if (useConditionalHttp) {
      const etag = response.headers.get('etag') ?? undefined;
      const lastModified = response.headers.get('last-modified') ?? undefined;
      if (etag || lastModified) {
        conditionalHttpCache.set(url, { etag, lastModified });
      }
    }

    return await response.text();
  } catch (error) {
    console.warn(`[Fetcher] Error leyendo ${url}:`, (error as Error).message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCheapShark(
  source: FeedSource,
  minDiscountPercent: number,
  useConditionalHttp = false
): Promise<DealMessageData[]> {
  const raw = await fetchTextWithTimeout(source.url, 10000, useConditionalHttp);
  if (!raw) return [];

  let items: CheapSharkDeal[];
  try {
    items = JSON.parse(raw) as CheapSharkDeal[];
  } catch {
    return [];
  }

  const deals: DealMessageData[] = [];
  for (const item of items) {
    const discountPercent = Math.round(Number.parseFloat(item.savings));
    if (!Number.isFinite(discountPercent) || discountPercent < minDiscountPercent) {
      continue;
    }

    const currentPrice = Number.parseFloat(item.salePrice);
    const oldPrice = Number.parseFloat(item.normalPrice);
    const storeName = CHEAPSHARK_STORES[item.storeID] ?? 'PC Digital';

    const resolvedCategory: CategoryId =
      source.category === 'auto' ? 'gaming' : source.category;

    deals.push({
      id: `cs:${shortHash(item.dealID)}`,
      title: item.title,
      category: resolvedCategory,
      storeName,
      url: `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(item.dealID)}`,
      currentPrice: Number.isFinite(currentPrice) ? currentPrice : null,
      oldPrice: Number.isFinite(oldPrice) && oldPrice > currentPrice ? oldPrice : null,
      discountPercent,
      sourceName: source.name,
      isPriceDropSource: true,
      isAffiliate: false,
    });
  }

  return deals;
}

async function fetchGamerPower(
  source: FeedSource,
  useConditionalHttp = false
): Promise<DealMessageData[]> {
  const raw = await fetchTextWithTimeout(source.url, 10000, useConditionalHttp);
  if (!raw) return [];

  let items: GamerPowerGiveaway[];
  try {
    items = JSON.parse(raw) as GamerPowerGiveaway[];
  } catch {
    return [];
  }

  return items.slice(0, 10).map((item) => {
    const worthMatch = item.worth?.match(/(\d+(?:[.,]\d{2})?)/);
    const oldPrice = worthMatch ? Number.parseFloat(worthMatch[1].replace(',', '.')) : null;
    const storeName = item.platforms?.split(',')[0]?.trim() || 'PC / Consola';

    const resolvedCategory: CategoryId =
      source.category === 'auto' ? 'gratis' : source.category;

    return {
      id: `gp:${item.id}`,
      title: item.title,
      category: resolvedCategory,
      storeName,
      url: item.open_giveaway_url,
      currentPrice: 0,
      oldPrice: oldPrice && Number.isFinite(oldPrice) ? oldPrice : null,
      discountPercent: 100,
      sourceName: source.name,
      isPriceDropSource: true,
      isAffiliate: false,
    };
  });
}

async function fetchRss(
  source: FeedSource,
  affiliateTag: string | undefined,
  minDiscountPercent: number,
  options: FetchSourceOptions = {}
): Promise<DealMessageData[]> {
  const {
    useConditionalHttp = false,
    knownCache,
    dedupDays = 7,
    maxItems = 15,
    maxRedirectResolves = 6,
    isWanted,
  } = options;

  const xml = await fetchTextWithTimeout(source.url, 10000, useConditionalHttp);
  if (!xml) return [];

  const parsed = parser.parse(xml) as {
    rss?: { channel?: { item?: RawRssItem | RawRssItem[] } };
    feed?: { entry?: RawRssItem | RawRssItem[] };
  };

  const items = [
    ...toArray(parsed.rss?.channel?.item),
    ...toArray(parsed.feed?.entry),
  ].slice(
    0,
    // Los feeds de Amazon apenas cambian en una semana: si solo miramos los primeros, ya
    // enviados, nunca llegamos al resto. No gastan peticiones extra, así que se leen enteros
    source.type === 'amazon_rss' ? undefined : maxItems
  );

  const deals: DealMessageData[] = [];
  const seenInBatch = new Set<string>();
  let redirectResolvesUsed = 0;

  for (const item of items) {
    const rawTitle = stripHtml(String(item.title ?? '')).slice(0, 180);
    if (!rawTitle) continue;

    const itemLink = getItemLink(item);
    const cleanTitleCandidate = cleanDealTitle(rawTitle) || rawTitle;

    // Si el artículo RSS ya está en caché (por título o por URL del post), lo saltamos ANTES de hacer resolveFinalUrl()
    if (knownCache && source.type !== 'amazon_rss') {
      if (
        !shouldSendFromCache(
          knownCache,
          makeTitleDedupId(cleanTitleCandidate),
          null,
          dedupDays
        )
      ) {
        continue;
      }
      if (
        itemLink &&
        !shouldSendFromCache(
          knownCache,
          makeLinkDedupId(itemLink),
          null,
          dedupDays
        )
      ) {
        continue;
      }
    }

    const rawBody = [
      item.description ?? '',
      item.summary ?? '',
      item['content:encoded'] ?? '',
    ].join(' ');
    const plainBody = stripHtml(rawBody);
    const priceInfo = parsePriceInfo(rawTitle, plainBody);

    // Intentamos detectar enlace de Amazon para añadir tag de afiliado
    const amazonCandidates = [
      itemLink,
      ...extractAmazonUrlsFromText(rawBody),
    ].filter((u) => Boolean(u) && isAmazonOrShortUrl(u));

    let asin: string | null = null;
    for (const candidate of amazonCandidates) {
      const direct = extractAsin(candidate);
      if (direct) {
        asin = direct;
        break;
      }
      if (source.type === 'amazon_rss' && redirectResolvesUsed < maxRedirectResolves) {
        redirectResolvesUsed++;
        const resolved = await resolveFinalUrl(candidate);
        const fromResolved = extractAsin(resolved);
        if (fromResolved) {
          asin = fromResolved;
          break;
        }
      }
    }

    // Para fuentes exclusivas de Amazon, exigimos ASIN y % >= minDiscountPercent
    if (source.type === 'amazon_rss') {
      if (!asin || source.category === 'auto') continue;
      if (
        priceInfo.discountPercent === null ||
        priceInfo.discountPercent < minDiscountPercent
      ) {
        continue;
      }
      const dealId = `amz:${asin}`;
      if (seenInBatch.has(dealId)) continue;
      seenInBatch.add(dealId);

      // Si viene de Electrónica/Ropa pero es claramente un reloj o móvil/audio, lo clasificamos fino
      let finalCategory: CategoryId = source.category;
      if (source.category === 'tech' || source.category === 'ropa') {
        const refined = classifySpanishDealCategory(cleanTitleCandidate);
        if (refined === 'relojes' || refined === 'moviles') {
          finalCategory = refined;
        }
      }

      deals.push({
        id: dealId,
        asin,
        title: cleanTitleCandidate,
        category: finalCategory,
        storeName: 'Amazon.es',
        url: buildAffiliateUrl(asin, affiliateTag),
        currentPrice: priceInfo.currentPrice,
        oldPrice: priceInfo.oldPrice,
        discountPercent: priceInfo.discountPercent,
        sourceName: source.name,
        ...(itemLink ? { sourceItemUrl: itemLink } : {}),
        isPriceDropSource: true,
        isAffiliate: true,
      });
      continue;
    }

    // Para fuentes multitienda (Blogdechollos, Ofertitas, Compradicción):
    // Exigimos enlace directo a tienda final (Amazon o tienda conocida) y descartamos noticias/blogs.
    if (isEditorialOrNewsTitle(rawTitle)) continue;

    const rssCats = toArray(item.category)
      .map((c) => (typeof c === 'string' ? c : c?.['#text'] ?? ''))
      .filter(Boolean);

    const detectedCategory: CategoryId | null =
      source.category === 'auto'
        ? classifySpanishDealCategory(rawTitle, rssCats, plainBody)
        : source.category;

    if (!detectedCategory) continue;

    // Si tiene % explícito pero está por debajo del mínimo base, lo saltamos antes de hacer llamadas extra
    if (
      priceInfo.discountPercent !== null &&
      priceInfo.discountPercent < minDiscountPercent
    ) {
      continue;
    }

    if (
      isWanted &&
      !isWanted({
        id: '',
        title: cleanTitleCandidate,
        category: detectedCategory,
        storeName: '',
        url: itemLink,
        ...priceInfo,
        sourceName: source.name,
        isPriceDropSource: false,
      })
    ) {
      continue;
    }

    // Si hay enlaces acortados de Amazon en multitienda, los resolvemos (con límite) para sacar el ASIN
    if (!asin && amazonCandidates.length > 0 && redirectResolvesUsed < maxRedirectResolves) {
      for (const candidate of amazonCandidates.slice(0, 2)) {
        if (redirectResolvesUsed >= maxRedirectResolves) break;
        redirectResolvesUsed++;
        const resolved = await resolveFinalUrl(candidate);
        const fromResolved = extractAsin(resolved);
        if (fromResolved) {
          asin = fromResolved;
          break;
        }
      }
    }

    let directStore = asin ? null : extractDirectStoreUrl(rawBody);

    // Blogdechollos y Ofertitas no incluyen el enlace de tienda dentro del XML del RSS:
    // lo resolvemos con 1 sola petición ligera solo para chollos nuevos que pasan categoría y %
    if (
      !asin &&
      !directStore &&
      itemLink &&
      (failedResolves.get(itemLink) ?? 0) < MAX_RESOLVE_ATTEMPTS &&
      redirectResolvesUsed < maxRedirectResolves
    ) {
      redirectResolvesUsed++;
      const resolvedBlog = await resolveStoreFromBlogItem(itemLink);
      asin = resolvedBlog.asin;
      directStore = resolvedBlog.directStore;
      if (!asin && !directStore) {
        const attempts = (failedResolves.get(itemLink) ?? 0) + 1;
        if (failedResolves.size >= MAX_FAILED_RESOLVES) failedResolves.clear();
        failedResolves.set(itemLink, attempts);
        if (attempts < MAX_RESOLVE_ATTEMPTS) forgetFeedVersion(source.url);
      }
    }
    if (redirectResolvesUsed >= maxRedirectResolves) forgetFeedVersion(source.url);

    if (!asin && !directStore) {
      // Sin enlace directo a tienda final -> descartamos para no mandar a noticias/blogs
      continue;
    }

    const finalUrl = asin
      ? buildAffiliateUrl(asin, affiliateTag)
      : directStore!.url;
    const storeName = asin ? 'Amazon.es' : directStore!.storeName;

    const dealId = asin
      ? `amz:${asin}`
      : `rss:${shortHash(canonicalizeUrlForId(finalUrl))}`;
    if (seenInBatch.has(dealId)) continue;
    seenInBatch.add(dealId);

    deals.push({
      id: dealId,
      ...(asin ? { asin } : {}),
      title: cleanTitleCandidate,
      category: detectedCategory,
      storeName,
      url: finalUrl,
      currentPrice: priceInfo.currentPrice,
      oldPrice: priceInfo.oldPrice,
      discountPercent: priceInfo.discountPercent,
      sourceName: source.name,
      ...(itemLink ? { sourceItemUrl: itemLink } : {}),
      isPriceDropSource: false,
      isAffiliate: Boolean(asin),
    });
  }

  return deals;
}

export async function fetchDealsFromSource(
  source: FeedSource,
  affiliateTag?: string,
  minDiscountPercent = 20,
  options: FetchSourceOptions = {}
): Promise<DealMessageData[]> {
  const { bypassMemoryCache = false, useConditionalHttp = false } = options;
  const cacheKey = `${source.type}|${source.url}|${affiliateTag ?? ''}|${minDiscountPercent}`;

  if (!bypassMemoryCache) {
    const cached = feedCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.deals;
    }
  }

  let deals: DealMessageData[] = [];
  if (source.type === 'cheapshark') {
    deals = await fetchCheapShark(source, minDiscountPercent, useConditionalHttp);
  } else if (source.type === 'gamerpower') {
    deals = await fetchGamerPower(source, useConditionalHttp);
  } else {
    deals = await fetchRss(
      source,
      affiliateTag,
      minDiscountPercent,
      options
    );
  }

  if (!bypassMemoryCache) {
    feedCache.set(cacheKey, { fetchedAt: Date.now(), deals });
  }
  return deals;
}
