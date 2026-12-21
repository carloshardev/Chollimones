import 'dotenv/config';
import { setWebhook } from '../src/services/telegram.js';

async function main(): Promise<void> {
  const url = process.argv[2];
  if (!url) {
    console.error(
      'Uso: npm run set-webhook -- https://tu-proyecto.vercel.app/api/webhook'
    );
    process.exit(1);
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  await setWebhook(url, secret);
  console.log(`✅ Webhook registrado correctamente en: ${url}`);
}

main().catch((error) => {
  console.error('❌ Error registrando webhook:', error);
  process.exit(1);
});
