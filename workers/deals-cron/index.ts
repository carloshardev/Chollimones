import { FEED_SOURCES } from '../../src/config/categories.js';
import type { KeywordAlert, UserDoc } from '../../src/config/userTypes.js';
import { findMatchingAlert, matchesUserFilters } from '../../src/services/dealFilter.js';
import {
  getAllDedupIds,
  shouldSendDealWithAllKeys,
  toDealCacheKey,
} from '../../src/services/dealsCache.js';
import { fetchDealsFromSource } from '../../src/services/rssFetcher.js';
import { formatDealMessage, sendMessage } from '../../src/services/telegram.js';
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
const MAX_DEALS_PER_RUN = 5;

async function runFastDealsCheck(env: WorkerEnv): Promise<{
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

  // Consultamos todas las fuentes rápidas en paralelo saltando artículos ya vistos antes de resolver redirecciones
  const results = await Promise.allSettled(
    FAST_SOURCES.map(async (source) => ({
      source,
      deals: await fetchDealsFromSource(source, affiliateTag, 20, {
        bypassMemoryCache: true,
        useConditionalHttp: true,
        knownCache: dealsCache,
        dedupDays,
        maxItems: 8,
        maxRedirectResolves: 2,
      }),
    }))
  );

  const sentCacheEntries: Array<{ id: string; price: number | null }> = [];
  let sentDealsCount = 0;
  const nowMs = Date.now();

  try {
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      if (sentDealsCount >= MAX_DEALS_PER_RUN) break;

      const { deals } = result.value;
      let sentForSource = 0;

      for (const deal of deals) {
        if (sentForSource >= maxPerSourcePerRun) break;
        if (sentDealsCount >= MAX_DEALS_PER_RUN) break;

        if (!shouldSendDealWithAllKeys(dealsCache, deal, dedupDays, nowMs)) {
          continue;
        }

        const recipients: Array<{
          user: UserDoc;
          matchedAlert: KeywordAlert | null;
        }> = [];

        for (const user of activeUsers) {
          const matchedAlert = findMatchingAlert(deal, user.alerts);
          const matchesCat =
            user.categories.includes(deal.category) &&
            matchesUserFilters(deal, user);

          if (matchedAlert || matchesCat) {
            recipients.push({ user, matchedAlert });
          }
        }

        const sendToChannel =
          Boolean(publicChannelId) &&
          deal.discountPercent !== null &&
          deal.discountPercent >= channelMinDiscount;

        if (recipients.length === 0 && !sendToChannel) {
          continue;
        }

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
    `[CF Worker] Revisadas ${FAST_SOURCES.length} fuentes rápidas. Chollos enviados: ${sentDealsCount}`
  );

  return { checkedSources: FAST_SOURCES.length, sentDeals: sentDealsCount };
}

export default {
  async scheduled(
    _controller: unknown,
    env: WorkerEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    ctx.waitUntil(
      runFastDealsCheck(env).catch((error) => {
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
      const stats = await runFastDealsCheck(env);
      return Response.json({ ok: true, ...stats });
    }

    return Response.json({
      ok: true,
      worker: 'chollimones-deals-cron',
      fastSources: FAST_SOURCES.length,
    });
  },
};
