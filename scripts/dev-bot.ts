import 'dotenv/config';
import { handleTelegramUpdate } from '../src/services/botHandler.js';
import { runDealsCheck } from '../src/services/dealRunner.js';
import {
  deleteWebhook,
  getUpdates,
  setMyCommands,
} from '../src/services/telegram.js';

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const intervalMinutes = Number(process.env.CHECK_INTERVAL_MINUTES ?? 15);
  const minDiscount = Number(process.env.MIN_DISCOUNT_PERCENT ?? 40);

  console.log(
    `🍋 Iniciando Chollimones Bot en modo local (descuento mín: ${minDiscount}%, revisión automática cada ${intervalMinutes} min)...`
  );

  await deleteWebhook();
  await setMyCommands([
    { command: 'start', description: 'Elegir categorías de chollos' },
    { command: 'categorias', description: 'Cambiar mis categorías' },
    { command: 'ajustes', description: 'Configurar % descuento, histórico y precio' },
    { command: 'alerta', description: 'Crear alerta: /alerta palabra [precio]' },
    { command: 'alertas', description: 'Ver o borrar tus alertas' },
    { command: 'buscar', description: 'Ver chollos activos con tus filtros' },
    { command: 'pausar', description: 'Pausar alertas automáticas' },
    { command: 'reanudar', description: 'Reactivar alertas automáticas' },
    { command: 'ayuda', description: 'Ver comandos disponibles' },
  ]);

  console.log('✅ Bot listo en https://t.me/chollimones_bot — esperando mensajes...');

  // Revisión automática periódica en segundo plano
  let isChecking = false;
  const triggerCheck = async () => {
    if (isChecking) return;
    isChecking = true;
    try {
      await runDealsCheck();
    } catch (error) {
      console.error('[AutoCheck] Error:', (error as Error).message);
    } finally {
      isChecking = false;
    }
  };

  setInterval(triggerCheck, intervalMinutes * 60 * 1000);

  let offset: number | undefined;

  while (true) {
    try {
      const updates = await getUpdates(offset, 25);
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update);
      }
    } catch (error) {
      console.error('[Polling] Error:', (error as Error).message);
      await sleep(3000);
    }
  }
}

main().catch((error) => {
  console.error('[DevBot] Error fatal:', error);
  process.exit(1);
});
