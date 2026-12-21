export type CategoryId =
  | 'tech'
  | 'moviles'
  | 'ropa'
  | 'relojes'
  | 'gaming'
  | 'gratis'
  | 'hogar'
  | 'belleza'
  | 'deporte'
  | 'bricolaje'
  | 'juguetes'
  | 'motor';

export type FeedSourceType =
  | 'amazon_rss'
  | 'multistore_rss'
  | 'cheapshark'
  | 'gamerpower';

export interface FeedSource {
  name: string;
  url: string;
  /** 'auto' clasifica cada chollo automáticamente en la categoría temática correspondiente. */
  category: CategoryId | 'auto';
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
    label: 'Tecnología y PC',
    emoji: '💻',
    hashtag: '#Tecnologia',
  },
  moviles: {
    id: 'moviles',
    label: 'Móviles y Audio',
    emoji: '📱',
    hashtag: '#MovilesYAudio',
  },
  ropa: {
    id: 'ropa',
    label: 'Ropa y Calzado',
    emoji: '👟',
    hashtag: '#Ropa',
  },
  relojes: {
    id: 'relojes',
    label: 'Relojes',
    emoji: '⌚',
    hashtag: '#Relojes',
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
    label: 'Hogar y Cocina',
    emoji: '🏠',
    hashtag: '#Hogar',
  },
  belleza: {
    id: 'belleza',
    label: 'Perfumes y Belleza',
    emoji: '🧴',
    hashtag: '#Belleza',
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
  juguetes: {
    id: 'juguetes',
    label: 'Juguetes y LEGO',
    emoji: '🧸',
    hashtag: '#Juguetes',
  },
  motor: {
    id: 'motor',
    label: 'Coche y Moto',
    emoji: '🚗',
    hashtag: '#Motor',
  },
};

export const CATEGORY_LIST: CategoryConfig[] = Object.values(CATEGORIES);

export const DEFAULT_USER_CATEGORIES: CategoryId[] = ['tech', 'ropa', 'gratis'];

/**
 * Fuentes gratuitas:
 * - Amazon ES por histórico (CamelCamelCamel)
 * - PC Gaming (Steam, GOG, Humble, Fanatical, Epic vía CheapShark)
 * - Juegos 100% Gratis (Epic, Steam, GOG, Prime vía GamerPower)
 * - Multitienda España siempre activo y autoclasificado (Blogdechollos, Ofertitas, Compradicción)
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
  {
    name: 'CamelCamelCamel ES - Juguetes y Juegos',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=juguetes-y-juegos',
    category: 'juguetes',
    type: 'amazon_rss',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Salud y Cuidado Personal',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=salud-y-cuidado-personal',
    category: 'belleza',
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
  // --- MULTITIENDA ESPAÑA (SIEMPRE ACTIVO, AUTOCLASIFICADO POR CATEGORÍA) ---
  {
    name: 'Blogdechollos',
    url: 'https://www.blogdechollos.com/feed/',
    category: 'auto',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
  {
    name: 'Ofertitas',
    url: 'https://www.ofertitas.es/feed/',
    category: 'auto',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
  {
    name: 'Compradicción',
    url: 'https://www.compradiccion.com/index.xml',
    category: 'auto',
    type: 'multistore_rss',
    isPriceDropSource: false,
  },
];

export function isValidCategory(value: string): value is CategoryId {
  return value in CATEGORIES;
}
