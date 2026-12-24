import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEED_SOURCES } from '../src/config/categories.js';
import { rotateSources } from '../src/services/dealRunner.js';
import worker, { sourcesForMinute, type WorkerEnv } from '../workers/deals-cron/index.js';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const env: WorkerEnv = {
  TELEGRAM_BOT_TOKEN: 'test',
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: 'p',
    client_email: 'a@b.c',
    private_key: privateKey,
  }),
};

const json = (body: unknown) => new Response(JSON.stringify(body));
const FAST_MINUTE = 60_000;

let feedXml = '';
let sentTitles: string[] = [];
let resolved: string[] = [];
let storedItems: Record<string, unknown> = {};

/** Simula Firestore, Telegram y Ofertitas (único feed con contenido, con If-Modified-Since). */
async function fakeFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url.includes('oauth2')) return json({ access_token: 't' });
  if (url.includes(':runQuery')) {
    return json([
      {
        document: {
          name: 'x/users/7',
          fields: {
            categories: { arrayValue: { values: [{ stringValue: 'ropa' }] } },
            paused: { booleanValue: false },
            minDiscount: { integerValue: '40' },
          },
        },
      },
    ]);
  }
  if (url.includes('firestore.googleapis.com')) {
    if (init?.method === 'PATCH') {
      const fields = JSON.parse(String(init.body)).fields;
      Object.assign(storedItems, fields.items.mapValue.fields);
      return json({});
    }
    return json({ fields: { items: { mapValue: { fields: storedItems } } } });
  }
  if (url.includes('api.telegram.org')) {
    sentTitles.push(JSON.parse(String(init?.body)).text.split('\n')[0]);
    return json({ ok: true, result: {} });
  }
  if (url === 'https://www.ofertitas.es/feed/') {
    const headers = init?.headers as Record<string, string>;
    if (headers['If-Modified-Since']) return new Response(null, { status: 304 });
    return new Response(feedXml, { headers: { 'last-modified': 'hoy' } });
  }
  if (url.startsWith('https://www.ofertitas.es/')) {
    resolved.push(url);
    const id = url.match(/(\d+)$/)?.[1] ?? '0';
    return new Response(`<h1>x</h1><a href="https://www.amazon.es/dp/B${id.padStart(9, '0')}">`);
  }
  return new Response('[]');
}

const item = (title: string, id: number) =>
  `<item><title>${title}</title><link>https://www.ofertitas.es/oferta-${id}</link></item>`;
const feed = (items: string[]) => `<rss><channel>${items.join('')}</channel></rss>`;

async function runMinute(): Promise<void> {
  let done: Promise<unknown> = Promise.resolve();
  await worker.scheduled({ scheduledTime: FAST_MINUTE }, env, {
    waitUntil: (p) => {
      done = p;
    },
  });
  await done;
}

beforeEach(() => {
  sentTitles = [];
  resolved = [];
  storedItems = {};
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', fakeFetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('turnos de las fuentes', () => {
  it('revisa los 9 feeds de Amazon en 45 minutos, de uno en uno', () => {
    const seen: string[] = [];
    for (let minute = 0; minute < 45; minute++) {
      const amazon = sourcesForMinute(minute * 60_000).filter((s) => s.type === 'amazon_rss');
      expect(amazon.length).toBe(minute % 5 === 0 ? 1 : 0);
      seen.push(...amazon.map((s) => s.url));
    }
    expect(new Set(seen).size).toBe(9);
  });

  it('rota las fuentes sin perder ninguna', () => {
    const rotated = rotateSources(FEED_SOURCES, FEED_SOURCES.length + 2);
    expect(rotated[0]).toBe(FEED_SOURCES[2]);
    expect(new Set(rotated)).toEqual(new Set(FEED_SOURCES));
  });
});

describe('worker', () => {
  it('no gasta peticiones en ofertas que nadie quiere y envía el resto más tarde', async () => {
    feedXml = feed([
      item('Taladro Bosch por 20€ (-50%)', 90),
      item('Freidora Cosori por 20€ (-50%)', 91),
      item('Zapatillas Nike por 30€ (-25%)', 92),
      ...[1, 2, 3, 4, 5].map((n) => item(`Zapatillas Nike modelo ${n} por 30€ (-50%)`, n)),
    ]);

    await runMinute();
    expect(sentTitles).toHaveLength(3);
    await runMinute();
    expect(new Set(sentTitles).size).toBe(5);
    await runMinute();
    expect(sentTitles).toHaveLength(5);
    expect(resolved.some((url) => /9\d$/.test(url))).toBe(false);
  });
});
