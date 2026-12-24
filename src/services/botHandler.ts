import {
  CATEGORIES,
  FEED_SOURCES,
  isValidCategory,
} from '../config/categories.js';
import { parseAlertInput } from './dealFilter.js';
import { collectDeals, pickSearchResults } from './dealSearch.js';
import {
  BOT_USERNAME,
  LANDING_URL,
  answerCallbackQuery,
  buildAlertsKeyboard,
  buildCategoryKeyboard,
  buildSettingsKeyboard,
  buildShareBotUrl,
  deleteAlertCallbackData,
  editMessageReplyMarkup,
  editMessageText,
  escapeHtml,
  formatAlertsText,
  formatDealMessage,
  formatSettingsText,
  sendMessage,
  type TelegramUpdate,
} from './telegram.js';
import {
  ALLOWED_DISCOUNTS,
  ALLOWED_MAX_PRICES,
  MAX_ALERTS_PER_USER,
  addUserAlert,
  ensureUser,
  removeUserAlert,
  setUserAwaitingAlert,
  setUserPaused,
  toggleUserCategory,
  updateUserSettings,
  type UserDoc,
} from './users.js';

function buildWelcomeText(user: UserDoc): string {
  const maxPriceLabel =
    user.maxPrice !== null ? `≤ ${user.maxPrice}€` : 'Sin límite';
  return [
    '💰 <b>¡Bienvenido a Chollimones Bot!</b>',
    '',
    'Recibe alertas automáticas de chollos y bajadas reales de precio en Amazon España y tiendas top (PcComponentes, MediaMarkt, Nike, Steam, Epic Games y más).',
    `📌 <b>Filtro actual:</b> ≥ ${user.minDiscount}% · ${user.onlyHistoric ? 'Solo histórico' : 'Todas las tiendas'} · Precio: ${maxPriceLabel}`,
    '',
    'Pulsa <b>⚙️ Ajustes</b> para elegir tu % de descuento, precio máximo o modo histórico, usa <b>/alerta palabra</b> para alertas personalizadas o <b>/buscar</b> para ver chollos ahora mismo.',
    '',
    '<i>En calidad de Afiliado de Amazon, obtengo ingresos por las compras adscritas que cumplen los requisitos aplicables.</i>',
  ].join('\n');
}

/**
 * Actualiza la pantalla del usuario sin propagar errores de Telegram ("message is not
 * modified", "query is too old"...). El cambio ya está guardado: si el webhook devolviera
 * un error, Telegram reenviaría la pulsación y se desharía.
 */
async function updateScreen<A extends unknown[]>(
  action: (...args: A) => Promise<void>,
  ...args: A
): Promise<void> {
  try {
    await action(...args);
  } catch (error) {
    console.warn('[Bot] No se pudo actualizar la pantalla:', (error as Error).message);
  }
}

async function saveAlertAndReply(
  chatId: number,
  rawArgs: string
): Promise<void> {
  const { keyword, maxPrice } = parseAlertInput(rawArgs);
  if (keyword.length < 2) {
    await sendMessage(
      chatId,
      '⚠️ Escribe una marca o palabra clave de al menos 2 letras (ej. <code>airpods</code>, <code>FC 27 a 40 euros</code> o <code>nike 60€</code>).'
    );
    return;
  }

  const { user, limitReached } = await addUserAlert(chatId, keyword, maxPrice);
  if (user.awaitingAlert) {
    await setUserAwaitingAlert(chatId, false);
  }

  if (limitReached) {
    await sendMessage(
      chatId,
      `⚠️ Has alcanzado el máximo de ${MAX_ALERTS_PER_USER} alertas. Borra alguna abajo para añadir otra.`,
      buildAlertsKeyboard(user)
    );
    return;
  }

  const priceLabel = maxPrice !== null ? ` (≤ ${maxPrice} €)` : '';
  const trailingNumber = maxPrice === null ? keyword.match(/^(.+\S)\s+(\d+)$/) : null;
  const priceHint = trailingNumber
    ? `\n💡 Si ${trailingNumber[2]} era el precio máximo, escribe <code>${escapeHtml(trailingNumber[1])} ${trailingNumber[2]}€</code>.`
    : '';
  await sendMessage(
    chatId,
    `✅ Alerta guardada: <b>${escapeHtml(keyword)}</b>${priceLabel}.\nTe avisaré en cuanto aparezca una oferta que coincida.${priceHint}\n\n${formatAlertsText(user)}`,
    buildAlertsKeyboard(user)
  );
}

export async function handleTelegramUpdate(
  update: TelegramUpdate
): Promise<void> {
  if (update.message?.text) {
    const chatId = update.message.chat.id;
    const username = update.message.from?.username;
    const rawText = update.message.text.trim();
    const isCommand = rawText.startsWith('/');

    if (!isCommand) {
      const user = await ensureUser(chatId, username);
      if (user.awaitingAlert) {
        await saveAlertAndReply(chatId, rawText);
      }
      return;
    }

    const command = rawText.split(/\s+/)[0].split('@')[0].toLowerCase();

    if (command === '/start' || command === '/categorias') {
      const user = await ensureUser(chatId, username);
      if (user.awaitingAlert) await setUserAwaitingAlert(chatId, false);
      await sendMessage(
        chatId,
        buildWelcomeText(user),
        buildCategoryKeyboard(user.categories, user.paused, user.alerts.length)
      );
    } else if (command === '/ajustes') {
      const user = await ensureUser(chatId, username);
      if (user.awaitingAlert) await setUserAwaitingAlert(chatId, false);
      await sendMessage(
        chatId,
        formatSettingsText(user),
        buildSettingsKeyboard(user)
      );
    } else if (command === '/alerta') {
      const rawArgs = rawText.replace(/^\/alerta(?:@\S+)?\s*/i, '').trim();
      if (!rawArgs) {
        await setUserAwaitingAlert(chatId, true);
        await sendMessage(
          chatId,
          [
            '✍️ <b>Escribe ahora la marca o palabra clave</b> que quieres seguir.',
            '',
            'Ejemplos:',
            '• <code>airpods</code>',
            '• <code>FC 27 a 40 euros</code> <i>(con precio máximo)</i>',
            '• <code>nike 60€</code>',
          ].join('\n')
        );
        return;
      }

      await saveAlertAndReply(chatId, rawArgs);
    } else if (command === '/alertas' || command === '/marcas') {
      const user = await ensureUser(chatId, username);
      if (user.awaitingAlert) await setUserAwaitingAlert(chatId, false);
      await sendMessage(
        chatId,
        formatAlertsText(user),
        buildAlertsKeyboard(user)
      );
    } else if (command === '/buscar') {
      const user = await ensureUser(chatId, username);
      if (user.categories.length === 0 && user.alerts.length === 0) {
        await sendMessage(
          chatId,
          '⚠️ No tienes ninguna categoría ni alerta activa. Elige al menos una abajo:',
          buildCategoryKeyboard(user.categories, user.paused)
        );
        return;
      }

      const maxPriceStr =
        user.maxPrice !== null ? ` · ≤ ${user.maxPrice}€` : '';
      await sendMessage(
        chatId,
        `🔎 Buscando chollos (≥ ${user.minDiscount}%${maxPriceStr}) en tus categorías y alertas...`
      );

      const affiliateTag = process.env.AMAZON_AFFILIATE_TAG;
      const needsTechFeed =
        user.categories.includes('tech') ||
        user.categories.includes('moviles') ||
        user.categories.includes('relojes');
      const matchingSources =
        user.alerts.length > 0
          ? FEED_SOURCES
          : FEED_SOURCES.filter(
              (s) =>
                s.category === 'auto' ||
                (s.category === 'tech' && needsTechFeed) ||
                user.categories.includes(s.category)
            );

      // Las categorías elegidas primero, por si se agota el tiempo de búsqueda
      const inCategories = (s: (typeof FEED_SOURCES)[number]) =>
        s.category !== 'auto' && user.categories.includes(s.category);
      const orderedSources = [
        ...matchingSources.filter(inCategories),
        ...matchingSources.filter((s) => !inCategories(s)),
      ];
      const deals = await collectDeals(orderedSources, affiliateTag);
      const results = pickSearchResults(deals, user);

      for (const { deal, matchedAlert } of results) {
        const formatted = formatDealMessage(deal, matchedAlert);
        await sendMessage(chatId, formatted.text, formatted.reply_markup);
      }

      if (results.length === 0) {
        await sendMessage(
          chatId,
          `😕 Ahora mismo no hay chollos que cumplan tu filtro (≥ ${user.minDiscount}%${maxPriceStr}). Puedes ajustarlo en /ajustes o esperar al aviso automático.`
        );
      }
    } else if (command === '/pausar') {
      const user = await setUserPaused(chatId, true);
      await sendMessage(
        chatId,
        '⏸️ Alertas pausadas. Pulsa el botón o usa /reanudar cuando quieras volver a recibir chollos.',
        buildCategoryKeyboard(user.categories, user.paused)
      );
    } else if (command === '/reanudar') {
      const user = await setUserPaused(chatId, false);
      await sendMessage(
        chatId,
        '▶️ ¡Alertas reactivadas! Seguirás recibiendo chollos de tus categorías.',
        buildCategoryKeyboard(user.categories, user.paused)
      );
    } else if (command === '/compartir') {
      const whatsappText = encodeURIComponent(
        `🔥 Mira este bot gratis de chollos en Telegram (sin spam, te avisa al minuto de tus marcas y juegos gratis): ${LANDING_URL}`
      );
      await sendMessage(
        chatId,
        [
          '📤 <b>Comparte Chollimones Bot con tus amigos</b>',
          '',
          `🔗 Telegram directo: https://t.me/${BOT_USERNAME}`,
          `🌐 Web: ${LANDING_URL}`,
          '',
          'Pulsa abajo para enviarlo en 1 toque por Telegram o WhatsApp:',
        ].join('\n'),
        {
          inline_keyboard: [
            [{ text: '✈️ Compartir por Telegram', url: buildShareBotUrl() }],
            [
              {
                text: '💬 Compartir por WhatsApp',
                url: `https://wa.me/?text=${whatsappText}`,
              },
            ],
          ],
        }
      );
    } else if (command === '/ayuda' || command === '/help') {
      await sendMessage(
        chatId,
        [
          '📖 <b>Comandos disponibles:</b>',
          '/start - Elegir categorías de chollos',
          '/categorias - Cambiar tus categorías',
          '/ajustes - Configurar % mínimo, histórico y precio máximo',
          '/alerta &lt;palabra&gt; [precio] - Crear alerta por palabra clave',
          '/alertas - Ver o borrar tus alertas',
          '/buscar - Ver chollos activos ahora con tus filtros',
          '/compartir - Invitar a amigos al bot',
          '/pausar - Pausar temporalmente las alertas',
          '/reanudar - Reactivar las alertas',
        ].join('\n')
      );
    }
  } else if (update.callback_query?.data && update.callback_query.message) {
    const { id: callbackId, data, message } = update.callback_query;
    const chatId = message.chat.id;
    const messageId = message.message_id;

    if (data.startsWith('toggle:')) {
      const catId = data.slice('toggle:'.length);
      if (isValidCategory(catId)) {
        const user = await toggleUserCategory(chatId, catId);
        const enabled = user.categories.includes(catId);
        const catLabel = CATEGORIES[catId].label;

        await updateScreen(
          editMessageReplyMarkup,
          chatId,
          messageId,
          buildCategoryKeyboard(user.categories, user.paused, user.alerts.length)
        );
        await updateScreen(
          answerCallbackQuery,
          callbackId,
          enabled ? `Activada: ${catLabel}` : `Desactivada: ${catLabel}`
        );
      }
    } else if (data === 'pause:on' || data === 'pause:off') {
      const paused = data === 'pause:on';
      const user = await setUserPaused(chatId, paused);
      await updateScreen(
        editMessageReplyMarkup,
        chatId,
        messageId,
        buildCategoryKeyboard(user.categories, user.paused, user.alerts.length)
      );
      await updateScreen(
        answerCallbackQuery,
        callbackId,
        paused ? 'Alertas pausadas' : 'Alertas activadas'
      );
    } else if (data === 'menu:settings') {
      const user = await ensureUser(chatId);
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        formatSettingsText(user),
        buildSettingsKeyboard(user)
      );
      await updateScreen(answerCallbackQuery, callbackId);
    } else if (data === 'menu:alerts') {
      const user = await ensureUser(chatId);
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        formatAlertsText(user),
        buildAlertsKeyboard(user)
      );
      await updateScreen(answerCallbackQuery, callbackId);
    } else if (data === 'menu:categories') {
      const user = await ensureUser(chatId);
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        buildWelcomeText(user),
        buildCategoryKeyboard(user.categories, user.paused, user.alerts.length)
      );
      await updateScreen(answerCallbackQuery, callbackId);
    } else if (data === 'alert:prompt') {
      await setUserAwaitingAlert(chatId, true);
      await updateScreen(answerCallbackQuery, callbackId, 'Escribe la marca o palabra');
      await sendMessage(
        chatId,
        [
          '✍️ <b>Escribe ahora la marca o palabra clave</b> que quieres seguir.',
          '',
          'Ejemplos:',
          '• <code>airpods</code>',
          '• <code>nike 60€</code> <i>(solo si cuesta ≤ 60€)</i>',
          '• <code>north face</code>',
        ].join('\n')
      );
    } else if (data.startsWith('brand:')) {
      const brand = data.slice('brand:'.length);
      const current = await ensureUser(chatId);
      const exists = current.alerts.some(
        (a) => a.keyword.toLowerCase() === brand.toLowerCase()
      );
      let user: UserDoc;
      if (exists) {
        user = await removeUserAlert(chatId, brand);
        await updateScreen(answerCallbackQuery, callbackId, `Quitada: ${brand}`);
      } else {
        const res = await addUserAlert(chatId, brand, null);
        user = res.user;
        await updateScreen(
          answerCallbackQuery,
          callbackId,
          res.limitReached
            ? `Máximo ${MAX_ALERTS_PER_USER} alertas`
            : `Añadida marca: ${brand}`
        );
      }
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        formatAlertsText(user),
        buildAlertsKeyboard(user)
      );
    } else if (data.startsWith('set:discount:')) {
      const value = Number.parseInt(data.slice('set:discount:'.length), 10);
      if ((ALLOWED_DISCOUNTS as readonly number[]).includes(value)) {
        const user = await updateUserSettings(chatId, { minDiscount: value });
        await updateScreen(
          editMessageText,
          chatId,
          messageId,
          formatSettingsText(user),
          buildSettingsKeyboard(user)
        );
        await updateScreen(answerCallbackQuery, callbackId, `Descuento mínimo: ≥ ${value}%`);
      }
    } else if (data === 'set:historic:toggle') {
      const current = await ensureUser(chatId);
      const user = await updateUserSettings(chatId, {
        onlyHistoric: !current.onlyHistoric,
      });
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        formatSettingsText(user),
        buildSettingsKeyboard(user)
      );
      await updateScreen(
        answerCallbackQuery,
        callbackId,
        user.onlyHistoric
          ? 'Modo solo histórico activado'
          : 'Modo todos los chollos activado'
      );
    } else if (data.startsWith('set:maxprice:')) {
      const raw = data.slice('set:maxprice:'.length);
      const nextPrice = raw === 'none' ? null : Number.parseInt(raw, 10);
      if (
        (ALLOWED_MAX_PRICES as readonly (number | null)[]).includes(nextPrice)
      ) {
        const user = await updateUserSettings(chatId, { maxPrice: nextPrice });
        await updateScreen(
          editMessageText,
          chatId,
          messageId,
          formatSettingsText(user),
          buildSettingsKeyboard(user)
        );
        await updateScreen(
          answerCallbackQuery,
          callbackId,
          nextPrice === null ? 'Precio: Sin límite' : `Precio máximo: ≤ ${nextPrice}€`
        );
      }
    } else if (data.startsWith('delalert:')) {
      const current = await ensureUser(chatId);
      const keyword =
        current.alerts.find((a) => deleteAlertCallbackData(a.keyword) === data)
          ?.keyword ?? data.slice('delalert:'.length);
      const user = await removeUserAlert(chatId, keyword);
      await updateScreen(
        editMessageText,
        chatId,
        messageId,
        formatAlertsText(user),
        buildAlertsKeyboard(user)
      );
      await updateScreen(answerCallbackQuery, callbackId, `Alerta borrada: ${keyword}`);
    }
  }
}
