// Shutting the SOT down on SIGTERM or SIGINT. Node runs as PID 1 in the container, where a signal with no handler
// is ignored, so without this `docker stop` waits out its timeout and kills the process.
//
// The first signal stops the flight-plan expiry timer and the DCS link (so no change starts while the database
// closes), stops accepting connections, ends every open one (open SSE streams among them: their response 'close'
// fires, which drops their hub subscription and clears their heartbeat), closes the database and exits 0.
// A second signal, a failing database close, or a shutdown that takes longer than the timeout exits 1.

import type { Server } from 'node:http';

import type { Db } from './db/db.ts';
import type { DcsLink } from './sim/dcs-link.ts';

export const SHUTDOWN_TIMEOUT_MS = 5000;
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

export type ShutdownDeps = {
  server: Pick<Server, 'close' | 'closeAllConnections'>;
  db: Pick<Db, 'close'>;
  link?: Pick<DcsLink, 'stop'>;
  expiry?: { stop(): void }; // the hourly flight-plan expiry (expiry-schedule.ts)
  exit: (code: number) => void;
  timeoutMs?: number;
  log?: (message: string) => void;
};

export function createShutdown(deps: ShutdownDeps): (signal: string) => void {
  const log =
    deps.log ??
    ((message: string) => {
      console.log(message);
    });
  const state = { started: false };
  return (signal) => {
    if (state.started) {
      log(`${signal} again: exiting now`);
      deps.exit(1);
      return;
    }
    state.started = true;
    log(`${signal}: shutting down`);
    const timer = setTimeout(() => {
      log('shutdown did not finish in time: exiting');
      deps.exit(1);
    }, deps.timeoutMs ?? SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    deps.expiry?.stop();
    const linkStopped = (deps.link?.stop() ?? Promise.resolve()).catch((error: unknown) => {
      log(`stopping the DCS link failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    // close() only stops accepting and waits for the open connections; closeAllConnections() ends them.
    const closed = new Promise<void>((resolve) => {
      deps.server.close(() => {
        resolve();
      });
    });
    deps.server.closeAllConnections();
    Promise.all([closed, linkStopped])
      .then(() => deps.db.close())
      .then(
        () => {
          clearTimeout(timer);
          deps.exit(0);
        },
        (error: unknown) => {
          clearTimeout(timer);
          log(`closing the database failed: ${error instanceof Error ? error.message : String(error)}`);
          deps.exit(1);
        },
      );
  };
}

export function onShutdownSignals(target: Pick<NodeJS.Process, 'on'>, shutdown: (signal: string) => void): void {
  for (const signal of SIGNALS) {
    target.on(signal, () => {
      shutdown(signal);
    });
  }
}
