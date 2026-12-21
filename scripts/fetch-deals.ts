import 'dotenv/config';
import { runDealsCheck } from '../src/services/dealRunner.js';

runDealsCheck().catch((error) => {
  console.error('[Worker] Error fatal:', error);
  process.exit(1);
});
