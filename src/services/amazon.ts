export interface PriceInfo {
  currentPrice: number | null;
  oldPrice: number | null;
  discountPercent: number | null;
}

const ASIN_PATTERNS = [
  /\/dp\/([A-Z0-9]{10})(?:[/?#"'\s]|$)/i,
  /\/gp\/product\/([A-Z0-9]{10})(?:[/?#"'\s]|$)/i,
  /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#"'\s]|$)/i,
  /\/product\/([A-Z0-9]{10})(?:[/?#"'\s]|$)/i,
  /[?&]asin=([A-Z0-9]{10})(?:[&#"'\s]|$)/i,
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

const PRICE_REGEX =
  /(?:€\s*(\d{1,5}(?:[.,]\d{1,3})?)|(\d{1,5}(?:[.,]\d{1,3})?)\s*(?:€|euros?\b|eur\b))/gi;

const SHIPPING_BEFORE_RE =
  /(?:env[ií]o|gastos\s+de\s+env[ií]o|portes|suscripci[oó]n|cuota|desde\s+solo)\s*(?:de|por|:)?\s*$/i;
const MONTHLY_AFTER_RE = /^\s*(?:\/\s*mes|al\s+mes|mensual(?:es)?|€\/mes)\b/i;

const SAVINGS_AFTER_RE =
  /^\s*(?:de\s+ahorro|menos\b|m[aá]s\s+barat[oa]s?\b|por\s+debajo\s+de\s+los\s+\d)/i;
const SAVINGS_BEFORE_RE = /(?:ahorr[ao]s?|ahorro\s+de|descuento\s+de)\s*$/i;
const EXPLICIT_SAVINGS_RE =
  /(?:con\s+)?€?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|eur\b)\s+(?:de\s+ahorro|menos\b|m[aá]s\s+barat[oa]s?\b)|(?:ahorr[ao]s?|ahorro\s+de)\s+€?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|eur\b)/i;

const EXPLICIT_OLD_PRICE_RE =
  /(?:antes|pvp|precio\s+(?:oficial|habitual|recomendado|anterior)|en\s+lugar\s+de|frente\s+a(?:\s+los)?|bajando\s+de|desde\s+los)\s*(?:de\s*)?€?\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(?:€|euros?\b|eur\b)?/i;

function extractEuroPrices(text: string): number[] {
  const prices: number[] = [];
  for (const match of text.matchAll(PRICE_REGEX)) {
    const raw = match[1] || match[2];
    const value = parseEuroAmount(raw);
    if (value === null) continue;

    const index = match.index ?? 0;
    const before = text.slice(Math.max(0, index - 35), index);
    const after = text.slice(index + match[0].length, index + match[0].length + 25);

    if (
      SHIPPING_BEFORE_RE.test(before) ||
      MONTHLY_AFTER_RE.test(after) ||
      SAVINGS_AFTER_RE.test(after) ||
      SAVINGS_BEFORE_RE.test(before)
    ) {
      continue;
    }

    prices.push(value);
  }
  return prices;
}

/**
 * Intenta extraer precio actual, precio anterior y % de descuento desde título y cuerpo RSS.
 * Si se pasa `bodyText` por separado, prioriza siempre el precio del título para evitar
 * confundirlo con gastos de envío o accesorios mencionados en el cuerpo del artículo.
 */
export function parsePriceInfo(titleOrText: string, bodyText?: string): PriceInfo {
  const combined = bodyText ? `${titleOrText} ${bodyText}` : titleOrText;

  // Formato CamelCamelCamel: "down 48.28% (28,00€) to 29,99€ from 57,99€"
  const camelMatch = combined.match(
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

  const discountMatch = (bodyText ? `${titleOrText} ${bodyText.slice(0, 350)}` : titleOrText).match(
    /(?:down\s+|-)(\d{1,2}(?:[.,]\d+)?)%|(\d{1,2}(?:[.,]\d+)?)%\s*(?:off|descuento|menos\b|de\s+(?:descuento|rebaja|ahorro))/i
  );
  let discountPercent = discountMatch
    ? Math.round(
        Number.parseFloat((discountMatch[1] || discountMatch[2]).replace(',', '.'))
      )
    : null;

  const titlePrices = extractEuroPrices(titleOrText);
  const bodySnippet = bodyText ? bodyText.slice(0, 450) : '';
  const bodyPrices = bodySnippet ? extractEuroPrices(bodySnippet) : [];

  let currentPrice: number | null = null;
  let oldPrice: number | null = null;

  if (titlePrices.length === 1) {
    // El título indica explícitamente el precio del chollo (ej. "por solo 449 euros")
    currentPrice = titlePrices[0];

    // Solo tomamos precio anterior del cuerpo si aparece con marcador explícito ("antes X€", "PVP X€")
    const oldMatch = bodySnippet.match(EXPLICIT_OLD_PRICE_RE);
    if (oldMatch?.[1]) {
      const candidateOld = parseEuroAmount(oldMatch[1]);
      if (
        candidateOld !== null &&
        candidateOld > currentPrice &&
        currentPrice / candidateOld >= 0.15
      ) {
        oldPrice = candidateOld;
      }
    }
  } else if (titlePrices.length >= 2) {
    const min = Math.min(titlePrices[0], titlePrices[1]);
    const max = Math.max(titlePrices[0], titlePrices[1]);
    if (max > min && min / max >= 0.15) {
      currentPrice = min;
      oldPrice = max;
    } else {
      currentPrice = titlePrices[0];
    }
  } else if (bodyPrices.length === 1) {
    currentPrice = bodyPrices[0];
  } else if (bodyPrices.length >= 2) {
    const min = Math.min(bodyPrices[0], bodyPrices[1]);
    const max = Math.max(bodyPrices[0], bodyPrices[1]);
    // Evita emparejar un precio de accesorio/envío (ej. 8,99€) con un producto caro (449€)
    if (max > min && min / max >= 0.15) {
      currentPrice = min;
      oldPrice = max;
    } else {
      currentPrice = bodyPrices[0];
    }
  }

  if (currentPrice !== null && oldPrice === null) {
    const savingsMatch = (
      bodyText ? `${titleOrText} ${bodySnippet}` : titleOrText
    ).match(EXPLICIT_SAVINGS_RE);
    const rawSavings = savingsMatch?.[1] || savingsMatch?.[2];
    if (rawSavings) {
      const savings = parseEuroAmount(rawSavings);
      if (savings !== null && savings > 0) {
        const candidateOld = Number((currentPrice + savings).toFixed(2));
        if (currentPrice / candidateOld >= 0.15) {
          oldPrice = candidateOld;
        }
      }
    }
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
