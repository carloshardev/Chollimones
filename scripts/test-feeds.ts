import 'dotenv/config';
import { FEED_SOURCES } from '../src/config/categories.js';
import { fetchDealsFromSource } from '../src/services/rssFetcher.js';

async function main(): Promise<void> {
  for (const source of FEED_SOURCES) {
    const deals = await fetchDealsFromSource(source, 'test-21', 20);
    console.log(`\n=== ${source.name} (${source.category}) -> ${deals.length} chollos ===`);
    for (const d of deals.slice(0, 2)) {
      console.log(`  - [${d.id}] (${d.storeName}) ${d.title}`);
      console.log(
        `    Precio: ${d.currentPrice ?? '?'}€ | Antes: ${d.oldPrice ?? '?'}€ | Desc: ${d.discountPercent ?? '?'}%`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
