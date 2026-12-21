import { XMLParser } from 'fast-xml-parser';
import type { FeedSource } from '../config/categories.js';
import {
  buildAffiliateUrl,
  cleanDealTitle,
  extractAmazonUrlsFromText,
  extractAsin,
  isAmazonOrShortUrl,
  parsePriceInfo,
  resolveFinalUrl,
} from './amazon.js';
import type { DealMessageData } from './telegram.js';

interface RawRssItem {
  title?: string;
  link?: string | { '@_href'?: string };
  description?: string;
  summary?: string;
  'content:encoded'?: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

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

const CACHE_TTL_MS = 10 * 60 * 1000;
const feedCache = new Map<string, { fetchedAt: number; deals: DealMessageData[] }>();

export async function fetchDealsFromSource(
  source: FeedSource,
  affiliateTag?: string,
  minDiscountPercent = 40
): Promise<DealMessageData[]> {
  const cacheKey = `${source.url}|${affiliateTag ?? ''}|${minDiscountPercent}`;
  const cached = feedCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.deals;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  let xml: string;
  try {
    const response = await fetch(source.url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; ChollosBot/0.1; +https://t.me/)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });

    if (!response.ok) {
      console.warn(`[RSS] ${source.name} devolvió HTTP ${response.status}`);
      return [];
    }

    xml = await response.text();
  } catch (error) {
    console.warn(`[RSS] Error leyendo ${source.name}:`, (error as Error).message);
    return [];
  } finally {
    clearTimeout(timer);
  }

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
    const title = stripHtml(String(item.title ?? '')).slice(0, 180);
    if (!title) continue;

    const rawBody = [
      item.description ?? '',
      item.summary ?? '',
      item['content:encoded'] ?? '',
    ].join(' ');

    const candidateUrls = [
      getItemLink(item),
      ...extractAmazonUrlsFromText(rawBody),
    ].filter((u) => Boolean(u) && isAmazonOrShortUrl(u));

    if (candidateUrls.length === 0) continue;

    let asin: string | null = null;
    for (const candidate of candidateUrls) {
      const direct = extractAsin(candidate);
      if (direct) {
        asin = direct;
        break;
      }
      const resolved = await resolveFinalUrl(candidate);
      const fromResolved = extractAsin(resolved);
      if (fromResolved) {
        asin = fromResolved;
        break;
      }
    }

    if (!asin || seenInBatch.has(asin)) continue;
    seenInBatch.add(asin);

    const priceInfo = parsePriceInfo(`${title} ${stripHtml(rawBody)}`);

    // Filtro estricto: solo chollos con bajada igual o superior al mínimo (ej. >= 40%)
    if (
      priceInfo.discountPercent === null ||
      priceInfo.discountPercent < minDiscountPercent
    ) {
      continue;
    }

    deals.push({
      asin,
      title: cleanDealTitle(title) || title,
      category: source.category,
      affiliateUrl: buildAffiliateUrl(asin, affiliateTag),
      currentPrice: priceInfo.currentPrice,
      oldPrice: priceInfo.oldPrice,
      discountPercent: priceInfo.discountPercent,
      sourceName: source.name,
      isPriceDropSource: source.isPriceDropSource,
    });
  }

  feedCache.set(cacheKey, { fetchedAt: Date.now(), deals });
  return deals;
}
