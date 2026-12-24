import { FEED_SOURCES, type FeedSource } from '../../src/config/categories.js';
import { findRecipients } from '../../src/services/dealFilter.js';
import {
  getAllDedupIds,
  shouldSendDealWithAllKeys,
  toDealCacheKey,
} from '../../src/services/dealsCache.js';
import { fetchDealsFromSource, forgetFeedVersion } from '../../src/services/rssFetcher.js';
import {
  formatDealMessage,
  sendMessage,
  type DealMessageData,
} from '../../src/services/telegram.js';
import { FirestoreRestClient } from './firestoreRest.js';

export interface WorkerEnv {
  TELEGRAM_BOT_TOKEN: string;
  FIREBASE_SERVICE_ACCOUNT_JSON: string;
  AMAZON_AFFILIATE_TAG?: string;
  TELEGRAM_PUBLIC_CHANNEL_ID?: string;
  MIN_DISCOUNT_PERCENT?: string;
  DEDUP_DAYS?: string;
  CRON_SECRET?: string;
}

const FAST_SOURCES = FEED_SOURCES.filter((s) => s.type !== 'amazon_rss');
const AMAZON_SOURCES = FEED_SOURCES.filter((s) => s.type === 'amazon_rss');
const MAX_DEALS_PER_RUN = 5;
/** Cloudflare admite 50 peticiones por ejecución en el plan gratuito. */
const MAX_MESSAGES_PER_RUN = 20;
/** Cada 5 minutos se revisa un feed de Amazon; los 9 completan la vuelta en 45 minutos. */
const AMAZON_EVERY_MINUTES = 5;

/**
 * Fuentes que tocan en un minuto dado: un único feed de Amazon cada 5 minutos (espaciados
 * para no provocar HTTP 429) y las fuentes rápidas el resto.
 */
export function sourcesForMinute(timeMs: number): FeedSource[] {
  const minute = Math.floor(timeMs / 60_000);
  if (minute % AMAZON_EVERY_MINUTES !== 0) return FAST_SOURCES;
  const turn = Math.floor(minute / AMAZON_EVERY_MINUTES);
  return [AMAZON_SOURCES[turn % AMAZON_SOURCES.length]];
}

async function runDealsCheck(env: WorkerEnv, sources: FeedSource[]): Promise<{
  checkedSources: number;
  sentDeals: number;
}> {
  const affiliateTag = env.AMAZON_AFFILIATE_TAG;
  const publicChannelId = env.TELEGRAM_PUBLIC_CHANNEL_ID;
  const channelMinDiscount = Number(env.MIN_DISCOUNT_PERCENT ?? 40);
  const dedupDays = Number(env.DEDUP_DAYS ?? 7);
  const maxPerSourcePerRun = 3;

  const firestore = new FirestoreRestClient(env.FIREBASE_SERVICE_ACCOUNT_JSON);

  // 1 lectura para usuarios activos + 1 lectura para el documento único de caché
  const [activeUsers, dealsCache] = await Promise.all([
    firestore.getActiveUsers(),
    firestore.loadDealsCache(),
  ]);

  if (activeUsers.length === 0 && !publicChannelId) {
    return { checkedSources: 0, sentDeals: 0 };
  }

  const isForChannel = (deal: DealMessageData): boolean =>
    Boolean(publicChannelId) &&
    deal.discountPercent !== null &&
    deal.discountPercent >= channelMinDiscount;
  const isWanted = (deal: DealMessageData): boolean =>
    isForChannel(deal) || findRecipients(deal, activeUsers).length > 0;

  // Consultamos las fuentes en paralelo saltando artículos ya vistos antes de resolver redirecciones
  const results = await Promise.allSettled(
    sources.map(async (source) => ({
      source,
      deals: await fetchDealsFromSource(source, affiliateTag, 20, {
        bypassMemoryCache: true,
        useConditionalHttp: true,
        knownCache: dealsCache,
        dedupDays,
        maxItems: 8,
        maxRedirectResolves: 6,
        isWanted,
      }),
    }))
  );

  const sentCacheEntries: Array<{ id: string; price: number | null }> = [];
  let sentDealsCount = 0;
  let sentMessages = 0;
  const nowMs = Date.now();

  try {
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      const { source, deals } = result.value;
      let sentForSource = 0;

      for (const deal of deals) {
        if (!shouldSendDealWithAllKeys(dealsCache, deal, dedupDays, nowMs)) {
          continue;
        }

        const recipients = findRecipients(deal, activeUsers);
        const sendToChannel = isForChannel(deal);

        if (recipients.length === 0 && !sendToChannel) {
          continue;
        }

        // Al llegar al tope, el resto queda para el minuto siguiente: olvidamos la versión del
        // feed porque, si no ha cambiado, la fuente respondería 304 y esos chollos se perderían
        if (
          sentForSource >= maxPerSourcePerRun ||
          sentDealsCount >= MAX_DEALS_PER_RUN ||
          sentMessages >= MAX_MESSAGES_PER_RUN
        ) {
          forgetFeedVersion(source.url);
          break;
        }
        sentMessages += recipients.length + (sendToChannel ? 1 : 0);

        if (sendToChannel && publicChannelId) {
          const payload = formatDealMessage(deal);
          try {
            await sendMessage(
              publicChannelId,
              payload.text,
              payload.reply_markup,
              env.TELEGRAM_BOT_TOKEN
            );
          } catch (error) {
            console.error(
              `[CF Worker] Error enviando al canal ${publicChannelId}:`,
              (error as Error).message
            );
          }
        }

        for (const { user, matchedAlert } of recipients) {
          const payload = formatDealMessage(deal, matchedAlert);
          try {
            await sendMessage(
              user.chatId,
              payload.text,
              payload.reply_markup,
              env.TELEGRAM_BOT_TOKEN
            );
          } catch (error) {
            console.warn(
              `[CF Worker] Error enviando a chat ${user.chatId}:`,
              (error as Error).message
            );
          }
        }

        // Guardamos TODAS las claves del chollo (ID + título + URL RSS) para que nunca se repita
        for (const dedupId of getAllDedupIds(deal)) {
          dealsCache[toDealCacheKey(dedupId)] = {
            p: deal.currentPrice,
            t: nowMs,
          };
          sentCacheEntries.push({ id: dedupId, price: deal.currentPrice });
        }

        sentForSource++;
        sentDealsCount++;
      }
    }
  } finally {
    // Siempre persistimos los chollos ya enviados aunque haya algún error a mitad de ejecución
    if (sentCacheEntries.length > 0) {
      await firestore.saveDealsBatch(sentCacheEntries, dealsCache, dedupDays);
    }
  }

  console.log(
    `[CF Worker] Revisadas ${sources.length} fuentes (${sources.map((s) => s.name).join(', ')}). Chollos enviados: ${sentDealsCount}`
  );

  return { checkedSources: sources.length, sentDeals: sentDealsCount };
}

export default {
  async scheduled(
    controller: { scheduledTime: number },
    env: WorkerEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    ctx.waitUntil(
      runDealsCheck(env, sourcesForMinute(controller.scheduledTime)).catch((error) => {
        console.error('[CF Worker] Error fatal en cron:', error);
      })
    );
  },

  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/run') {
      if (env.CRON_SECRET) {
        const token =
          url.searchParams.get('secret') ??
          request.headers.get('x-cron-secret');
        if (token !== env.CRON_SECRET) {
          return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
        }
      }
      const stats = await runDealsCheck(env, FAST_SOURCES);
      return Response.json({ ok: true, ...stats });
    }

    return Response.json({
      ok: true,
      worker: 'chollimones-deals-cron',
      fastSources: FAST_SOURCES.length,
    });
  },
};
