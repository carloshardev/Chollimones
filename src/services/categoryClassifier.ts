import type { CategoryId } from '../config/categories.js';
import { normalizeSearchText } from './dealFilter.js';

/**
 * Ordenado de categorías más específicas a más generales para evitar solapamientos.
 */
const CATEGORY_KEYWORDS: Array<{ category: CategoryId; keywords: string[] }> = [
  {
    category: 'relojes',
    keywords: [
      'reloj',
      'smartwatch',
      'apple watch',
      'galaxy watch',
      'huawei watch',
      'garmin',
      'amazfit',
      'casio',
      'g-shock',
      'seiko',
      'citizen',
      'tissot',
      'festina',
      'fossil',
      'lotus',
      'viceroy',
      'swatch',
      'cronografo',
      'pulsera de actividad',
      'mi band',
    ],
  },
  {
    category: 'moviles',
    keywords: [
      'movil',
      'smartphone',
      'iphone',
      'samsung galaxy',
      'xiaomi',
      'poco ',
      'redmi',
      'google pixel',
      'oneplus',
      'motorola',
      'realme',
      'auricular',
      'airpods',
      'altavoz',
      'jbl',
      'bose',
      'marshall',
      'soundcore',
      'sony wh-',
      'sony wf-',
      'barra de sonido',
      'funda iphone',
      'funda magsafe',
    ],
  },
  {
    category: 'gaming',
    keywords: [
      'ps5',
      'ps4',
      'playstation',
      'xbox',
      'nintendo',
      'switch',
      'steam deck',
      'videojuego',
      'dualsense',
      'mando gaming',
      'amiibo',
      'zelda',
      'mario',
      'fc 25',
      'fc 26',
      'call of duty',
    ],
  },
  {
    category: 'juguetes',
    keywords: [
      'lego',
      'playmobil',
      'funko',
      'hot wheels',
      'barbie',
      'juego de mesa',
      'nerf',
      'peluche',
      'juguete',
      'puzle',
      'puzzle',
      'educa borras',
      'hasbro',
      'mattel',
      'monopoly',
      'pokemon tcg',
    ],
  },
  {
    category: 'belleza',
    keywords: [
      'perfume',
      'colonia',
      'eau de parfum',
      'eau de toilette',
      'oral-b',
      'cepillo electrico',
      'oneblade',
      'afeitadora',
      'depiladora',
      'secador de pelo',
      'plancha de pelo',
      'ghd',
      'loreal',
      "l'oreal",
      'nivea',
      'crema facial',
      'serum',
      'protector solar',
      'champu',
      'cosmetica',
      'maquillaje',
      'braun',
      'gillette',
    ],
  },
  {
    category: 'motor',
    keywords: [
      'dashcam',
      'arrancador de coche',
      'compresor portatil',
      'casco moto',
      'guantes moto',
      'chaqueta moto',
      'aceite motor',
      'limpiaparabrisas',
      'alfombrillas coche',
      'bateria coche',
      'obd2',
      'soporte movil coche',
      'carplay',
      'android auto',
      'michelin',
    ],
  },
  {
    category: 'ropa',
    keywords: [
      'zapatilla',
      'nike',
      'adidas',
      'puma',
      'vans',
      'new balance',
      'skechers',
      'sudadera',
      'chaqueta',
      'abrigo',
      'cazadora',
      'camiseta',
      'polo ',
      'pantalon',
      'vaquero',
      'levis',
      "levi's",
      'calzoncillo',
      'ropa',
      'moda',
      'botas',
      'zapatos',
      'bolso',
      'gafas de sol',
      'geox',
      'timberland',
      'north face',
      'helly hansen',
      'columbia',
      'under armour',
      'reebok',
      'converse',
      'asics',
      'salomon',
      'calzado',
      'zalando',
      'hawkers',
      'ray-ban',
    ],
  },
  {
    category: 'deporte',
    keywords: [
      'bicicleta',
      'running',
      'gimnasio',
      'mancuerna',
      'padel',
      'futbol',
      'polar',
      'decathlon',
      'camping',
      'senderismo',
      'patinete electrico',
      'cinta de correr',
      'proteina',
      'creatina',
      'deporte',
      'fitness',
      'natacion',
      'ciclismo',
    ],
  },
  {
    category: 'bricolaje',
    keywords: [
      'taladro',
      'atornillador',
      'bosch',
      'makita',
      'dewalt',
      'herramienta',
      'sierra',
      'lijadora',
      'hidrolimpiadora',
      'karcher',
      'leroy merlin',
      'bricolaje',
      'soldador',
      'escalera',
      'maletin de herramientas',
      'multiherramienta',
    ],
  },
  {
    category: 'hogar',
    keywords: [
      'freidora',
      'airfryer',
      'aspirador',
      'roomba',
      'roborock',
      'dyson',
      'cafetera',
      'nespresso',
      'delonghi',
      'colchon',
      'almohada',
      'sarten',
      'olla',
      'batidora',
      'microondas',
      'lavadora',
      'frigorifico',
      'calefactor',
      'ventilador',
      'plancha',
      'tostadora',
      'cocina',
      'hogar',
      'edredon',
      'lampara',
      'detergente',
      'ariel',
      'fairy',
      'ikea',
      'robot de cocina',
    ],
  },
  {
    category: 'tech',
    keywords: [
      'portatil',
      'laptop',
      'macbook',
      'ipad',
      'tablet',
      'monitor',
      'televisor',
      'smart tv',
      'oled',
      'qled',
      'ssd',
      'disco duro',
      'tarjeta grafica',
      'rtx',
      'procesador',
      'ryzen',
      'teclado',
      'raton',
      'webcam',
      'router',
      'wifi',
      'cargador',
      'powerbank',
      'camara',
      'gopro',
      'fujifilm',
      'kindle',
      'lenovo',
      'asus',
      'acer',
      'logitech',
      'anker',
      'ugreen',
      'tp-link',
      'pccomponentes',
      'informatica',
      'electronica',
      'tecnologia',
    ],
  },
];

const IGNORED_GROCERY_RE =
  /(?:^|[^a-z0-9])(supermercado|alimentacion|turron(?:es)?|chocolate(?:s)?|galletas?|cervezas?|vinos?|embutidos?|jamon(?:es)?|aceite de oliva|refrescos?)(?:$|[^a-z0-9])/i;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Construye una expresión regular con límites de palabra para evitar falsos positivos
 * por subcadenas (ej. "tabletas" de turrón != "tablet", "armario" != "mario",
 * "cebolla" != "olla", "europa" != "ropa", "comoda" != "moda").
 * Permite plurales habituales en español (-s / -es) salvo cuando la palabra clave
 * acaba en espacio/guion o ya termina en 's' o es "tablet" (donde "tableta" != "tablet").
 */
const COMPILED_CATEGORY_PATTERNS: Array<{
  category: CategoryId;
  patterns: RegExp[];
}> = CATEGORY_KEYWORDS.map((group) => ({
  category: group.category,
  patterns: group.keywords.map((rawKw) => {
    const kw = rawKw.trim();
    const escaped = escapeRegex(kw);
    if (kw.endsWith('-')) {
      return new RegExp(`(?:^|[^a-z0-9])${escaped}`);
    }
    const exactOnly =
      kw === 'tablet' ||
      kw === 'mario' ||
      kw === 'moda' ||
      kw === 'ropa' ||
      kw === 'poco' ||
      kw === 'polo' ||
      kw.endsWith('s');
    const suffix = kw === 'tablet' ? 's?' : exactOnly ? '' : '(?:es|s)?';
    return new RegExp(`(?:^|[^a-z0-9])${escaped}${suffix}(?:$|[^a-z0-9])`);
  }),
}));

function matchCategoryInText(normalizedText: string): CategoryId | null {
  for (const group of COMPILED_CATEGORY_PATTERNS) {
    for (const pattern of group.patterns) {
      if (pattern.test(normalizedText)) {
        return group.category;
      }
    }
  }
  return null;
}

/**
 * Clasifica automáticamente una oferta multitienda (o sub-clasifica una de Amazon)
 * priorizando el título del producto antes que las categorías RSS o el cuerpo del artículo,
 * y descartando productos de supermercado/alimentación.
 */
export function classifySpanishDealCategory(
  title: string,
  rssCategories: string[] = [],
  bodyText = ''
): CategoryId | null {
  const normTitle = normalizeSearchText(title);
  const normRss = normalizeSearchText(rssCategories.join(' '));

  if (IGNORED_GROCERY_RE.test(normTitle) || IGNORED_GROCERY_RE.test(normRss)) {
    return null;
  }

  const fromTitle = matchCategoryInText(normTitle);
  if (fromTitle) return fromTitle;

  if (normRss) {
    const fromRss = matchCategoryInText(normRss);
    if (fromRss) return fromRss;
  }

  if (bodyText) {
    const fromBody = matchCategoryInText(
      normalizeSearchText(bodyText.slice(0, 350))
    );
    if (fromBody) return fromBody;
  }

  return null;
}
