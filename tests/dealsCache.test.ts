import { describe, expect, it } from 'vitest';
import {
  getAllDedupIds,
  pruneDealsCache,
  shouldSendDealWithAllKeys,
  shouldSendFromCache,
  toDealCacheKey,
  type DealCacheMap,
} from '../src/services/dealsCache.js';
import { selectSourcesByGroup } from '../src/services/dealRunner.js';
import {
  fromFirestoreValue,
  toFirestoreValue,
} from '../workers/deals-cron/firestoreRest.js';

describe('single-doc deals cache', () => {
  it('sanitiza claves para fieldPaths válidos de Firestore', () => {
    expect(toDealCacheKey('amz:B09Y2MYL5C')).toBe('amz_B09Y2MYL5C');
    expect(toDealCacheKey('rss:a1b2c3d4e5f6a7')).toBe('rss_a1b2c3d4e5f6a7');
    expect(toDealCacheKey('12345-test')).toBe('d_12345_test');
    expect(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(toDealCacheKey('amz:B09Y2MYL5C'))).toBe(
      true
    );
  });

  it('deduplica en memoria y reenvía si caduca o baja >=10%', () => {
    const now = 1_700_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;
    const cache: DealCacheMap = {
      [toDealCacheKey('amz:B09Y2MYL5C')]: { p: 100, t: now - 2 * dayMs },
      [toDealCacheKey('gp:99')]: { p: 0, t: now - 8 * dayMs },
    };

    // Chollo nuevo -> enviar
    expect(shouldSendFromCache(cache, 'amz:NEW1234567', 50, 7, now)).toBe(true);

    // Mismo precio dentro de 7 días -> no enviar
    expect(shouldSendFromCache(cache, 'amz:B09Y2MYL5C', 100, 7, now)).toBe(false);

    // Bajada menor al 10% (95€) -> no enviar
    expect(shouldSendFromCache(cache, 'amz:B09Y2MYL5C', 95, 7, now)).toBe(false);

    // Bajada >= 10% (89€) -> enviar
    expect(shouldSendFromCache(cache, 'amz:B09Y2MYL5C', 89, 7, now)).toBe(true);

    // Caducado (>7 días) -> enviar
    expect(shouldSendFromCache(cache, 'gp:99', 0, 7, now)).toBe(true);
  });

  it('poda entradas caducadas y respeta el límite máximo de entradas', () => {
    const now = 1_700_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;
    const cache: DealCacheMap = {
      old_1: { p: 10, t: now - 10 * dayMs },
      fresh_1: { p: 20, t: now - 3 * dayMs },
      fresh_2: { p: 30, t: now - 1 * dayMs },
      fresh_3: { p: 40, t: now - 2 * dayMs },
    };

    const { pruned, removedCount } = pruneDealsCache(cache, 7, now, 2);
    expect(removedCount).toBe(2); // old_1 (expired) + fresh_1 (oldest over cap)
    expect(Object.keys(pruned).sort()).toEqual(['fresh_2', 'fresh_3']);
  });

  it('bloquea repeticiones en barridos posteriores por ID, título o URL RSS aunque cambie el enlace o precio', () => {
    const now = 1_700_000_000_000;
    const cache: DealCacheMap = {};
    const firstDeal = {
      id: 'rss:11111111111111',
      title: 'Portátil HP 16GB RAM por 449 euros',
      currentPrice: 449,
      sourceItemUrl: 'https://www.compradiccion.com/ofertas/portatil-hp?utm_source=rss',
    };

    expect(shouldSendDealWithAllKeys(cache, firstDeal, 7, now)).toBe(true);
    for (const id of getAllDedupIds(firstDeal)) {
      cache[toDealCacheKey(id)] = { p: firstDeal.currentPrice, t: now };
    }

    // Mismo chollo en el siguiente barrido (incluso si cambia la URL de tienda o el precio parseado)
    expect(
      shouldSendDealWithAllKeys(
        cache,
        {
          id: 'rss:22222222222222',
          title: 'Portátil HP 16GB RAM por 449 euros',
          currentPrice: 399,
          sourceItemUrl: 'https://www.compradiccion.com/ofertas/portatil-hp?utm_source=other',
        },
        7,
        now + 60_000
      )
    ).toBe(false);
  });
});

describe('source grouping & Firestore REST serialization', () => {
  it('separa correctamente fuentes rápidas y fuentes de Amazon', () => {
    const all = selectSourcesByGroup('all');
    const fast = selectSourcesByGroup('fast');
    const amazon = selectSourcesByGroup('amazon');

    expect(fast.length).toBeGreaterThan(0);
    expect(amazon.length).toBeGreaterThan(0);
    expect(fast.every((s) => s.type !== 'amazon_rss')).toBe(true);
    expect(amazon.every((s) => s.type === 'amazon_rss')).toBe(true);
    expect(fast.length + amazon.length).toBe(all.length);
  });

  it('serializa y deserializa valores Firestore REST correctamente', () => {
    const sample = {
      updatedAt: 1700000000000,
      items: {
        amz_B09Y2MYL5C: { p: 49.99, t: 1700000000000 },
        gp_42: { p: null, t: 1700000000123 },
      },
      flags: [true, false, 'tech'],
    };

    const encoded = toFirestoreValue(sample);
    const decoded = fromFirestoreValue(encoded);
    expect(decoded).toEqual(sample);
  });
});
