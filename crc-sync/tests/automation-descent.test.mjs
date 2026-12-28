// The automatic Center gives no altitude the pilot is unable to take, and gives another after one it refused (automation/arrival-duties.js,
// arrival-picture.js; traffic/limits.js): an F-16 told 8,000 ft beside a peak stayed at 18,660 ft down to the final on 2026-12-28.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { arrivalDuty } = require('../src/automation/arrival-duties.js');
const { createArrivalPicture } = require('../src/automation/arrival-picture.js');
const { limitedOn } = require('../src/traffic/limits.js');

const START = { name: 'LO', fix: 'QALOO', minFt: 8000, lat: 36.6, lon: 32, hold: null };
const PEAK = { lat: 37.05, lon: 32.04 }; // beside the way, between the points looked at every 2 NM
const groundFt = (lat, lon) => (Math.hypot(lat - PEAK.lat, lon - PEAK.lon) < 0.012 ? 7402 : 3000);
const directory = { endsOfField: () => ['QQQQ/05', 'QQQQ/23'], endGeometry: () => ({ threshold: { lat: 36.5, lon: 32.2 } }), runwayOwner: () => 'QLC', facilityOf: () => 'QQQ', positionsOf: () => [], roleOf: () => null };
const PLACE = { lat: 37.06, lon: 32 };

const factsOf = (alt, version, state = 'ROUTE') => ({ control: { state: 'HELD', values: { holder: 'CTR' } }, surface: { state: 'AIRBORNE', values: {} }, frequency: { state: 'ON_FREQUENCY', values: { position: 'CTR' } },
  lateral: { state, values: { hold: null } }, clearance: { values: {} }, vertical: { version, values: { alt } } });

function enters({ alt, version = 1, levelFt, place = PLACE, limited = null }) {
  const track = { ...place, altFt: levelFt, groundSpeedKt: 480, courseDeg: 180, landsAt: 'QQQQ', refusedEnds: ['QQQQ/23'], limited };
  const flight = { id: 'f1', life: { state: 'ACTIVE' }, facts: factsOf(alt, version) };
  const lookups = { aircraft: () => track, fieldOf: () => null, procedure: () => ({ starts: [START], missed: { climbFt: 3000 } }), weather: () => null, places: {} };
  const picture = createArrivalPicture({ directory, whoWorks: () => 'AUTOMATIC', pointOf: () => START, groundFt })
    .of({ flight, field: 'QQQQ', track, items: [], world: { flights: { f1: flight }, places: {} }, lookups, startName: 'LO', now: 0 });
  return arrivalDuty({ pos: 'CTR', now: 0, lostS: null, requests: [], offers: () => false, way: () => ({ next: null }), picture, flight })?.enter ?? null;
}

const refusal = (alt, version, levelFt) => limitedOn({ ...PLACE, levelFt }, factsOf(alt, version), alt * 100, { groundFt });

test('beside a peak it gives the lowest its pilot takes, never less', () => {
  const given = enters({ alt: 170, levelFt: 17000 });
  assert.ok(Number(given) * 100 >= 8402, `gave ${given}`);
  assert.equal(refusal(Number(given), 2, 17000).altitude.keepFt, null, 'its pilot takes it');
});

test('one that kept its level is told again: lower than it is, and no approach from up there', () => {
  const limited = refusal(80, 3, 18660);
  assert.equal(limited.altitude.keepFt, 18660);
  const given = enters({ alt: 80, version: 3, levelFt: 18660, limited });
  assert.match(given, /^\d{3}$/);
  assert.ok(Number(given) > 80 && Number(given) < 186, `gave ${given}`);
  assert.equal(enters({ alt: 80, version: 3, levelFt: 18660, limited, place: { lat: 36.9, lon: 32 } }), '080', 'clear of the peak: the altitude of the start');
});

test('a refusal of an earlier altitude counts no longer', () => {
  const place = { lat: 36.9, lon: 32 };
  assert.match(enters({ alt: 80, version: 4, levelFt: 8000, limited: refusal(80, 3, 18660), place }), /ILS QQQQ\/05$/);
});
