// The SOT's process entry point: the SOT on Postgres, from SOT_DATABASE_URL (start.ts does the rest).

import { readDatabaseUrl } from './config.ts';
import { createPgDb } from './db/pg.ts';
import { startSot } from './start.ts';

const env = process.env;
await startSot({ env, openDb: () => createPgDb(readDatabaseUrl(env)) });
