import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleTelegramUpdate } from '../src/services/botHandler.js';
import type { TelegramUpdate } from '../src/services/telegram.js';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(200).json({ ok: true, status: 'ChollimonesBot webhook activo' });
    return;
  }

  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (expectedSecret) {
    const received = req.headers['x-telegram-bot-api-secret-token'];
    if (received !== expectedSecret) {
      res.status(401).json({ ok: false, error: 'Unauthorized' });
      return;
    }
  }

  try {
    await handleTelegramUpdate(req.body as TelegramUpdate);
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[Webhook] Error procesando update:', error);
    res.status(500).json({ ok: false });
  }
}
