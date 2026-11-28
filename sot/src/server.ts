// Starts the SOT: builds the database from SOT_DATABASE_URL, builds the app (which reads the rest of the config),
// applies the migrations, then listens. A start-up error prints its message only and exits 1.

import { createApp } from './app.ts';
import { readDatabaseUrl, readPort } from './config.ts';
import type { Db } from './db/db.ts';
import { migrate } from './db/migrate.ts';
import { createPgDb } from './db/pg.ts';
import { listen } from './listen.ts';

async function start(): Promise<void> {
  let db: Db | undefined;
  try {
    db = createPgDb(readDatabaseUrl(process.env));
    const app = createApp({ env: process.env, db });
    const applied = await migrate(db);
    if (applied.length > 0) console.log(`migrations applied: ${applied.join(', ')}`);
    const port = readPort(process.env);
    await listen(app, port);
    console.log(`sot listening on ${String(port)}`);
  } catch (error) {
    // A MigrationError's message names the file.
    console.error(error instanceof Error ? error.message : String(error));
    await db?.close().catch(() => undefined);
    process.exit(1);
  }
}

await start();
