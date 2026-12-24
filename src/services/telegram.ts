import {
  CATEGORIES,
  CATEGORY_LIST,
  type CategoryId,
} from '../config/categories.js';
import {
  ALLOWED_DISCOUNTS,
  ALLOWED_MAX_PRICES,
  type KeywordAlert,
  type UserDoc,
} from '../config/userTypes.js';

export interface DealMessageData {
  id: string;
  asin?: string;
  title: string;
  category: CategoryId;
  storeName: string;
  url: string;
  currentPrice: number | null;
  oldPrice: number | null;
  discountPercent: number | null;
  sourceName: string;
  sourceItemUrl?: string;
  isPriceDropSource?: boolean;
  isAffiliate?: boolean;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

function getBotToken(explicitToken?: string): string {
  const token =
    explicitToken ??
    (typeof process !== 'undefined' ? process.env.TELEGRAM_BOT_TOKEN : undefined);
  if (!token) {
    throw new Error('Falta TELEGRAM_BOT_TOKEN en las variables de entorno.');
  }
  return token;
}

async function telegramRequest<T = unknown>(
  method: string,
  payload: Record<string, unknown>,
  botToken?: string
): Promise<T> {
  const url = `https://api.telegram.org/bot${getBotToken(botToken)}/${method}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await response.json()) as {
    ok: boolean;
    result?: T;
    description?: string;
  };

  if (!response.ok || !data.ok) {
    throw new Error(
      `Error Telegram API (${method}): ${data.description ?? response.statusText}`
    );
  }

  return data.result as T;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const POPULAR_BRANDS = [
  'Nike',
  'Adidas',
  'Apple',
  'Sony',
  'Samsung',
  'LEGO',
] as const;

export const BOT_USERNAME = 'chollimones_bot';
export const LANDING_URL = 'https://chollimones.vercel.app/';

export function buildShareBotUrl(): string {
  const botUrl = `https://t.me/${BOT_USERNAME}`;
  const shareText =
    '🔥 Prueba Chollimones Bot (100% gratis): te avisa al minuto en Telegram cuando bajan de precio tus marcas favoritas, chollos de Amazon/PcComponentes/MediaMarkt y juegos gratis, sin spam.';
  return `https://t.me/share/url?url=${encodeURIComponent(botUrl)}&text=${encodeURIComponent(shareText)}`;
}

export function buildCategoryKeyboard(
  selected: CategoryId[],
  paused: boolean,
  alertsCount = 0
): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = [];

  for (let i = 0; i < CATEGORY_LIST.length; i += 2) {
    const slice = CATEGORY_LIST.slice(i, i + 2);
    rows.push(
      slice.map((cat) => {
        const active = selected.includes(cat.id);
        return {
          text: `${active ? '✅' : '⬜'} ${cat.emoji} ${cat.label}`,
          callback_data: `toggle:${cat.id}`,
        };
      })
    );
  }

  const alertsLabel =
    alertsCount > 0
      ? `🎯 Marcas y palabras (${alertsCount})`
      : '🎯 Marcas y palabras clave';

  rows.push([
    {
      text: alertsLabel,
      callback_data: 'menu:alerts',
    },
  ]);

  rows.push([
    {
      text: '⚙️ Ajustes (%, histórico, precio)',
      callback_data: 'menu:settings',
    },
  ]);

  rows.push([
    {
      text: paused ? '▶️ Reanudar alertas' : '⏸️ Pausar alertas',
      callback_data: paused ? 'pause:off' : 'pause:on',
    },
    {
      text: '📤 Compartir bot',
      url: buildShareBotUrl(),
    },
  ]);

  return {
    inline_keyboard: rows,
  };
}

export function formatSettingsText(user: UserDoc): string {
  const maxPriceLabel =
    user.maxPrice !== null ? `≤ ${user.maxPrice} €` : 'Sin límite';
  const historicLabel = user.onlyHistoric
    ? 'Sí (solo bajadas fuertes verificadas sobre histórico)'
    : 'No (incluir cualquier oferta que cumpla tu %)';

  return [
    '⚙️ <b>Tus ajustes de chollos</b>',
    '',
    `📉 <b>Descuento mínimo:</b> ≥ ${user.minDiscount}%`,
    `📊 <b>Solo histórico de precios:</b> ${historicLabel}`,
    `💶 <b>Precio máximo:</b> ${maxPriceLabel}`,
    '',
    'Pulsa los botones de abajo para personalizar tus alertas:',
  ].join('\n');
}

export function buildSettingsKeyboard(user: UserDoc): InlineKeyboardMarkup {
  const discountRow: InlineKeyboardButton[] = ALLOWED_DISCOUNTS.map((pct) => ({
    text: user.minDiscount === pct ? `✅ ${pct}%` : `${pct}%`,
    callback_data: `set:discount:${pct}`,
  }));

  const historicRow: InlineKeyboardButton[] = [
    {
      text: user.onlyHistoric
        ? '✅ 📊 Solo bajadas sobre histórico'
        : '⬜ 📊 Solo bajadas sobre histórico',
      callback_data: 'set:historic:toggle',
    },
  ];

  const priceRow: InlineKeyboardButton[] = ALLOWED_MAX_PRICES.map((limit) => {
    const active = user.maxPrice === limit;
    const label = limit === null ? 'Sin límite' : `≤${limit}€`;
    return {
      text: active ? `✅ ${label}` : label,
      callback_data: `set:maxprice:${limit === null ? 'none' : limit}`,
    };
  });

  const backRow: InlineKeyboardButton[] = [
    { text: '⬅️ Volver a categorías', callback_data: 'menu:categories' },
  ];

  return {
    inline_keyboard: [discountRow, historicRow, priceRow, backRow],
  };
}

export function formatAlertsText(user: UserDoc): string {
  const header = '🎯 <b>Marcas y palabras clave</b>\n';

  if (user.alerts.length === 0) {
    return [
      header,
      'Activa marcas rápidas abajo o pulsa <b>➕ Escribir otra marca/palabra</b> para seguir cualquier producto (ej: <code>airpods</code>, <code>nike 60€</code>, <code>ps5</code>).',
      '',
      '<i>Te avisaremos en cuanto aparezca una oferta que coincida, aunque no tengas esa categoría activada.</i>',
    ].join('\n');
  }

  const list = user.alerts
    .map((a) => {
      const priceStr = a.maxPrice !== null ? ` (≤ ${a.maxPrice} €)` : '';
      return `• <b>${escapeHtml(a.keyword)}</b>${priceStr}`;
    })
    .join('\n');

  return [
    header,
    '<b>Tus alertas activas:</b>',
    list,
    '',
    'Pulsa una alerta con ❌ para borrarla, activa una marca rápida o pulsa <b>➕ Escribir otra marca/palabra</b>.',
  ].join('\n');
}

/**
 * Datos del botón de borrar alerta, recortados a los 64 bytes que admite Telegram.
 */
export function deleteAlertCallbackData(keyword: string): string {
  const encoder = new TextEncoder();
  let data = 'delalert:';
  for (const char of keyword) {
    if (encoder.encode(data + char).length > 64) break;
    data += char;
  }
  return data;
}

export function buildAlertsKeyboard(user: UserDoc): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = [];

  // Botones de marcas rápidas (3 por fila)
  const activeSet = new Set(user.alerts.map((a) => a.keyword.toLowerCase()));
  for (let i = 0; i < POPULAR_BRANDS.length; i += 3) {
    rows.push(
      POPULAR_BRANDS.slice(i, i + 3).map((brand) => {
        const lower = brand.toLowerCase();
        const isActive = activeSet.has(lower);
        return {
          text: isActive ? `✅ ${brand}` : `➕ ${brand}`,
          callback_data: `brand:${lower}`,
        };
      })
    );
  }

  // Botón para escribir cualquier marca o palabra libre
  rows.push([
    {
      text: '➕ Escribir otra marca o palabra',
      callback_data: 'alert:prompt',
    },
  ]);

  // Botones para borrar alertas personalizadas (que no sean marcas rápidas o tengan precio)
  const popularLower = new Set<string>(POPULAR_BRANDS.map((b) => b.toLowerCase()));
  const customAlerts = user.alerts.filter(
    (a) => !popularLower.has(a.keyword.toLowerCase()) || a.maxPrice !== null
  );
  for (const a of customAlerts) {
    const priceStr = a.maxPrice !== null ? ` ≤${a.maxPrice}€` : '';
    rows.push([
      {
        text: `❌ ${a.keyword}${priceStr}`,
        callback_data: deleteAlertCallbackData(a.keyword),
      },
    ]);
  }

  rows.push([{ text: '⬅️ Volver a categorías', callback_data: 'menu:categories' }]);

  return { inline_keyboard: rows };
}

export function formatDealMessage(
  deal: DealMessageData,
  matchedAlert?: KeywordAlert | null
): {
  text: string;
  reply_markup: InlineKeyboardMarkup;
} {
  const cat = CATEGORIES[deal.category];
  const lines: string[] = [];

  if (matchedAlert) {
    lines.push(
      `🎯 <b>¡Coincide con tu alerta "${escapeHtml(matchedAlert.keyword)}"!</b>`
    );
  }

  lines.push(`🔥 <b>${escapeHtml(deal.title)}</b>`, '');

  if (deal.currentPrice === 0) {
    const oldStr =
      deal.oldPrice !== null
        ? ` <s>${deal.oldPrice.toFixed(2).replace('.', ',')} €</s>`
        : '';
    lines.push(`🎁 <b>GRATIS</b>${oldStr} <b>(-100%)</b>`);
  } else if (deal.currentPrice !== null) {
    const currentStr = `${deal.currentPrice.toFixed(2).replace('.', ',')} €`;
    const oldStr =
      deal.oldPrice !== null
        ? ` <s>${deal.oldPrice.toFixed(2).replace('.', ',')} €</s>`
        : '';
    const discountStr =
      deal.discountPercent !== null ? ` <b>(-${deal.discountPercent}%)</b>` : '';
    lines.push(`💰 <b>${currentStr}</b>${oldStr}${discountStr}`);
  } else if (deal.discountPercent !== null) {
    lines.push(`📉 Descuento detectado: <b>-${deal.discountPercent}%</b>`);
  }

  if (deal.isPriceDropSource && deal.currentPrice !== 0) {
    lines.push('📊 <i>Bajada fuerte detectada en histórico de precios</i>');
  }

  lines.push(`🏪 <b>Tienda:</b> ${escapeHtml(deal.storeName)}`);
  lines.push(`🏷️ ${cat.emoji} ${cat.hashtag}`);
  lines.push('');
  lines.push(
    deal.isAffiliate
      ? '<i>Precio sujeto a cambios en Amazon. Enlace de afiliado.</i>'
      : '<i>Precio y disponibilidad sujetos a cambios en la tienda.</i>'
  );

  const buttonText =
    deal.currentPrice === 0
      ? `🎁 Conseguir GRATIS (${deal.storeName})`
      : deal.isAffiliate
        ? '🛒 Ver chollo en Amazon'
        : `🛒 Ver oferta en ${deal.storeName}`;

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [[{ text: buttonText, url: deal.url }]],
    },
  };
}

export async function sendMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
  botToken?: string
): Promise<void> {
  await telegramRequest(
    'sendMessage',
    {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: false,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    },
    botToken
  );
}

export async function editMessageReplyMarkup(
  chatId: number | string,
  messageId: number,
  replyMarkup: InlineKeyboardMarkup
): Promise<void> {
  await telegramRequest('editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: replyMarkup,
  });
}

export async function editMessageText(
  chatId: number | string,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<void> {
  await telegramRequest('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  await telegramRequest('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function setWebhook(
  webhookUrl: string,
  secretToken?: string
): Promise<void> {
  await telegramRequest('setWebhook', {
    url: webhookUrl,
    ...(secretToken ? { secret_token: secretToken } : {}),
  });
}

export async function deleteWebhook(): Promise<void> {
  await telegramRequest('deleteWebhook', { drop_pending_updates: false });
}

export async function setMyCommands(
  commands: Array<{ command: string; description: string }>
): Promise<void> {
  await telegramRequest('setMyCommands', { commands });
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    from?: { username?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: {
      message_id: number;
      chat: { id: number };
    };
  };
}

export async function getUpdates(
  offset?: number,
  timeout = 25
): Promise<TelegramUpdate[]> {
  return telegramRequest<TelegramUpdate[]>('getUpdates', {
    ...(offset !== undefined ? { offset } : {}),
    timeout,
    allowed_updates: ['message', 'callback_query'],
  });
}
