import { createHash } from 'node:crypto';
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

const KNOWN_SPANISH_STORES: Array<[RegExp, string]> = [
  [/pccomponentes/i, 'PcComponentes'],
  [/mediamarkt/i, 'MediaMarkt'],
  [/el\s*corte\s*ingl[eé]s/i, 'El Corte Inglés'],
  [/miravia/i, 'Miravia'],
  [/aliexpress/i, 'AliExpress'],
  [/decathlon/i, 'Decathlon'],
  [/carrefour/i, 'Carrefour'],
  [/nike/i, 'Nike'],
  [/adidas/i, 'Adidas'],
  [/zalando/i, 'Zalando'],
  [/fnac/i, 'Fnac'],
  [/leroy\s*merlin/i, 'Leroy Merlin'],
  [/ikea/i, 'IKEA'],
  [/amazon/i, 'Amazon.es'],
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

const CACHE_TTL_MS = 10 * 60 * 1000;
const feedCache = new Map<string, { fetchedAt: number; deals: DealMessageData[] }>();

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function getItemLink(item: RawRssItem): string {
  if (typeof item.link === 'string') return item.link;
  if (item.link && typeof item.link['@_href'] === 'string') {
    return item.link['@_href'];
  }
  return '';
}

function shortHash(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 14);
}

function detectStoreName(text: string, fallback: string): string {
  for (const [pattern, name] of KNOWN_SPANISH_STORES) {
    if (pattern.test(text)) return name;
  }
  return fallback;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 10000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) {
      console.warn(`[Fetcher] ${url} devolvió HTTP ${response.status}`);
      return null;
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
  minDiscountPercent: number
): Promise<DealMessageData[]> {
  const raw = await fetchTextWithTimeout(source.url);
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

async function fetchGamerPower(source: FeedSource): Promise<DealMessageData[]> {
  const raw = await fetchTextWithTimeout(source.url);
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
  minDiscountPercent: number
): Promise<DealMessageData[]> {
  const xml = await fetchTextWithTimeout(source.url);
  if (!xml) return [];

  const parsed = parser.parse(xml) as {
    rss?: { channel?: { item?: RawRssItem | RawRssItem[] } };
    feed?: { entry?: RawRssItem | RawRssItem[] };
  };

  const items = [
    ...toArray(parsed.rss?.channel?.item),
    ...toArray(parsed.feed?.entry),
  ].slice(0, 15);

  const deals: DealMessageData[] = [];
  const seenInBatch = new Set<string>();

  for (const item of items) {
    const rawTitle = stripHtml(String(item.title ?? '')).slice(0, 180);
    if (!rawTitle) continue;

    const rawBody = [
      item.description ?? '',
      item.summary ?? '',
      item['content:encoded'] ?? '',
    ].join(' ');
    const itemLink = getItemLink(item);
    const plainText = `${rawTitle} ${stripHtml(rawBody)}`;
    const priceInfo = parsePriceInfo(plainText);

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
      if (source.type === 'amazon_rss') {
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

      const cleanTitle = cleanDealTitle(rawTitle) || rawTitle;
      // Si viene de Electrónica/Ropa pero es claramente un reloj o móvil/audio, lo clasificamos fino
      let finalCategory: CategoryId = source.category;
      if (source.category === 'tech' || source.category === 'ropa') {
        const refined = classifySpanishDealCategory(cleanTitle);
        if (refined === 'relojes' || refined === 'moviles') {
          finalCategory = refined;
        }
      }

      deals.push({
        id: dealId,
        asin,
        title: cleanTitle,
        category: finalCategory,
        storeName: 'Amazon.es',
        url: buildAffiliateUrl(asin, affiliateTag),
        currentPrice: priceInfo.currentPrice,
        oldPrice: priceInfo.oldPrice,
        discountPercent: priceInfo.discountPercent,
        sourceName: source.name,
        isPriceDropSource: true,
        isAffiliate: true,
      });
      continue;
    }

    // Para fuentes multitienda (Blogdechollos, Ofertitas, Compradicción):
    // Exigimos enlace directo a tienda final (Amazon o tienda conocida) y descartamos noticias/blogs.
    if (isEditorialOrNewsTitle(rawTitle)) continue;

    // Si hay enlaces acortados de Amazon en multitienda, los resolvemos para sacar el ASIN
    if (!asin && amazonCandidates.length > 0) {
      for (const candidate of amazonCandidates.slice(0, 2)) {
        const resolved = await resolveFinalUrl(candidate);
        const fromResolved = extractAsin(resolved);
        if (fromResolved) {
          asin = fromResolved;
          break;
        }
      }
    }

    const directStore = asin ? null : extractDirectStoreUrl(rawBody);
    if (!asin && !directStore) {
      // Sin enlace directo a tienda final -> descartamos para no mandar a noticias/blogs
      continue;
    }

    const rssCats = toArray(item.category)
      .map((c) => (typeof c === 'string' ? c : c?.['#text'] ?? ''))
      .filter(Boolean);

    const detectedCategory: CategoryId | null =
      source.category === 'auto'
        ? classifySpanishDealCategory(plainText, rssCats)
        : source.category;

    if (!detectedCategory) continue;

    // Si tiene % explícito pero está por debajo del mínimo base, lo saltamos
    if (
      priceInfo.discountPercent !== null &&
      priceInfo.discountPercent < minDiscountPercent
    ) {
      continue;
    }

    const finalUrl = asin
      ? buildAffiliateUrl(asin, affiliateTag)
      : directStore!.url;
    const storeName = asin ? 'Amazon.es' : directStore!.storeName;

    const dealId = asin ? `amz:${asin}` : `rss:${shortHash(finalUrl)}`;
    if (seenInBatch.has(dealId)) continue;
    seenInBatch.add(dealId);

    deals.push({
      id: dealId,
      ...(asin ? { asin } : {}),
      title: cleanDealTitle(rawTitle) || rawTitle,
      category: detectedCategory,
      storeName,
      url: finalUrl,
      currentPrice: priceInfo.currentPrice,
      oldPrice: priceInfo.oldPrice,
      discountPercent: priceInfo.discountPercent,
      sourceName: source.name,
      isPriceDropSource: false,
      isAffiliate: Boolean(asin),
    });
  }

  return deals;
}

export async function fetchDealsFromSource(
  source: FeedSource,
  affiliateTag?: string,
  minDiscountPercent = 20
): Promise<DealMessageData[]> {
  const cacheKey = `${source.type}|${source.url}|${affiliateTag ?? ''}|${minDiscountPercent}`;
  const cached = feedCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.deals;
  }

  let deals: DealMessageData[] = [];
  if (source.type === 'cheapshark') {
    deals = await fetchCheapShark(source, minDiscountPercent);
  } else if (source.type === 'gamerpower') {
    deals = await fetchGamerPower(source);
  } else {
    deals = await fetchRss(source, affiliateTag, minDiscountPercent);
  }

  feedCache.set(cacheKey, { fetchedAt: Date.now(), deals });
  return deals;
}
