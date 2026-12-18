import 'dotenv/config';
import { initDatabase, closeDatabase } from './index.js';

try {
  const db = await initDatabase();
  const result = await db.one('SELECT current_database() AS database_name');
  console.log(`ROSE NET database is ready (${result?.database_name || 'rose_net'}).`);
} catch (error) {
  console.error('Database initialization failed:', error.message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
