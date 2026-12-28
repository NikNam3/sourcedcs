// After a go-around the automatic Center brings the aircraft in again, wherever it holds (automation/arrival-duties.js, arrival-picture.js):
// two of them held for good, and everybody behind them, until 2026-12-27.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { arrivalDuty } = require('../src/automation/arrival-duties.js');
const { createArrivalPicture } = require('../src/automation/arrival-picture.js');

const START = { name: 'HI', fix: 'QAHII', minFt: 5000, hold: null };
const picture = (more) => ({ approach: { type: 'ILS', runwayEnd: 'QQQQ/05' }, start: START, missedFt: 3000, nmToStart: 32, nmToField: 30, minutesToStart: 8, holdSide: 'N', before: 0, isBusy: false,
  levelFt: 5000, assignedFt: 5000, aboveOthersFt: 0, highestGroundFt: 1000, approachPos: null, towerPos: null, landedS: Infinity, misses: 1, cruiseFt: null, backWay: [], ...more });
const typed = (state, more, hold = null) => arrivalDuty({ pos: 'CTR', now: 0, lostS: null, requests: [], offers: () => false, way: () => ({ next: null }), picture: picture(more),
  flight: { facts: { control: { state: 'HELD', values: { holder: 'CTR' } }, surface: { state: 'AIRBORNE' }, frequency: { state: 'ON_FREQUENCY', values: { position: 'CTR' } }, lateral: { state, values: { hold } } } } })?.enter ?? null;
const HELD = { fix: 'QAHII', dir: 'N', turns: 'R', efc: 60 * 60_000 };

test('a missed approach whose hold lies far from the start is cleared again from there, over the ground on the way', () => {
  assert.equal(typed('MISSED_APPROACH', {}), 'QAHII HI ILS QQQQ/05');
  assert.equal(typed('MISSED_APPROACH', { highestGroundFt: null }), 'QAHII HI ILS QQQQ/05');
  assert.equal(typed('MISSED_APPROACH', { highestGroundFt: 4600 }), '070', 'an altitude above the ground on the way');
  assert.equal(typed('MISSED_APPROACH', { highestGroundFt: 4600, assignedFt: 7000, levelFt: 3000 }), 'QAHII HI ILS QQQQ/05', 'it flies the published altitude until then');
  assert.notEqual(typed('MISSED_APPROACH', { levelFt: 1500 }), 'QAHII HI ILS QQQQ/05', 'the published climb first');
  assert.notEqual(typed('MISSED_APPROACH', { before: 1 }), 'QAHII HI ILS QQQQ/05', 'in its turn');
  assert.equal(typed('MISSED_APPROACH', { levelFt: 4895, missedFt: 5000 }), 'QAHII HI ILS QQQQ/05', 'its true height is not what it reads');
  assert.equal(typed('ROUTE', {}), null, 'any other comes nearer first');
});

test('one that holds too low for the start climbs to it', () => {
  assert.equal(typed('HOLDING', { nmToStart: 4, assignedFt: 4000, levelFt: 4000 }, HELD), '050');
  assert.equal(typed('HOLDING', { nmToStart: 4 }, HELD), 'QAHII HI ILS QQQQ/05');
});

test('the start after a go-around: the outer one, or the lowest for one that holds too low with others above it', () => {
  const at = (altFt, more) => ({ lat: 35, lon: 32, altFt, groundSpeedKt: 250, courseDeg: 0, landsAt: 'QQQQ', refusedEnds: ['QQQQ/23'], ...more });
  const starts = [{ name: 'LO', fix: 'QALOO', minFt: 4000, lat: 35.1, lon: 32 }, { name: 'HI', fix: 'QAHII', minFt: 8000, lat: 35, lon: 32.1 }];
  const flight = (id, state, alt) => ({ id, life: { state: 'ACTIVE' }, facts: { lateral: { state, values: {} }, vertical: { values: { alt } }, surface: { state: 'AIRBORNE' }, clearance: { values: {} } } });
  const directory = { endsOfField: () => ['QQQQ/05', 'QQQQ/23'], endGeometry: () => ({ threshold: { lat: 35.3, lon: 32 } }), runwayOwner: () => 'QLC', facilityOf: () => 'QQQ', positionsOf: () => [], roleOf: () => null };
  const wentAround = [{ source: 'world', at: 0, changes: [{ ref: { type: 'fact', fact: 'lateral' }, from: { state: 'APPROACH_CLEARED' }, to: { state: 'MISSED_APPROACH' } }] }];
  const startOf = (state, alt, others) => {
    const mine = flight('f1', state, alt);
    const flights = { f1: mine }; const tracks = { f1: at(alt * 100) };
    others.forEach(([ft, more], i) => { flights[`f${i + 2}`] = flight(`f${i + 2}`, 'HOLDING', ft / 100); tracks[`f${i + 2}`] = at(ft, more); });
    const world = { flights, places: {} };
    const lookups = { aircraft: (id) => tracks[id], fieldOf: () => null, procedure: () => ({ starts, missed: { climbFt: 3000 } }), weather: () => null, places: {} };
    return createArrivalPicture({ directory, whoWorks: () => 'AUTO', pointOf: (n) => starts.find(s => s.fix === n) ?? null, groundFt: () => null })
      .of({ flight: mine, field: 'QQQQ', track: tracks.f1, items: wentAround, world, lookups, startName: 'LO', now: 0 }).start?.name;
  };
  assert.equal(startOf('HOLDING', 40, []), 'HI');
  assert.equal(startOf('HOLDING', 40, [[5000]]), 'LO', 'no climb through who is above');
  assert.equal(startOf('HOLDING', 40, [[9500]]), 'HI', 'nobody in the way up');
  assert.equal(startOf('HOLDING', 40, [[5000, { lat: 37 }]]), 'HI', 'far away');
  assert.equal(startOf('HOLDING', 80, [[9000]]), 'HI');
  assert.equal(startOf('MISSED_APPROACH', 40, [[5000]]), 'HI');
});

test('gone around on one end and brought in to the other: it climbs to the altitude of the missed approach it flies', () => {
  const at = { lat: 35.1, lon: 32, altFt: 3500, groundSpeedKt: 250, courseDeg: 0, landsAt: 'QQQQ', refusedEnds: ['QQQQ/23'] };
  const start = { name: 'HI', fix: 'QAHII', minFt: 8000, lat: 35, lon: 32.1, hold: null };
  const facts = { control: { state: 'HELD', values: { holder: 'CTR' } }, surface: { state: 'AIRBORNE', values: {} }, frequency: { state: 'ON_FREQUENCY', values: { position: 'CTR' } }, clearance: { values: {} },
    lateral: { state: 'MISSED_APPROACH', values: { approach: { type: 'ILS', runwayEnd: 'QQQQ/23' } } }, vertical: { version: 1, values: { alt: 80 } } };
  const flight = { id: 'f1', life: { state: 'ACTIVE' }, facts };
  const directory = { endsOfField: () => ['QQQQ/05', 'QQQQ/23'], endGeometry: () => ({ threshold: { lat: 35.3, lon: 32 } }), runwayOwner: () => 'QLC', facilityOf: () => 'QQQ', positionsOf: () => [], roleOf: () => null };
  const lookups = { aircraft: () => at, fieldOf: () => null, procedure: (_, end) => ({ starts: [start], missed: { climbFt: end === 'QQQQ/23' ? 3500 : 5000 } }), weather: () => null, places: {} };
  const made = createArrivalPicture({ directory, whoWorks: () => 'AUTO', pointOf: () => start, groundFt: () => null })
    .of({ flight, field: 'QQQQ', track: at, items: [], world: { flights: { f1: flight }, places: {} }, lookups, startName: 'HI', now: 0 });
  assert.equal(arrivalDuty({ pos: 'CTR', now: 0, lostS: null, requests: [], offers: () => false, way: () => ({ next: null }), picture: made, flight })?.enter, 'QAHII HI ILS QQQQ/05');
});
