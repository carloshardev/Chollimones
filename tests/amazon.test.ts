import { describe, expect, it } from 'vitest';
import {
  buildAffiliateUrl,
  extractAmazonUrlsFromText,
  extractAsin,
  parsePriceInfo,
} from '../src/services/amazon.js';
import { classifySpanishDealCategory } from '../src/services/categoryClassifier.js';
import {
  findMatchingAlert,
  matchesKeyword,
  matchesUserFilters,
  parseAlertInput,
} from '../src/services/dealFilter.js';
import {
  extractDirectStoreUrl,
  isEditorialOrNewsTitle,
} from '../src/services/storeLinks.js';
import { formatDealMessage } from '../src/services/telegram.js';

describe('amazon service', () => {
  it('extrae ASIN de distintos formatos de URL', () => {
    expect(extractAsin('https://www.amazon.es/dp/B09Y2MYL5C?ref=xyz')).toBe(
      'B09Y2MYL5C'
    );
    expect(
      extractAsin('https://www.amazon.es/gp/product/b08n5wrwnw/ref=ppx')
    ).toBe('B08N5WRWNW');
    expect(
      extractAsin('https://es.camelcamelcamel.com/product/B0C1234567')
    ).toBe('B0C1234567');
    expect(extractAsin('https://example.com/sin-asin')).toBeNull();
  });

  it('construye enlace limpio con tag de afiliado', () => {
    expect(buildAffiliateUrl('b09y2myl5c', 'chollos-21')).toBe(
      'https://www.amazon.es/dp/B09Y2MYL5C?tag=chollos-21'
    );
    expect(buildAffiliateUrl('B09Y2MYL5C')).toBe(
      'https://www.amazon.es/dp/B09Y2MYL5C'
    );
  });

  it('extrae precios y calcula porcentaje de descuento', () => {
    const info = parsePriceInfo(
      'Auriculares Sony bajada de 200,00 € a 140,00 € en Amazon'
    );
    expect(info.currentPrice).toBe(140);
    expect(info.oldPrice).toBe(200);
    expect(info.discountPercent).toBe(30);
  });

  it('extrae precios exactos del formato CamelCamelCamel ES', () => {
    const info = parsePriceInfo(
      'Apple Funda de Silicona - down 48.28% (28,00€) to 29,99€ from 57,99€'
    );
    expect(info.currentPrice).toBe(29.99);
    expect(info.oldPrice).toBe(57.99);
    expect(info.discountPercent).toBe(48);
  });

  it('extrae porcentaje explícito en feeds de bajadas', () => {
    const info = parsePriceInfo('Zapatillas Nike - down 42% (€49.99)');
    expect(info.currentPrice).toBe(49.99);
    expect(info.discountPercent).toBe(42);
  });

  it('detecta enlaces de Amazon dentro de texto HTML', () => {
    const urls = extractAmazonUrlsFromText(
      'Oferta aquí: <a href="https://amzn.to/3abcXYZ">comprar</a> o en https://www.amazon.es/dp/B09Y2MYL5C'
    );
    expect(urls).toEqual([
      'https://amzn.to/3abcXYZ',
      'https://www.amazon.es/dp/B09Y2MYL5C',
    ]);
  });

  it('prioriza el precio del título en euros y no se confunde con envíos o accesorios del cuerpo', () => {
    const title =
      'Alerta chollo: MediaMarkt tiene portátiles HP baratos con 16 GB de RAM, ideales para trabajar y estudiar, por solo 449 euros';
    const body =
      'Este portátil baja hoy en MediaMarkt con gastos de envío de 8,99 € o funda por 8,99 €. Antes 599 € en tienda oficial.';
    const info = parsePriceInfo(title, body);
    expect(info.currentPrice).toBe(449);
    expect(info.oldPrice).toBe(599);
    expect(info.discountPercent).toBe(25);

    const infoNoOld = parsePriceInfo(
      title,
      'Disponible hoy con envío por 8,99 € y ratón desde 8,99 €.'
    );
    expect(infoNoOld.currentPrice).toBe(449);
    expect(infoNoOld.oldPrice).toBeNull();
    expect(infoNoOld.discountPercent).toBeNull();
  });

  it('prioriza el título al clasificar para que menciones de PS5 en el cuerpo no secuestren un portátil', () => {
    const title =
      'Alerta chollo: MediaMarkt tiene portátiles HP baratos con 16 GB de RAM, ideales para trabajar y estudiar, por solo 449 euros';
    const body = 'También puedes ver ofertas de PS5 y Nintendo Switch en nuestra web.';
    expect(classifySpanishDealCategory(title, [], body)).toBe('tech');
  });

  it('interpreta ahorro en euros, descuentos tipo "40% menos" y ?asin= dentro de HTML', () => {
    const savingsInfo = parsePriceInfo(
      'Las 50 cápsulas L\'OR Espresso están en Amazon a 21,40€, con 9,18€ de ahorro'
    );
    expect(savingsInfo.currentPrice).toBe(21.4);
    expect(savingsInfo.oldPrice).toBe(30.58);
    expect(savingsInfo.discountPercent).toBe(30);

    const lessInfo = parsePriceInfo(
      'Pack de 4 sillas de comedor a 88,49€ en Amazon, un 40% menos'
    );
    expect(lessInfo.currentPrice).toBe(88.49);
    expect(lessInfo.discountPercent).toBe(40);

    expect(
      extractAsin('<a href="https://www.ofertitas.es/tienda/?asin=B09MWQDW3R" class="x">')
    ).toBe('B09MWQDW3R');
  });
});

describe('telegram formatting', () => {
  it('formatea el mensaje con HTML seguro y botón de afiliado', () => {
    const msg = formatDealMessage({
      id: 'amz:B09Y2MYL5C',
      asin: 'B09Y2MYL5C',
      title: 'Auriculares <Pro> & Sound',
      category: 'tech',
      storeName: 'Amazon.es',
      url: 'https://www.amazon.es/dp/B09Y2MYL5C?tag=test-21',
      currentPrice: 199.99,
      oldPrice: 299.99,
      discountPercent: 33,
      sourceName: 'CamelCamelCamel ES',
      isPriceDropSource: true,
      isAffiliate: true,
    });

    expect(msg.text).toContain('Auriculares &lt;Pro&gt; &amp; Sound');
    expect(msg.text).toContain('199,99 €');
    expect(msg.text).toContain('-33%');
    expect(msg.text).toContain('Amazon.es');
    expect(msg.reply_markup.inline_keyboard[0][0].url).toBe(
      'https://www.amazon.es/dp/B09Y2MYL5C?tag=test-21'
    );
  });

  it('formatea correctamente juegos 100% gratis', () => {
    const msg = formatDealMessage({
      id: 'gp:123',
      title: 'Juego Gratis Épico',
      category: 'gratis',
      storeName: 'Epic Games',
      url: 'https://www.gamerpower.com/open/test',
      currentPrice: 0,
      oldPrice: 29.99,
      discountPercent: 100,
      sourceName: 'GamerPower',
      isPriceDropSource: true,
      isAffiliate: false,
    });

    expect(msg.text).toContain('GRATIS');
    expect(msg.text).toContain('Epic Games');
    expect(msg.reply_markup.inline_keyboard[0][0].text).toContain('GRATIS');
  });
});

describe('user deal filters', () => {
  const sampleDeal = {
    id: 'amz:B09Y2MYL5C',
    asin: 'B09Y2MYL5C',
    title: 'Producto prueba',
    category: 'tech' as const,
    storeName: 'Amazon.es',
    url: 'https://www.amazon.es/dp/B09Y2MYL5C',
    currentPrice: 85,
    oldPrice: 150,
    discountPercent: 43,
    sourceName: 'CamelCamelCamel ES',
    isPriceDropSource: true,
    isAffiliate: true,
  };

  it('filtra correctamente por descuento mínimo, precio máximo y modo histórico', () => {
    expect(
      matchesUserFilters(sampleDeal, {
        minDiscount: 40,
        onlyHistoric: true,
        maxPrice: 100,
      })
    ).toBe(true);

    expect(
      matchesUserFilters(sampleDeal, {
        minDiscount: 50,
        onlyHistoric: true,
        maxPrice: null,
      })
    ).toBe(false);

    expect(
      matchesUserFilters(sampleDeal, {
        minDiscount: 30,
        onlyHistoric: true,
        maxPrice: 30,
      })
    ).toBe(false);

    expect(
      matchesUserFilters(
        { ...sampleDeal, isPriceDropSource: false },
        { minDiscount: 30, onlyHistoric: true, maxPrice: null }
      )
    ).toBe(false);
  });

  it('detecta alertas por palabra clave ignorando acentos y respetando precio máximo', () => {
    const deal = {
      ...sampleDeal,
      title: 'Auriculares inalámbricos Sony WH-1000XM5',
      currentPrice: 199,
    };

    expect(
      findMatchingAlert(deal, [{ keyword: 'inalambricos', maxPrice: null }])
    ).toEqual({ keyword: 'inalambricos', maxPrice: null });

    expect(
      findMatchingAlert(deal, [{ keyword: 'sony', maxPrice: 150 }])
    ).toBeNull();

    expect(
      findMatchingAlert(deal, [{ keyword: 'sony', maxPrice: 220 }])
    ).toEqual({ keyword: 'sony', maxPrice: 220 });
  });

  it('autoclasifica ofertas multitienda en su categoría temática', () => {
    expect(
      classifySpanishDealCategory('Zapatillas Nike Air Max en oferta en Zalando')
    ).toBe('ropa');
    expect(
      classifySpanishDealCategory('Monitor Samsung OLED 27" en PcComponentes')
    ).toBe('tech');
    expect(
      classifySpanishDealCategory('Freidora de aire Cosori 5.5L en MediaMarkt')
    ).toBe('hogar');
    expect(
      classifySpanishDealCategory('Taladro percutor Bosch en Leroy Merlin')
    ).toBe('bricolaje');
    expect(
      classifySpanishDealCategory('Reloj Casio G-Shock resistente al agua')
    ).toBe('relojes');
    expect(
      classifySpanishDealCategory('Apple AirPods Pro 2 en oferta')
    ).toBe('moviles');
    expect(
      classifySpanishDealCategory('Perfume Calvin Klein Eau de Toilette 200ml')
    ).toBe('belleza');
    expect(
      classifySpanishDealCategory('Set LEGO Star Wars Halcón Milenario')
    ).toBe('juguetes');
    expect(
      classifySpanishDealCategory('Arrancador de coche portátil 2000A')
    ).toBe('motor');
    // Falsos positivos por subcadena y alimentación
    expect(
      classifySpanishDealCategory('x3 Tabletas de turrón Suchard de 230 g por sólo 4,99€')
    ).toBeNull();
    expect(
      classifySpanishDealCategory('Armario ropero de 3 puertas en oferta')
    ).toBeNull();
    expect(
      classifySpanishDealCategory('Tablet Lenovo Tab M11 128GB')
    ).toBe('tech');
    expect(
      matchesUserFilters(
        { ...sampleDeal, discountPercent: null, isPriceDropSource: false },
        { minDiscount: 20, onlyHistoric: false, maxPrice: null }
      )
    ).toBe(false);
  });

  it('extrae enlaces directos de tienda y descarta noticias o blogs', () => {
    expect(
      extractDirectStoreUrl(
        'Mira la oferta en <a href="https://www.pccomponentes.com/monitor-oled">PcComponentes</a>'
      )
    ).toEqual({
      url: 'https://www.pccomponentes.com/monitor-oled',
      storeName: 'PcComponentes',
    });

    expect(
      extractDirectStoreUrl(
        'Lee nuestra noticia en https://www.compradiccion.com/tecnologia/guia-moviles'
      )
    ).toBeNull();

    expect(isEditorialOrNewsTitle('Los 5 mejores móviles de 2026')).toBe(true);
    expect(isEditorialOrNewsTitle('Monitor Samsung OLED 27" a mínimo')).toBe(false);
  });

  it('parsea alertas con números en el modelo y precios en lenguaje natural', () => {
    expect(parseAlertInput('FC 27')).toEqual({ keyword: 'FC 27', maxPrice: null });
    expect(parseAlertInput('iPhone 16')).toEqual({
      keyword: 'iPhone 16',
      maxPrice: null,
    });
    expect(parseAlertInput('FC 27 a 40 euros')).toEqual({
      keyword: 'FC 27',
      maxPrice: 40,
    });
    expect(parseAlertInput('nike 60€')).toEqual({
      keyword: 'nike',
      maxPrice: 60,
    });
    expect(parseAlertInput('AirPods Max 450€')).toEqual({
      keyword: 'AirPods Max',
      maxPrice: 450,
    });
    expect(parseAlertInput('monitor menos de 200')).toEqual({
      keyword: 'monitor',
      maxPrice: 200,
    });
  });

  it('busca las palabras de la alerta completas y en cualquier orden', () => {
    expect(matchesKeyword('Zapatillas running Nike Pegasus', 'zapatillas nike')).toBe(true);
    expect(matchesKeyword('Zumo Pineapple tropical', 'apple')).toBe(false);
    expect(matchesKeyword('Auriculares Sony WH-1000XM5', 'auricular sony')).toBe(true);
    expect(matchesKeyword('EA Sports FC 27 PS5', 'fc 27')).toBe(true);
    expect(matchesKeyword('Apple iPhone 16 128 GB', 'iphone 16')).toBe(true);
    expect(matchesKeyword('Funda iPhone 13 con 16 colores', 'iphone 16')).toBe(false);
  });

  it('no confunde lo que baja un producto con su precio', () => {
    expect(
      parsePriceInfo(
        'Vichy Minéral 89 de 50 ml a 12,10€ en Amazon, 10,83€ por debajo de los 22,93€ anteriores'
      )
    ).toEqual({ currentPrice: 12.1, oldPrice: 22.93, discountPercent: 47 });
    expect(
      parsePriceInfo(
        'La masilla Sader blanca, 1,5 kg, por 5,58€ en Amazon, 3,79€ más barata que antes'
      ).currentPrice
    ).toBe(5.58);
  });
});
