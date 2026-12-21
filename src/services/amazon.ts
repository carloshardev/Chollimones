export interface PriceInfo {
  currentPrice: number | null;
  oldPrice: number | null;
  discountPercent: number | null;
}

const ASIN_PATTERNS = [
  /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /[?&]asin=([A-Z0-9]{10})(?:&|$)/i,
];

/**
 * Extrae el ASIN (10 caracteres alfanuméricos) de una URL de Amazon o CamelCamelCamel.
 */
export function extractAsin(url: string): string | null {
  for (const pattern of ASIN_PATTERNS) {
    const match = url.match(pattern);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

export function isAmazonOrShortUrl(url: string): boolean {
  return /(?:amazon\.es|amzn\.to|amzn\.eu|camelcamelcamel\.com)/i.test(url);
}

/**
 * Construye una URL limpia de Amazon España con tu tag de afiliado.
 */
export function buildAffiliateUrl(asin: string, affiliateTag?: string): string {
  const cleanAsin = asin.trim().toUpperCase();
  const base = `https://www.amazon.es/dp/${cleanAsin}`;
  const tag = affiliateTag?.trim();
  return tag ? `${base}?tag=${encodeURIComponent(tag)}` : base;
}

/**
 * Resuelve redirecciones de enlaces acortados (ej. amzn.to) para obtener la URL final de Amazon.
 */
export async function resolveFinalUrl(
  url: string,
  timeoutMs = 5000
): Promise<string> {
  if (extractAsin(url)) {
    return url;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; ChollosBot/0.1; +https://t.me/)',
      },
    });
    return response.url || url;
  } catch {
    return url;
  } finally {
    clearTimeout(timer);
  }
}

function parseEuroAmount(raw: string): number | null {
  let normalized = raw.trim();
  if (normalized.includes(',') && normalized.includes('.')) {
    // Determina cuál es el separador decimal según el último símbolo
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  } else if (/\.\d{3}$/.test(normalized)) {
    // Ej. "1.299" como separador de miles
    normalized = normalized.replace(/\./g, '');
  }

  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Intenta extraer precio actual, precio anterior y % de descuento desde texto/título RSS.
 */
export function parsePriceInfo(text: string): PriceInfo {
  // Formato CamelCamelCamel: "down 48.28% (28,00€) to 29,99€ from 57,99€"
  const camelMatch = text.match(
    /down\s+(\d{1,2}(?:[.,]\d+)?)\s*%[^€]*?\([^)]+\)\s*to\s*€?\s*(\d{1,5}(?:[.,]\d{2})?)\s*€?\s*from\s*€?\s*(\d{1,5}(?:[.,]\d{2})?)\s*€?/i
  );
  if (camelMatch) {
    const discountPercent = Math.round(
      Number.parseFloat(camelMatch[1].replace(',', '.'))
    );
    const currentPrice = parseEuroAmount(camelMatch[2]);
    const oldPrice = parseEuroAmount(camelMatch[3]);
    return { currentPrice, oldPrice, discountPercent };
  }

  const discountMatch = text.match(
    /(?:down\s+|-)(\d{1,2}(?:[.,]\d+)?)%|(\d{1,2}(?:[.,]\d+)?)%\s*(?:off|descuento)/i
  );
  let discountPercent = discountMatch
    ? Math.round(
        Number.parseFloat((discountMatch[1] || discountMatch[2]).replace(',', '.'))
      )
    : null;

  const priceMatches = [
    ...text.matchAll(/(?:€\s*(\d{1,5}(?:[.,]\d{2})?)|(\d{1,5}(?:[.,]\d{2})?)\s*€)/g),
  ]
    .map((m) => parseEuroAmount(m[1] || m[2]))
    .filter((n): n is number => n !== null);

  let currentPrice: number | null = null;
  let oldPrice: number | null = null;

  if (priceMatches.length === 1) {
    currentPrice = priceMatches[0];
  } else if (priceMatches.length >= 2) {
    const min = Math.min(priceMatches[0], priceMatches[1]);
    const max = Math.max(priceMatches[0], priceMatches[1]);
    currentPrice = min;
    oldPrice = max > min ? max : null;
  }

  if (
    discountPercent === null &&
    currentPrice !== null &&
    oldPrice !== null &&
    oldPrice > currentPrice
  ) {
    discountPercent = Math.round(((oldPrice - currentPrice) / oldPrice) * 100);
  }

  return { currentPrice, oldPrice, discountPercent };
}

/**
 * Limpia el sufijo de precio de CamelCamelCamel del título para que quede limpio en Telegram.
 */
export function cleanDealTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*-\s*down\s+\d{1,2}(?:[.,]\d+)?%.*$/i, '')
    .replace(/\u200b/g, '')
    .trim();
}

/**
 * Busca URLs candidatas de Amazon dentro de un bloque de texto/HTML (ej. descripción RSS).
 */
export function extractAmazonUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>)]+/gi) ?? [];
  return [...new Set(matches.filter(isAmazonOrShortUrl))];
}
