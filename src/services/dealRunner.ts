import { FEED_SOURCES, type FeedSource } from '../config/categories.js';
import type { KeywordAlert, UserDoc } from '../config/userTypes.js';
import { findMatchingAlert, matchesUserFilters } from './dealFilter.js';
import {
  getAllDedupIds,
  shouldSendDealWithAllKeys,
  toDealCacheKey,
} from './dealsCache.js';
import {
  loadDealsCache,
  saveDealsBatch,
  type DealSentInput,
} from './dealsStore.js';
import { fetchDealsFromSource } from './rssFetcher.js';
import {
  formatDealMessage,
  sendMessage,
  type DealMessageData,
} from './telegram.js';
import { getAllActiveUsers } from './users.js';

export type SourceGroup = 'all' | 'fast' | 'amazon';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function selectSourcesByGroup(group: SourceGroup): FeedSource[] {
  if (group === 'fast') {
    return FEED_SOURCES.filter((s) => s.type !== 'amazon_rss');
  }
  if (group === 'amazon') {
    return FEED_SOURCES.filter((s) => s.type === 'amazon_rss');
  }
  return FEED_SOURCES;
}

function hasInterestedUsersForSource(
  source: FeedSource,
  activeUsers: UserDoc[],
  publicChannelId?: string
): boolean {
  if (publicChannelId) return true;
  if (source.category === 'auto') return true;
  const category = source.category;
  return activeUsers.some(
    (u) =>
      (category === 'tech' &&
        (u.categories.includes('tech') ||
          u.categories.includes('moviles') ||
          u.categories.includes('relojes'))) ||
      u.categories.includes(category) ||
      u.alerts.length > 0
  );
}

export async function runDealsCheck(
  explicitGroup?: SourceGroup
): Promise<number> {
  const affiliateTag = process.env.AMAZON_AFFILIATE_TAG;
  const publicChannelId = process.env.TELEGRAM_PUBLIC_CHANNEL_ID;
  const channelMinDiscount = Number(process.env.MIN_DISCOUNT_PERCENT ?? 40);
  const dedupDays = Number(process.env.DEDUP_DAYS ?? 7);
  const maxPerCategoryPerRun = 3;

  const envGroup = process.env.SOURCE_GROUP as SourceGroup | undefined;
  const sourceGroup: SourceGroup =
    explicitGroup ??
    (envGroup === 'fast' || envGroup === 'amazon' ? envGroup : 'all');

  const activeUsers = await getAllActiveUsers();
  if (activeUsers.length === 0 && !publicChannelId) {
    return 0;
  }

  // 1 sola lectura de Firestore para todo el historial de chollos enviados
  const dealsCache = await loadDealsCache();
  const targetSources = selectSourcesByGroup(sourceGroup).filter((source) =>
    hasInterestedUsersForSource(source, activeUsers, publicChannelId)
  );

  if (targetSources.length === 0) {
    return 0;
  }

  console.log(
    `[Worker] Buscando chollos (${sourceGroup}: ${targetSources.length} fuentes) para ${activeUsers.length} usuarios activos...`
  );

  const fastSources = targetSources.filter((s) => s.type !== 'amazon_rss');
  const amazonSources = targetSources.filter((s) => s.type === 'amazon_rss');

  const fetchedBySource: Array<{ source: FeedSource; deals: DealMessageData[] }> =
    [];

  // Fuentes rápidas en paralelo (Blogdechollos, Ofertitas, Compradicción, CheapShark, GamerPower)
  if (fastSources.length > 0) {
    const results = await Promise.allSettled(
      fastSources.map(async (source) => ({
        source,
        deals: await fetchDealsFromSource(source, affiliateTag, 20, {
          bypassMemoryCache: true,
          useConditionalHttp: true,
          knownCache: dealsCache,
          dedupDays,
        }),
      }))
    );

    for (const result of results) {
      if (result.status === 'fulfilled') {
        fetchedBySource.push(result.value);
      }
    }
  }

  // Fuentes de Amazon (CamelCamelCamel) con pausa cortés para evitar rate-limit
  for (let i = 0; i < amazonSources.length; i++) {
    const source = amazonSources[i];
    const deals = await fetchDealsFromSource(source, affiliateTag, 20, {
      bypassMemoryCache: true,
      useConditionalHttp: true,
      knownCache: dealsCache,
      dedupDays,
    });
    fetchedBySource.push({ source, deals });
    if (i < amazonSources.length - 1) {
      await sleep(1000);
    }
  }

  const sentBatch: DealSentInput[] = [];
  let sentDealsCount = 0;
  const nowMs = Date.now();

  try {
    for (const { deals } of fetchedBySource) {
      let sentForSource = 0;

      for (const deal of deals) {
        if (sentForSource >= maxPerCategoryPerRun) break;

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
          const channelPayload = formatDealMessage(deal);
          try {
            await sendMessage(
              publicChannelId,
              channelPayload.text,
              channelPayload.reply_markup
            );
            await sleep(100);
          } catch (error) {
            console.error(
              `[Worker] Error enviando al canal ${publicChannelId}:`,
              (error as Error).message
            );
          }
        }

        for (const { user, matchedAlert } of recipients) {
          const payload = formatDealMessage(deal, matchedAlert);
          try {
            await sendMessage(user.chatId, payload.text, payload.reply_markup);
            await sleep(60);
          } catch (error) {
            console.warn(
              `[Worker] Error enviando a chat ${user.chatId}:`,
              (error as Error).message
            );
          }
        }

        // Guardamos TODAS las claves (ID + título + URL RSS) para que no se vuelva a mandar en futuros barridos
        for (const dedupId of getAllDedupIds(deal)) {
          dealsCache[toDealCacheKey(dedupId)] = {
            p: deal.currentPrice,
            t: nowMs,
          };
          sentBatch.push({
            id: dedupId,
            category: deal.category,
            title: deal.title,
            price: deal.currentPrice,
          });
        }

        sentForSource++;
        sentDealsCount++;
        console.log(
          `[Worker] Enviado ${deal.id} (${deal.storeName}, -${deal.discountPercent ?? '?'}%, ${deal.category}) a ${recipients.length} usuarios`
        );
      }
    }
  } finally {
    // 1 sola escritura en Firestore al final (0 escrituras si no hubo chollos nuevos)
    if (sentBatch.length > 0) {
      await saveDealsBatch(sentBatch, dealsCache, dedupDays);
    }
  }

  console.log(
    `[Worker] Revisión completada. Chollos nuevos enviados: ${sentDealsCount}`
  );
  return sentDealsCount;
}
