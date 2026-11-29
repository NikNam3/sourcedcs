// The SOT for crc-desktop's Playwright harness only (crc-desktop/e2e/helpers/sync-supervisor.js): the same start-up
// as src/server.ts, on an in-memory PGlite database, so a run needs no Postgres and leaves nothing behind.
// The migrations are applied at start, as in production. PGlite is a dev dependency: this never runs in the image.

import { createPgliteDb } from '../src/db/pglite.ts';
import { startSot } from '../src/start.ts';

// A fake DCS is started and stopped by single specs, after the SOT has been trying a closed port for a while:
// a short cap finds it within a couple of seconds.
const BACKOFF_CAP_MS = 2000;

// createApp's config requires a database URL; this one is never opened, it only names what runs instead.
const env = { ...process.env, SOT_DATABASE_URL: 'pglite:memory' };
await startSot({ env, openDb: createPgliteDb, backoffCapMs: BACKOFF_CAP_MS });
