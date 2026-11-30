// The hourly run of the flight-plan expiry (expiry.ts). The timer is unref'd, so it never keeps the process alive,
// and stop() clears it (the shutdown calls it). A failing run is logged and the next one tries again.

import type { Db } from '../../db/db.ts';
import { describeError } from '../../error-log.ts';
import type { Hub } from '../../stream/hub.ts';
import { expireFlightPlans } from './expiry.ts';

export const EXPIRY_EVERY_MS = 60 * 60 * 1000;

export type ExpiryScheduleDeps = {
  db: Db;
  hub: Pick<Hub, 'publish'>;
  now: () => Date;
  everyMs?: number; // tests shorten it
  log?: (message: string) => void;
};

export function scheduleExpiry(deps: ExpiryScheduleDeps): { stop(): void } {
  const log =
    deps.log ??
    ((message: string) => {
      console.log(message);
    });
  const timer = setInterval(() => {
    expireFlightPlans(deps.db, deps.hub, deps.now).then(
      (gone) => {
        if (gone > 0) log(`flight plans expired: ${String(gone)}`);
      },
      (error: unknown) => {
        log(`flight plan expiry failed: ${describeError(error)}`);
      },
    );
  }, deps.everyMs ?? EXPIRY_EVERY_MS);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
    },
  };
}
