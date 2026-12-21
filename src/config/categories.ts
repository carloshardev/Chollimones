export type CategoryId =
  | 'tech'
  | 'ropa'
  | 'gaming'
  | 'gratis'
  | 'hogar'
  | 'deporte'
  | 'bricolaje'
  | 'multitienda';

export type FeedSourceType =
  | 'amazon_rss'
  | 'multistore_rss'
  | 'cheapshark'
  | 'gamerpower';

export interface FeedSource {
  name: string;
  url: string;
  category: CategoryId;
  type: FeedSourceType;
  /** Si es true, la fuente compara contra histórico de precios o son juegos 100% gratis. */
  isPriceDropSource?: boolean;
}

export interface CategoryConfig {
  id: CategoryId;
  label: string;
  emoji: string;
  hashtag: string;
}

export const CATEGORIES: Record<CategoryId, CategoryConfig> = {
  tech: {
    id: 'tech',
    label: 'Tecnología',
    emoji: '💻',
    hashtag: '#Tecnologia',
  },
  ropa: {
    id: 'ropa',
    label: 'Ropa y Calzado',
    emoji: '👟',
    hashtag: '#Ropa',
  },
  gaming: {
    id: 'gaming',
    label: 'Videojuegos',
    emoji: '🎮',
    hashtag: '#Videojuegos',
  },
  gratis: {
    id: 'gratis',
    label: 'Juegos Gratis',
    emoji: '🎁',
    hashtag: '#JuegosGratis',
  },
  hogar: {
    id: 'hogar',
    label: 'Hogar',
    emoji: '🏠',
    hashtag: '#Hogar',
  },
  deporte: {
    id: 'deporte',
    label: 'Deporte',
    emoji: '🏋️',
    hashtag: '#Deporte',
  },
  bricolaje: {
    id: 'bricolaje',
    label: 'Bricolaje',
    emoji: '🛠️',
    hashtag: '#Bricolaje',
  },
  multitienda: {
    id: 'multitienda',
    label: 'Multitienda ES',
    emoji: '🛍️',
    hashtag: '#Multitienda',
  },
};

export const CATEGORY_LIST: CategoryConfig[] = Object.values(CATEGORIES);

export const DEFAULT_USER_CATEGORIES: CategoryId[] = ['tech', 'ropa', 'gratis'];

/**
 * Fuentes gratuitas:
 * - Amazon ES por histórico (CamelCamelCamel)
 * - PC Gaming (Steam, GOG, Humble, Fanatical, Epic vía CheapShark)
 * - Juegos 100% Gratis (Epic, Steam, GOG, Prime vía GamerPower)
 * - Multitienda España (Blogdechollos, Ofertitas, Compradicción)
 */
export const FEED_SOURCES: FeedSource[] = [
  // --- AMAZON ES (HISTÓRICO) ---
  {
    name: 'CamelCamelCamel ES - Electrónica',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=electronica',
    category: 'tech',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Informática',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=informatica',
    category: 'tech',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Zapatos y Complementos',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=zapatos-y-complementos',
    category: 'ropa',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Videojuegos',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=videojuegos',
    category: 'gaming',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Hogar',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=hogar',
    category: 'hogar',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Deporte y Aire Libre',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=deportes-y-aire-libre',
    category: 'deporte',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Bricolaje y Herramientas',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=bricolaje-y-herramientas',
    category: 'bricolaje',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  // --- PC GAMING (STEAM, GOG, HUMBLE, EPIC, FANATICAL) ---
  {
    name: 'CheapShark PC Deals',
    url: 'https://www.cheapshark.com/api/1.0/deals?onSale=1&upperPrice=40&pageSize=15&sortBy=Deal%20Rating&metacritic=70',
    category: 'gaming',
    type: 'cheapshark',
    isPriceDropSource: true,
  },
  // --- JUEGOS GRATIS (EPIC, STEAM, GOG, PRIME) ---
  {
    name: 'GamerPower Juegos Gratis',
    url: 'https://www.gamerpower.com/api/giveaways?type=game&sort-by=popularity',
    category: 'gratis',
    type: 'gamerpower',
    isPriceDropSource: true,
  },
  // --- MULTITIENDA ESPAÑA (PCCOMPONENTES, MEDIAMARKT, NIKE, AMAZON, ETC.) ---
  {
    name: 'Blogdechollos',
    url: 'https://www.blogdechollos.com/feed/',
    category: 'multitienda',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
  {
    name: 'Ofertitas',
    url: 'https://www.ofertitas.es/feed/',
    category: 'multitienda',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
  {
    name: 'Compradicción',
    url: 'https://www.compradiccion.com/index.xml',
    category: 'multitienda',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
];

export function isValidCategory(value: string): value is CategoryId {
  return value in CATEGORIES;
}
