export type CategoryId =
  | 'tech'
  | 'ropa'
  | 'gaming'
  | 'hogar'
  | 'deporte'
  | 'bricolaje';

export interface FeedSource {
  name: string;
  url: string;
  category: CategoryId;
  /** Si es true, la fuente ya compara contra histórico de precios (ej. CamelCamelCamel). */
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
};

export const CATEGORY_LIST: CategoryConfig[] = Object.values(CATEGORIES);

export const DEFAULT_USER_CATEGORIES: CategoryId[] = ['tech', 'ropa'];

/**
 * Fuentes RSS gratuitas de CamelCamelCamel España (bajadas >= 20% en últimos 7 días).
 * Cada usuario filtra luego por su propio % mínimo (20/30/40/50/60%), precio máximo y modo histórico.
 */
export const FEED_SOURCES: FeedSource[] = [
  {
    name: 'CamelCamelCamel ES - Electrónica',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=electronica',
    category: 'tech',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Informática',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=informatica',
    category: 'tech',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Zapatos y Complementos',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=zapatos-y-complementos',
    category: 'ropa',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Videojuegos',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=videojuegos',
    category: 'gaming',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Hogar',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=hogar',
    category: 'hogar',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Deporte y Aire Libre',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=deportes-y-aire-libre',
    category: 'deporte',
    isPriceDropSource: true,
  },
  {
    name: 'CamelCamelCamel ES - Bricolaje y Herramientas',
    url: 'https://es.camelcamelcamel.com/top_drops/feed?t=relative&i=7&s=relative&d=20&bn=bricolaje-y-herramientas',
    category: 'bricolaje',
    isPriceDropSource: true,
  },
];

export function isValidCategory(value: string): value is CategoryId {
  return value in CATEGORIES;
}
