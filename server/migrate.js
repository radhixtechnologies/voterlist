import 'dotenv/config';
import { initDatabase, closeDatabase, query } from './db.js';

async function main() {
  await initDatabase();
  const applied = await query.all('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC');
  console.log('Applied schema migrations:');
  for (const row of applied) {
    console.log(`  - ${row.version}: ${row.name} (${row.applied_at})`);
  }
}

main()
  .catch(err => {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
