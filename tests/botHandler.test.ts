import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedSource } from '../src/config/categories.js';

interface TelegramCall {
  method: string;
  body: { text?: string; reply_markup?: { inline_keyboard: Array<Array<{ callback_data?: string }>> } };
}

const calls: TelegramCall[] = [];
let telegramErrors: Record<string, string> = {};
let feedDelayMs = 0;

let handler: typeof import('../src/services/botHandler.js');
let users: typeof import('../src/services/users.js');
let search: typeof import('../src/services/dealSearch.js');

let chatId = 1000;

function press(data: string) {
  return handler.handleTelegramUpdate({
    update_id: 1,
    callback_query: { id: 'cb', data, message: { message_id: 1, chat: { id: chatId } } },
  });
}

function write(text: string) {
  return handler.handleTelegramUpdate({
    update_id: 1,
    message: { chat: { id: chatId }, text },
  });
}

beforeAll(async () => {
  // La base de datos local se resuelve desde cwd al importar el módulo
  const dir = mkdtempSync(join(tmpdir(), 'chollimones-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.stubEnv('STORAGE_MODE', 'local');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
  handler = await import('../src/services/botHandler.js');
  users = await import('../src/services/users.js');
  search = await import('../src/services/dealSearch.js');
});

beforeEach(() => {
  chatId++;
  calls.length = 0;
  telegramErrors = {};
  feedDelayMs = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://api.telegram.org/')) {
      const method = url.split('/').pop() ?? '';
      calls.push({ method, body: JSON.parse(String(init?.body)) });
      const description = telegramErrors[method];
      return description
        ? new Response(JSON.stringify({ ok: false, description }), { status: 400 })
        : new Response(JSON.stringify({ ok: true, result: {} }));
    }
    await new Promise((r) => setTimeout(r, url.includes('lenta') ? feedDelayMs : 0));
    const id = url.includes('lenta') ? 'B000000001' : 'B000000002';
    return new Response(
      `<rss><channel><item><title>Zapatillas Nike por 30€ (-50%)</title><link>https://www.amazon.es/dp/${id}</link></item></channel></rss>`
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('botones', () => {
  it.each(['answerCallbackQuery', 'editMessageReplyMarkup'])(
    'guarda la categoría sin pedir reintento si falla %s',
    async (method) => {
      telegramErrors = { [method]: 'Bad Request' };
      await expect(press('toggle:hogar')).resolves.toBeUndefined();
      expect((await users.ensureUser(chatId)).categories).toContain('hogar');
    }
  );

  it('responde a la pulsación aunque el mensaje no cambie', async () => {
    telegramErrors = { editMessageText: 'Bad Request: message is not modified' };
    await press('set:discount:40');
    expect(calls.map((c) => c.method)).toContain('answerCallbackQuery');
  });

  it('borra alertas largas con botones de 64 bytes como máximo', async () => {
    await write(`/alerta ${'ñandú '.repeat(15).trim()}`);
    const buttons = calls.at(-1)?.body.reply_markup?.inline_keyboard.flat() ?? [];
    const data = buttons.find((b) => b.callback_data?.startsWith('delalert:'))?.callback_data;
    expect(data).toBeDefined();
    expect(Buffer.byteLength(data!)).toBeLessThanOrEqual(64);
    await press(data!);
    expect((await users.ensureUser(chatId)).alerts).toEqual([]);
  });
});

describe('mensajes', () => {
  it('escapa el HTML de las alertas y de la ayuda', async () => {
    await write('/alerta <b');
    expect(calls.at(-1)?.body.text).toContain('&lt;b');
    await write('/ayuda');
    expect(calls.at(-1)?.body.text).not.toContain('<palabra>');
  });

  it('avisa si un número suelto puede ser un precio', async () => {
    await write('/alerta nike 60');
    expect(calls.at(-1)?.body.text).toContain('nike 60€');
  });
});

describe('búsqueda', () => {
  const source = (name: string): FeedSource => ({
    name,
    url: `https://${name}.example/feed`,
    category: 'auto',
    type: 'multistore_rss',
  });

  it('devuelve lo encontrado cuando una fuente agota el tiempo', async () => {
    feedDelayMs = 1000;
    const start = Date.now();
    const deals = await search.collectDeals([source('lenta'), source('rapida')], undefined, 150);
    expect(Date.now() - start).toBeLessThan(800);
    expect(deals.map((d) => d.asin)).toEqual(['B000000002']);
  });
});
