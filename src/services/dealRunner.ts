import { FEED_SOURCES } from '../config/categories.js';
import { findMatchingAlert, matchesUserFilters } from './dealFilter.js';
import { markDealSent, shouldSendDeal } from './dealsStore.js';
import { fetchDealsFromSource } from './rssFetcher.js';
import { formatDealMessage, sendMessage } from './telegram.js';
import { getAllActiveUsers, type KeywordAlert, type UserDoc } from './users.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runDealsCheck(): Promise<number> {
  const affiliateTag = process.env.AMAZON_AFFILIATE_TAG;
  const publicChannelId = process.env.TELEGRAM_PUBLIC_CHANNEL_ID;
  const channelMinDiscount = Number(process.env.MIN_DISCOUNT_PERCENT ?? 40);
  const dedupDays = Number(process.env.DEDUP_DAYS ?? 7);
  const maxPerCategoryPerRun = 3;

  const activeUsers = await getAllActiveUsers();
  if (activeUsers.length === 0 && !publicChannelId) {
    return 0;
  }

  console.log(
    `[Worker] Buscando chollos en ${FEED_SOURCES.length} fuentes para ${activeUsers.length} usuarios activos...`
  );

  let totalSentDeals = 0;

  for (const source of FEED_SOURCES) {
    const hasInterestedUsers =
      Boolean(publicChannelId) ||
      source.category === 'auto' ||
      activeUsers.some(
        (u) =>
          (source.category === 'tech' &&
            (u.categories.includes('tech') ||
              u.categories.includes('moviles') ||
              u.categories.includes('relojes'))) ||
          (source.category !== 'auto' && u.categories.includes(source.category)) ||
          u.alerts.length > 0
      );

    if (!hasInterestedUsers) {
      continue;
    }

    const deals = await fetchDealsFromSource(source, affiliateTag, 20);
    let sentForSource = 0;

    for (const deal of deals) {
      if (sentForSource >= maxPerCategoryPerRun) break;

      const canSend = await shouldSendDeal(
        deal.id,
        deal.currentPrice,
        dedupDays
      );
      if (!canSend) continue;

      const recipients: Array<{ user: UserDoc; matchedAlert: KeywordAlert | null }> = [];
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

      await markDealSent({
        id: deal.id,
        category: deal.category,
        title: deal.title,
        price: deal.currentPrice,
      });

      sentForSource++;
      totalSentDeals++;
      console.log(
        `[Worker] Enviado ${deal.id} (${deal.storeName}, -${deal.discountPercent ?? '?'}%, ${deal.category}) a ${recipients.length} usuarios`
      );
    }

    if (source.type === 'amazon_rss') {
      await sleep(1500);
    }
  }

  console.log(`[Worker] Revisión completada. Chollos nuevos enviados: ${totalSentDeals}`);
  return totalSentDeals;
}
