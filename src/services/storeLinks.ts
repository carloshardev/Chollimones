export interface DirectStoreMatch {
  url: string;
  storeName: string;
}

const DIRECT_STORE_DOMAINS: Array<[RegExp, string]> = [
  [/pccomponentes\.com/i, 'PcComponentes'],
  [/mediamarkt\.es/i, 'MediaMarkt'],
  [/elcorteingles\.es/i, 'El Corte Inglés'],
  [/miravia\.es/i, 'Miravia'],
  [/aliexpress\.(?:com|es)/i, 'AliExpress'],
  [/decathlon\.es/i, 'Decathlon'],
  [/carrefour\.es/i, 'Carrefour'],
  [/nike\.com/i, 'Nike'],
  [/adidas\.es/i, 'Adidas'],
  [/zalando\.es/i, 'Zalando'],
  [/fnac\.es/i, 'Fnac'],
  [/leroymerlin\.es/i, 'Leroy Merlin'],
  [/ikea\.com/i, 'IKEA'],
  [/game\.es/i, 'GAME'],
  [/xtralife\.com/i, 'Xtralife'],
  [/ebay\.es/i, 'eBay'],
  [/sprinter\.es/i, 'Sprinter'],
  [/jdsports\.es/i, 'JD Sports'],
  [/druni\.es/i, 'Druni'],
  [/primor\.eu/i, 'Primor'],
  [/apple\.com/i, 'Apple'],
  [/samsung\.com/i, 'Samsung'],
  [/mi\.com/i, 'Xiaomi'],
  [/store\.steampowered\.com/i, 'Steam'],
  [/store\.epicgames\.com/i, 'Epic Games'],
  [/gog\.com/i, 'GOG'],
];

const EDITORIAL_TITLE_PATTERNS = [
  /^(?:los|las)\s+\d+\s+mejores\b/i,
  /^gu[ií]a\s+de\s+compra\b/i,
  /^(?:an[aá]lisis|review|opini[oó]n)\b/i,
  /^cu[aá]ndo\s+(?:es|empieza)\b/i,
];

export function isEditorialOrNewsTitle(title: string): boolean {
  const trimmed = title.trim();
  return EDITORIAL_TITLE_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Extrae el primer enlace directo a una tienda final real (no blogs/noticias)
 * desde un bloque de texto o HTML de un feed RSS.
 */
export function extractDirectStoreUrl(htmlOrText: string): DirectStoreMatch | null {
  const matches = htmlOrText.match(/https?:\/\/[^\s"'<>)]+/gi) ?? [];

  for (const rawUrl of matches) {
    const cleanUrl = rawUrl.replace(/&amp;/g, '&');
    // Ignoramos imágenes/assets estáticos
    if (/\.(?:jpg|jpeg|png|gif|webp|svg|css|js)(?:[?#]|$)/i.test(cleanUrl)) {
      continue;
    }

    for (const [pattern, storeName] of DIRECT_STORE_DOMAINS) {
      if (pattern.test(cleanUrl)) {
        return { url: cleanUrl, storeName };
      }
    }
  }

  return null;
}
