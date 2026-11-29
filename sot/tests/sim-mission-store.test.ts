import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createMissionStore, type SimMission } from '../src/sim/mission-store.ts';

const MISSION: SimMission = {
  id: '3f1c0d52-1a8e-4c4b-9e0e-5d6f7a8b9c0d',
  seq: 1,
  reason: 'FIRST',
  theater: 'Syria',
  fingerprint: 'Syria:1a2b3c',
  startedZuluMs: null,
  reset: 'NO',
};
const WALL = '2026-11-29T19:00:00.000Z';

test('save then load round-trips the mission, its wall start and the high-water mark', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const store = createMissionStore(db);
    assert.equal(await store.load(), null);
    await db.transaction((tx) => store.save(tx, MISSION, WALL));
    assert.deepEqual(await store.load(), { mission: MISSION, lastAtZuluMs: null, startedWallAt: WALL });
    await store.saveLastAt(1_466_484_000_123.5);
    assert.equal((await store.load())?.lastAtZuluMs, 1_466_484_000_123.5);
    // The same id saved again keeps its high-water mark.
    const filled = { ...MISSION, startedZuluMs: 1_466_484_000_000 };
    await db.transaction((tx) => store.save(tx, filled, WALL));
    assert.deepEqual(await store.load(), { mission: filled, lastAtZuluMs: 1_466_484_000_123.5, startedWallAt: WALL });
  } finally {
    await db.close();
  }
});

test('a second save replaces the single row', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const store = createMissionStore(db);
    await db.transaction((tx) => store.save(tx, MISSION, WALL));
    await store.saveLastAt(5);
    const next: SimMission = {
      id: '9a8b7c6d-0000-4000-8000-000000000001',
      seq: 2,
      reason: 'MISSION_START',
      theater: 'Caucasus',
      fingerprint: null,
      startedZuluMs: 1_466_484_000_000,
      reset: 'PENDING',
    };
    await db.transaction((tx) => store.save(tx, next, '2026-11-29T20:00:00.000Z'));
    // A new id starts with no high-water mark: it belonged to the mission before.
    assert.deepEqual(await store.load(), {
      mission: next,
      lastAtZuluMs: null,
      startedWallAt: '2026-11-29T20:00:00.000Z',
    });
    const { rows } = await db.query('select * from sot_sim.mission');
    assert.equal(rows.length, 1);
  } finally {
    await db.close();
  }
});
