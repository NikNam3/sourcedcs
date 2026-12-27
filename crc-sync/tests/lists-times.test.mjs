// How good the lists' times are (docs/superpowers/specs/2026-12-26-center-lists-design.md §9), on the simulated flights: what was said 15, 10 and 5
// minutes before against the moment the aircraft crossed or landed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { trafficKit } from './helpers/traffic-kit.mjs';
import { centerAt } from './helpers/centers-kit.mjs';
import { arrivalsKit } from './helpers/arrivals-kit.mjs';

const require = createRequire(import.meta.url);
const { createWays } = require('../src/flight-runtime/lists/ways.js');
const { entryOf, exitOf, minutesTo, minutesToLand } = require('../src/flight/airspaces-ahead.js');

const MINUTE = 60_000;
const BEFORE = [15, 10, 5];
const ways = (k) => createWays({ pointIndex: k.flight.pointIndex, lookupsFor: k.flight.lookupsFor, filedOf: (id) => k.flight.planLink.filedOf(id), clock: k.clock, endGeometry: k.directory.endGeometry });

/** What was said of each flight at each moment, and what came: the errors in minutes, by how long before. */
function book() {
  const said = new Map();
  const errors = Object.fromEntries(BEFORE.map(m => [m, []]));
  return { errors,
    say: (key, now, at) => said.set(key, [...(said.get(key) ?? []), { now, at }]),
    came(key, now) {
      for (const m of BEFORE) {
        const then = (said.get(key) ?? []).findLast(s => now - s.now >= m * MINUTE && now - s.now < (m + 1) * MINUTE);
        if (then) errors[m].push(Math.abs(then.at - now) / MINUTE);
      }
      said.delete(key);
    } };
}
const within = (errors, minutes) => errors.filter(e => e <= minutes).length / errors.length;
const report = (t, what, errors) => t.diagnostic(`${what}: ${BEFORE.map(m => `${m} min before, ${errors[m].length} flights, 9 in 10 within ${[...errors[m]].sort((a, b) => a - b)[Math.floor(errors[m].length * 0.9)]?.toFixed(1)}`).join('; ')}`);

test('in and out of a Center: within 2 minutes 15 before and 1 minute 5 before, nine in ten', (t) => {
  const k = trafficKit({ flights: 12, seed: 4 });
  const wayOf = ways(k);
  const isOwn = (a) => a.ownerPositionIds.includes('CTR_MID');
  const enters = book(), exits = book();
  const was = new Map();
  k.run(2 * 3600, () => {
    const world = k.flight.store.world();
    for (const f of k.active()) {
      const track = k.trackStore.get(`sim:${f.id}`);
      if (!track) continue;
      const isIn = centerAt(track) === 'CTR_MID';
      if (was.has(f.id) && was.get(f.id) !== isIn) (isIn ? enters : exits).came(f.id, k.t.now);
      was.set(f.id, isIn);
      if (k.t.now % MINUTE !== 0) continue;
      const way = wayOf(world, f.id);
      if (!way) continue;
      const entry = isIn ? null : entryOf(way.stretches, isOwn);
      const exit = isIn ? exitOf(way.stretches, isOwn) : null;
      if (entry) enters.say(f.id, k.t.now, way.from + minutesTo(entry.nm, way.kt) * MINUTE);
      if (exit) exits.say(f.id, k.t.now, way.from + minutesTo(exit.nm, way.kt) * MINUTE);
    }
    return false;
  });
  for (const [what, { errors }] of [['in', enters], ['out', exits]]) {
    report(t, what, errors);
    assert.ok(errors[5].length > 15, `${what}: ${errors[5].length} flights`);
    assert.ok(within(errors[15], 2) >= 0.9 && within(errors[5], 1) >= 0.9, what);
  }
});

test('landing: within 4 minutes 15 before and 2 minutes 5 before, eight in ten', async (t) => {
  const k = arrivalsKit({ perHour: { QQQQ: 4, RRRR: 4 }, stepS: 5 });
  const wayOf = ways(k);
  const lands = book();
  const down = new Set();
  await k.run(4 * 3600, () => {
    const world = k.flight.store.world();
    for (const f of k.active()) {
      if (f.facts.surface.state === 'LANDED') { if (!down.has(f.id)) lands.came(f.id, k.t.now); down.add(f.id); continue; }
      if (k.t.now % MINUTE !== 0) continue;
      const way = wayOf(world, f.id);
      if (way?.lands && !way.isHolding) lands.say(f.id, k.t.now, way.from + minutesToLand(way.lands.nm, way.kt) * MINUTE);
    }
    return false;
  });
  report(t, 'landing', lands.errors);
  assert.ok(lands.errors[5].length > 10, String(lands.errors[5].length));
  assert.ok(within(lands.errors[15], 4) >= 0.8 && within(lands.errors[5], 2) >= 0.8);
});

test('the flights are worked out in a few milliseconds', (t) => {
  const k = trafficKit({ flights: 50, seed: 2 });
  k.run(1200);
  const wayOf = ways(k);
  const world = k.flight.store.world();
  const flights = k.active();
  const start = process.hrtime.bigint();
  for (const f of flights) wayOf(world, f.id);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  t.diagnostic(`${flights.length} flights, ${ms.toFixed(1)} ms every 5 s`);
  assert.ok(ms < 200, String(ms));
});
