// Starts the SOT on a database: builds the database, builds the app (which reads the rest of the config), applies
// the migrations, reads the theaters' UTC offsets (and follows their changes), expires the due flight plans and
// schedules that hourly, loads the mission tracker, starts the DCS link, then listens. A start-up error prints its
// message only and exits 1. Once it listens, SIGTERM and SIGINT shut it down (shutdown.ts).
//
// Two callers: server.ts (Postgres, from SOT_DATABASE_URL) and tools/harness-server.ts (PGlite, for the Playwright
// harness only). Both run this same start-up.

import { createApp } from './app.ts';
import { readConfig, readPort } from './config.ts';
import type { Db } from './db/db.ts';
import { migrate } from './db/migrate.ts';
import { expireFlightPlans } from './domains/flight-plans/expiry.ts';
import { scheduleExpiry } from './domains/flight-plans/expiry-schedule.ts';
import { servedRegistry } from './domains/served.ts';
import { followUtcOffsets } from './domains/theaters/offsets.ts';
import { listen } from './listen.ts';
import { createShutdown, onShutdownSignals } from './shutdown.ts';
import { createDcsLink, type DcsLink } from './sim/dcs-link.ts';
import { dcsProtoRoot } from './sim/dcs-protos.ts';
import { buildSim, wireSim } from './sim/wire-sim.ts';
import { createHub } from './stream/hub.ts';

export type StartOptions = {
  env: Record<string, string | undefined>;
  /** Builds the database. Called first, so a database that cannot be built is a start-up error too. */
  openDb: () => Db | Promise<Db>;
  /** The DCS link's longest reconnect wait (dcs-link.ts). Only the harness sets it. */
  backoffCapMs?: number;
};

export async function startSot({ env, openDb, backoffCapMs }: StartOptions): Promise<void> {
  let db: Db | undefined;
  let link: DcsLink | undefined;
  let expiry: { stop(): void } | undefined;
  try {
    db = await openDb();
    const { dcsHost } = readConfig(env);
    // Missing protos are a start-up error, before anything is served.
    link = createDcsLink({
      host: dcsHost,
      protoRoot: dcsProtoRoot(env),
      ...(backoffCapMs === undefined ? {} : { backoffCapMs }),
    });
    // One hub: the sim's own changes reach /v1/stream through it.
    const hub = createHub();
    // The offsets come from the theaters domain, read after the migrations and again on each of its changes (an
    // in-process subscription, not an app stream). A theater with no record has no offset: sim.time answers NONE.
    const offsets = followUtcOffsets({ db, hub });
    const sim = buildSim({ db, hub, offsets: () => offsets.current() });
    // Plans and bookings are real-world records: their clock is the wall clock, never the sim's. A frequency's setAt
    // is the sim's Zulu, the wall clock only when the sim has none.
    const now = () => new Date();
    const registry = servedRegistry(sim.domain, now, () => sim.clock.zuluNow());
    const app = createApp({ env, db, hub, registry });
    const applied = await migrate(db);
    if (applied.length > 0) console.log(`migrations applied: ${applied.join(', ')}`);
    await offsets.load();
    // A failing first run is a start-up error; a failing hourly run is only logged.
    const expired = await expireFlightPlans(db, hub, now);
    if (expired > 0) console.log(`flight plans expired: ${String(expired)}`);
    expiry = scheduleExpiry({ db, hub, now });
    // The link starts only after init has succeeded: the tracker drops every event before init and never replays
    // it, so an earlier start could lose the first load. A failing init is a start-up error (compose restarts us).
    await sim.tracker.init();
    wireSim({ link, ...sim });
    link.start();
    const port = readPort(env);
    const server = await listen(app, port);
    console.log(`sot listening on ${String(port)}`);
    onShutdownSignals(process, createShutdown({ server, db, link, expiry, exit: (code) => process.exit(code) }));
  } catch (error) {
    // A MigrationError's message names the file.
    console.error(error instanceof Error ? error.message : String(error));
    expiry?.stop();
    await link?.stop();
    await db?.close().catch(() => undefined);
    process.exit(1);
  }
}
