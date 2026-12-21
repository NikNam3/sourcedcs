import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* ATPA over the picture (STATE-MODEL-PLAN-S4-ALERTS Task 19), on LTAG 05's final. */

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createAtpaKind } = require('../src/alerts/atpa-kind.js');

const directory = createDirectory([{ config: require('../config/efsp-facility-incirlik.json') }]);
const T05 = { lat: 36.99382, lon: 35.41255 };
const H = 52.7 * Math.PI / 180;
const before05 = (nm) => ({ lat: T05.lat - nm * (1 / 60) * Math.cos(H), lon: T05.lon - nm * (1 / 60) * Math.sin(H) / Math.cos(37 * Math.PI / 180) });
const KT = 1852 / 3600;
const track = (id, nm, kt, type) => ({ id, category: 1, ...before05(nm), alt: 900, course: 52.7, groundSpeed: kt * KT, type });
const flights = { 9: { id: 'f9', callsign: 'VIPER11', aircraft: { type: 'F16' } }, 7: { id: 'f7', callsign: 'SHELL1', aircraft: { type: 'K35R' } } };
const kind = (over = {}) => createAtpaKind({ directory, flightOfTrack: (id) => flights[id] ?? null, missionData: () => ({ airports: [{ lat: 37.002, lon: 35.426, elev: 70 }] }),
  convergenceAt: () => 0, config: { volumeNm: 10, radarNm: 3, aboveGlidepathFt: 2000 }, ...over });

test('a fighter closing on a tanker on 05: WARNING at the fighter\'s track control', () => {
  const [r] = kind().find([track(7, 3, 140), track(9, 7, 220)]);
  assert.deepEqual([r.alert.kind, r.alert.level, r.alert.leader, r.alert.follower, r.flights, r.alert.end], ['ATPA', 'WARNING', '7', '9', ['f9'], 'LTAG/05']);
  assert.equal(r.alert.audible, false);
});

test('safe spacing, beyond the volume, or a follower with no flight: nothing', () => {
  assert.deepEqual(kind().find([track(7, 3, 140), track(9, 9, 140)]), []);
  assert.deepEqual(kind().find([track(7, 3, 140), track(9, 12, 300)]), [], 'beyond 10 NM');
  assert.deepEqual(kind().find([track(9, 3, 140), track(8, 7, 220, 'F-16C')]), [], 'no flight for the follower');
});

test('review: an overflight high above the final is no leader', () => {
  const high = { ...track(7, 3, 140), alt: 6000 };
  assert.deepEqual(kind().find([high, track(9, 7, 220)]), []);
});

test('review: no airport elevation for the end: not monitored', () => {
  assert.deepEqual(kind({ missionData: () => ({ airports: [] }) }).find([track(7, 3, 140), track(9, 7, 220)]), []);
});
