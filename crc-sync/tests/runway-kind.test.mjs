import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/* The runway safety logic as an alert kind (STATE-MODEL-PLAN-S4-ALERTS Task 12): shown to the field's LC only, the
 * per-target inhibit, arrival alerts off at a Position for arrivalsOffSec, a formation member out. */

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createRunwayKind } = require('../src/alerts/runway-kind.js');
const { createAlerts } = require('../src/alerts/index.js');

const FIX = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (n) => ({ config: JSON.parse(fs.readFileSync(path.join(FIX, `efsp-facility-${n}.json`), 'utf8')) });
const directory = createDirectory([read('incirlik'), read('konya'), read('center')]);
const T05 = { lat: 36.99382, lon: 35.41255 }; const T23 = { lat: 37.01027, lon: 35.43963 };
const mid = { lat: (T05.lat + T23.lat) / 2, lon: (T05.lon + T23.lon) / 2 };
const H = 52.7 * Math.PI / 180;
const before05 = (nm) => ({ lat: T05.lat - nm * 0.0167 * Math.cos(H), lon: T05.lon - nm * 0.0167 * Math.sin(H) / Math.cos(37 * Math.PI / 180) });
const MS = 1852 / 3600;
// An arrival 0.8 NM out at 250 ft (field elevation 50 m) and a stopped aircraft on the runway, at LTAG.
const TRACKS = [
  { id: 1, category: 1, ...before05(0.8), alt: 50 + 250 * 0.3048, course: 52.7, groundSpeed: 140 * MS },
  { id: 2, category: 1, ...mid, alt: 50, course: 140, groundSpeed: 0 },
];
const CFG = { arrivalSec: 45, alignDeg: 30, rollingKt: 40, arrivalsOffSec: 180 };

function setup(members = new Map()) {
  let now = 0;
  const kind = createRunwayKind({ directory, missionData: () => ({ airports: [{ lat: mid.lat, lon: mid.lon, elev: 50 }] }), convergenceAt: () => 0,
    world: () => ({ places: {} }), callsignFor: (t) => `C${t.id}`, formationMemberTracks: () => members, config: CFG, clock: { now: () => now } });
  const alerts = createAlerts({ trackStore: { getAll: () => TRACKS }, config: { lateralNm: 0.001, verticalFt: 1, lookAheadSec: 1, stepSec: 1, minGroundSpeedKt: 50, minTrackAgeSec: 0 },
    trackedFlights: () => new Map(), kinds: [kind], isAtcPosition: () => true, trackControlOf: () => [] });
  return { kind, alerts, at: (ms) => { now = ms; } };
}
const LC = (id) => ({ facilityId: directory.facilityOf(id), positionId: id });
const towerOfLtag = () => directory.positionsWithRole('LC').find(p => directory.fieldsOf(p).includes('LTAG'));

test('an arrival to an occupied runway at LTAG is shown at LTAG\'s LC only', () => {
  const { alerts } = setup();
  alerts.tick(0);
  const [a] = alerts.getAll().filter(x => x.kind === 'RUNWAY');
  assert.equal(a.text, '05 OCC');
  assert.deepEqual(a.callsigns, ['C1', 'C2']);
  assert.deepEqual(a.tracks, []);
  const lc = towerOfLtag();
  assert.equal(alerts.deliverableTo(a, [LC(lc)]), true);
  const other = directory.positionsOf(directory.facilityOf(lc)).find(p => p !== lc);
  assert.equal(alerts.deliverableTo(a, [LC(other)]), false, `${other} is not the field's LC`);
});

test('the tower\'s inhibits: a target, arrival alerts off for 3 minutes at one Position, a formation member', () => {
  const s = setup();
  s.kind.inhibitTarget('2', true);
  s.alerts.tick(0);
  assert.equal(s.alerts.getAll().filter(x => x.kind === 'RUNWAY').length, 0);
  s.kind.inhibitTarget('2', false);
  s.alerts.tick(0);
  const lc = LC(towerOfLtag());
  s.kind.arrivalsOff(lc.positionId, true);
  s.alerts.tick(0);
  const [a] = s.alerts.getAll().filter(x => x.kind === 'RUNWAY');
  assert.equal(s.alerts.deliverableTo(a, [lc]), false, 'arrival alerts off');
  s.at(180001);
  s.alerts.tick(180001);
  assert.equal(s.alerts.deliverableTo(s.alerts.getAll().find(x => x.kind === 'RUNWAY'), [lc]), true, 'back after 3 minutes');
  const f = setup(new Map([['1', 'lead']]));
  f.alerts.tick(0);
  assert.equal(f.alerts.getAll().filter(x => x.kind === 'RUNWAY').length, 0, 'a formation member takes no part');
});
