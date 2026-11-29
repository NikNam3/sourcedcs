// Starts the SOT: builds the database from SOT_DATABASE_URL, builds the app (which reads the rest of the config),
// applies the migrations, loads the mission tracker, starts the DCS link, then listens. A start-up error prints its
// message only and exits 1. Once it listens, SIGTERM and SIGINT shut it down (shutdown.ts).

import { createApp } from './app.ts';
import { readConfig, readDatabaseUrl, readPort } from './config.ts';
import type { Db } from './db/db.ts';
import { migrate } from './db/migrate.ts';
import { createPgDb } from './db/pg.ts';
import { listen } from './listen.ts';
import { loadUtcOffsets } from './refdata/theaters.ts';
import { createShutdown, onShutdownSignals } from './shutdown.ts';
import { createDcsLink, dcsProtoRoot, type DcsLink } from './sim/dcs-link.ts';
import { buildSim, wireSim } from './sim/wire-sim.ts';
import { createHub } from './stream/hub.ts';

async function start(): Promise<void> {
  const env = process.env;
  let db: Db | undefined;
  let link: DcsLink | undefined;
  try {
    db = createPgDb(readDatabaseUrl(env));
    const { dcsHost } = readConfig(env);
    // Missing refdata or protos are start-up errors, before anything is served.
    const offsets = loadUtcOffsets(env);
    link = createDcsLink({ host: dcsHost, protoRoot: dcsProtoRoot(env) });
    // One hub: the sim's own changes reach /v1/stream through it.
    const hub = createHub();
    const sim = buildSim({ db, hub, offsets });
    const app = createApp({ env, db, hub, registry: { domains: [sim.domain] } });
    const applied = await migrate(db);
    if (applied.length > 0) console.log(`migrations applied: ${applied.join(', ')}`);
    // The link starts only after init has succeeded: the tracker drops every event before init and never replays
    // it, so an earlier start could lose the first load. A failing init is a start-up error (compose restarts us).
    await sim.tracker.init();
    wireSim({ link, ...sim });
    link.start();
    const port = readPort(env);
    const server = await listen(app, port);
    console.log(`sot listening on ${String(port)}`);
    onShutdownSignals(process, createShutdown({ server, db, link, exit: (code) => process.exit(code) }));
  } catch (error) {
    // A MigrationError's message names the file.
    console.error(error instanceof Error ? error.message : String(error));
    await link?.stop();
    await db?.close().catch(() => undefined);
    process.exit(1);
  }
}

await start();
