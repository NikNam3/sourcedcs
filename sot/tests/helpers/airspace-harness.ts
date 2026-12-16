// The airspaces and bookings domains on one PGlite, with a Syria and a Caucasus theater and a clock the test moves.

import assert from 'node:assert/strict';

import { submitChange, type ChangeResult } from '../../src/changes.ts';
import type { Db } from '../../src/db/db.ts';
import { migrate } from '../../src/db/migrate.ts';
import { createPgliteDb } from '../../src/db/pglite.ts';
import { createAirspacesDomain } from '../../src/domains/airspaces/domain.ts';
import type { Airspace } from '../../src/domains/airspaces/validate.ts';
import { createBookingsDomain } from '../../src/domains/bookings/domain.ts';
import type { Booking } from '../../src/domains/bookings/store.ts';
import type { Domain } from '../../src/domains/registry.ts';
import { createTheatersDomain } from '../../src/domains/theaters/domain.ts';

export const SYRIA = { utcOffsetHours: 3, transitionAltFt: 10000 };

export type Send = (body: unknown, app?: string) => Promise<ChangeResult>;

export type Harness = {
  db: Db;
  clock: { now: Date };
  airspaces: Send;
  bookings: Send;
  theaters: Send;
  put: (record: Airspace, expect?: unknown) => Promise<ChangeResult>;
  remove: (airspaceId: string, expect?: unknown) => Promise<ChangeResult>;
  readBookings: () => Promise<Booking[]>;
  read: () => Promise<{ key: string; record: Record<string, unknown>; version: number }[]>;
};

export function sender(db: Db, domain: Domain, item: string, defaultApp: string): Send {
  const def = domain.items[item] ?? assert.fail(`${domain.name} has no item ${item}`);
  return (body, app = defaultApp) =>
    submitChange(db, {
      domain: domain.name,
      item,
      def,
      app,
      actor: { sub: 'u1', name: 'Viper' },
      body,
      hub: { publish: () => undefined },
    });
}

export async function withAirspaces(fn: (h: Harness) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const clock = { now: new Date('2026-12-16T12:00:00.000Z') };
    const domain = createAirspacesDomain({ now: () => clock.now });
    const booked = createBookingsDomain({ now: () => clock.now });
    const airspaces = sender(db, domain, 'all', 'sourcedcs-web');
    const theaters = sender(db, createTheatersDomain(), 'all', 'admin');
    for (const key of ['Syria', 'Caucasus']) {
      assert.equal((await theaters({ op: 'put', key, record: SYRIA })).status, 200);
    }
    const withExpect = (expect: unknown) => (expect === undefined ? {} : { expect });
    await fn({
      db,
      clock,
      airspaces,
      bookings: sender(db, booked, 'airspace', 'sourcedcs-web'),
      theaters,
      put: (record, expect) =>
        airspaces({ op: 'put', key: `${record.theater}/${record.airspaceId}`, record, ...withExpect(expect) }),
      remove: (airspaceId, expect) => airspaces({ op: 'delete', key: `Syria/${airspaceId}`, ...withExpect(expect) }),
      readBookings: async () => {
        const answer = await booked.items['airspace']?.read(db);
        assert.ok(answer?.state === 'OK');
        return answer.value as Booking[];
      },
      read: async () => {
        const answer = await domain.items['all']?.read(db);
        assert.ok(answer?.state === 'OK');
        return answer.value as { key: string; record: Record<string, unknown>; version: number }[];
      },
    });
  } finally {
    await db.close();
  }
}

export function refused(result: ChangeResult): { status: number; error: string } {
  assert.ok(result.status !== 200, 'the change was accepted');
  return { status: result.status, error: result.error };
}
