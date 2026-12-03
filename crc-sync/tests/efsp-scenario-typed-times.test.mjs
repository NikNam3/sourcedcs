import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { airspaceFile } from './helpers/airspace-file.mjs';

/* Typed time Blocks — supervisor fix F4 (R2-17, S-R2-17).
 *
 * A controller types a release, void or slot time as four-digit Zulu ("1400")
 * into Blocks 6, 14, 14B–D and 16–18. Before F4 the string went into the flight data
 * as-is, so a typed void time never expired ("1400" + 30 min is the string
 * "14001800000") and a typed release time never held (`now < "1400"` is
 * false for any epoch). These sorties type the times the way the cell sends
 * them and let the mission clock run past them.
 *
 * The mission clock is injected and set by hand, on a date nothing else uses,
 * so a time dated by the wall clock would land visibly on the wrong day.
 */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-typed-times-scn-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createEfsp } = await import('../src/efsp/index.js');
const facilityConfig = (await import('../src/efsp/facility-config.js')).createFacilityConfig();
const { ForwardingObligationMonitor } = await import('../src/efsp/forwarding-obligations.js');
const { crew, act, mustAct, jumpTo, advance, lapseNlaGuard, freshStrip: fresh, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK' };
const MINUTE = 60 * 1000;
const zulu = (hh, mm) => Date.UTC(2016, 5, 21, hh, mm);

/** A mission clock the scenario moves by hand. */
function missionClock(start) {
  let now = start;
  return { now: () => now, source: 'MISSION', set: (ms) => { now = ms; } };
}

function setup() {
  const clock = missionClock(zulu(13, 50));
  const efsp = createEfsp({ clock });
  const c = crew(efsp, ATC);
  const monitor = new ForwardingObligationMonitor({
    boardStoreFor: efsp.boardStoreFor, flightDataStore: efsp.flightDataStore, facilityConfig, airspaceStore: efsp.airspaceStore, clock,
  });
  return { clock, efsp, c, monitor };
}

async function cleared(efsp, c, callsign) {
  let strip = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign },
  });
  strip = await advance(efsp, c.OPS, 'OPS', strip); // -> PENDING_CLEARANCE at CD
  return jumpTo(efsp, c.CD, 'CD', strip, 'CLEARED');
}


/** Walk a cleared flight to LUAW (a release blocks only the takeoff clearance, docs/adr/0174). */
async function linedUp(efsp, c, strip) {
  strip = await advance(efsp, c.CD, 'CD', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  return advance(efsp, c.LC, 'LC', strip);
}
/** Departure's answer, typed the way the card sends it (the AnswerRelease op writes through this). */
const answer = (efsp, strip, args) => efsp.flightDataStore.setDepartureRelease(strip.flightDataId,
  { answeredBy: { facilityId: 'INCIRLIK', positionId: 'AP' }, ...args }, { by: 'c-ap' });

// ── 1. a typed void time expires ─────────────────────────────────────────

test('SCENARIO a void time typed as 1400 is dated on the mission day and actually expires at 1430', async () => {
  const { clock, efsp, c, monitor } = setup();
  let strip = await cleared(efsp, c, 'VOID9');
  assert.equal(answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: '1400' }).ok, true);
  strip = await linedUp(efsp, c, strip);

  const assigned = efsp.flightDataStore.getFlightData(strip.flightDataId).assigned;
  assert.equal(assigned.voidTimeUtc, zulu(14, 0), 'epoch ms on the MISSION date, not the typed string');
  assert.equal(assigned.voidDeadlineUtc, zulu(14, 30), 'the derived deadline is arithmetic, not concatenation');

  monitor.tick();
  assert.equal(monitor.getAll().some(a => a.stripId === strip.stripId), false, JSON.stringify(monitor.getAll()));

  // 1401Z: the release is void, the takeoff clearance refused; 1431Z: the obligation is overdue.
  clock.set(zulu(14, 1));
  await lapseNlaGuard(efsp.wallClock);
  const blocked = act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla' });
  assert.equal(blocked.reason, 'RELEASE_VOID');
  clock.set(zulu(14, 31));
  monitor.tick();
  const alert = monitor.getAll().find(a => a.stripId === strip.stripId && a.obligationType === 'VOID_TIME_EXPIRED');
  assert.ok(alert, JSON.stringify(monitor.getAll()));
  assert.equal(alert.severity, 'OVERDUE');
});

// ── 2. a typed release time gates the takeoff clearance ──────────────────

test('SCENARIO a release time typed as 14:00Z holds the takeoff until 1400', async () => {
  const { clock, efsp, c } = setup();
  let strip = await cleared(efsp, c, 'RLS9');
  assert.equal(answer(efsp, strip, { departureRelease: 'RELEASE_TIME', releaseTimeUtc: '14:00Z' }).ok, true);
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).assigned.releaseTimeUtc, zulu(14, 0));
  strip = await linedUp(efsp, c, strip);

  await lapseNlaGuard(efsp.wallClock);
  const early = act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla' });
  assert.equal(early.ok, false, 'ten minutes early: held');
  assert.match(early.detail, /release time not reached/);

  clock.set(zulu(14, 0));
  assert.equal((await advance(efsp, c.LC, 'LC', fresh(efsp, strip))).state, 'DEPARTED');
});

// ── 3. the slot windows derive from a typed time ─────────────────────────

test('SCENARIO an EDCT typed as 1355 opens its window at 1350 and a CFR typed as 1400 opens at 1358', async () => {
  const { clock, efsp, c } = setup();

  let edct = await cleared(efsp, c, 'EDCT9');
  edct = mustAct(efsp, c.CD, 'CD', edct, { kind: 'SetBlock', blockId: '14B', value: '1355' });
  const e = efsp.flightDataStore.getFlightData(edct.flightDataId).assigned;
  assert.deepEqual([e.edctTimeUtc, e.edctWindowStartUtc, e.edctWindowEndUtc], [zulu(13, 55), zulu(13, 50), zulu(14, 0)]);
  edct = await linedUp(efsp, c, edct);

  let cfr = await cleared(efsp, c, 'CFR9');
  cfr = mustAct(efsp, c.CD, 'CD', cfr, { kind: 'SetBlock', blockId: '14C', value: '1400' });
  cfr = await linedUp(efsp, c, cfr);
  await lapseNlaGuard(efsp.wallClock);
  assert.match(act(efsp, c.LC, 'LC', fresh(efsp, cfr), { kind: 'InvokeNla' }).detail, /call-for-release window is not open yet/);

  clock.set(zulu(13, 58));
  assert.equal((await advance(efsp, c.LC, 'LC', fresh(efsp, cfr))).state, 'DEPARTED');
  assert.equal((await advance(efsp, c.LC, 'LC', fresh(efsp, edct))).state, 'DEPARTED');
});

// ── 4. a typo is refused, never stored ───────────────────────────────────

test('SCENARIO a typo\'d void time (1472) is refused and the flight data is unchanged; a release with no void time clears it', async () => {
  const { efsp, c } = setup();
  const strip = await cleared(efsp, c, 'TYPO9');
  assert.equal(answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: '1400' }).ok, true);
  const before = structuredClone(efsp.flightDataStore.getFlightData(strip.flightDataId));

  const typo = answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: '1472' });
  assert.equal(typo.ok, false);
  assert.equal(typo.reason, 'VALIDATION_ERROR');
  assert.match(typo.detail, /void time must be a UTC time as HHMM/);
  assert.deepEqual(efsp.flightDataStore.getFlightData(strip.flightDataId), before, 'no partial write, no rev bump');

  // The answer paths are not Blocks: typing into 14D is refused (docs/adr/0174).
  assert.equal(act(efsp, c.CD, 'CD', fresh(efsp, strip), { kind: 'SetBlock', blockId: '14D', value: '1400' }).ok, false);

  assert.equal(answer(efsp, strip, { departureRelease: 'RELEASED' }).ok, true);
  const assigned = efsp.flightDataStore.getFlightData(strip.flightDataId).assigned;
  assert.equal(assigned.voidTimeUtc, null);
  assert.equal(assigned.voidDeadlineUtc, null);
});

// ── 5. every other typed time Block takes the same rule ──────────────────

test('SCENARIO Blocks 6, 16, 17 and 18 store epoch ms on the mission date; an ETA typed across midnight is tomorrow', async () => {
  const { clock, efsp, c } = setup();
  let strip = await cleared(efsp, c, 'TIME9');
  for (const [blockId, typed, expected] of [['6', '1345', zulu(13, 45)], ['16', '1352', zulu(13, 52)], ['17', '1355', zulu(13, 55)], ['18', '1405', zulu(14, 5)]]) {
    strip = mustAct(efsp, c.CD, 'CD', fresh(efsp, strip), { kind: 'SetBlock', blockId, value: typed });
    const flightData = efsp.flightDataStore.getFlightData(strip.flightDataId);
    const value = { '6': flightData.filed.proposedDepartureTimeUtc, '16': flightData.assigned.movementAreaEntryTimeUtc, '17': flightData.assigned.taxiTimeUtc, '18': flightData.assigned.takeoffTimeUtc }[blockId];
    assert.equal(value, expected, blockId);
  }

  // An ARRIVAL filed at 2350Z with a 0010 ETA arrives tomorrow, not 23 h ago.
  clock.set(zulu(23, 50));
  const arrival = efsp.flightDataStore.createFlightData({ callsign: 'ARR9', estimatedArrivalTimeUtc: '0010' }, { by: 'test' });
  assert.equal(arrival.ok, true);
  assert.equal(arrival.flightData.filed.estimatedArrivalTimeUtc, Date.UTC(2016, 5, 22, 0, 10));
  const bad = efsp.flightDataStore.createFlightData({ callsign: 'ARR8', estimatedArrivalTimeUtc: 'soon' }, { by: 'test' });
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /estimated arrival time must be a UTC time as HHMM/);
});
