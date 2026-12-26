// The escorts: their stations, the turns they make with the carrier, the paths they keep clear of (design §5, 5a; state page S; ADR 0221).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NOW, MIN, DECK_DEG, plan, windowOf, degBetween, nmBetween, bearingDeg, poseAt } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { stationAt, placeOf, minutesOff } = require('../src/ship/stations.js');
const { isInFairway, crossesFairway } = require('../src/ship/fairway.js');
const { steerEscort } = require('../src/ship/escort-steer.js');
const { axisAt } = require('../src/ship/route-reads.js');
const { projectPos } = require('../src/geo.js');

const S = (bearingDeg, nm, from = 'AXIS') => ({ bearingDeg, nm, from });
// the design's stations; how many there are is only this test's
const OPS = [S(271, 4.7), S(90, 4.7), S(147, 6), S(214, 6), S(16, 6.3), S(345, 6.2), S(38, 6.4), S(325, 5.9), S(180, 5)];
const COLUMN = [S(0, 2), S(180, 2), S(180, 4), S(180, 6), S(0, 4), S(0, 6), S(0, 8), S(0, 10), S(180, 8)];
const EVENTS = [windowOf('W1', 'LAUNCH', 30, 15), windowOf('W2', 'RECOVERY', 50, 20), windowOf('W3', 'LAUNCH', 120, 15)];
const first = plan({ windows: EVENTS });
const R = plan({ windows: EVENTS, axisDeg: first.legs[0].courseDeg });
const LEG = R.legs[0];
const bearing = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);

test('with the same course for flying all turn at the same moment, on the same track shifted', () => {
  for (const station of OPS) for (let at = LEG.closeAt - 2 * MIN; at < LEG.closeAt + 12 * MIN; at += MIN) {
    const guide = poseAt(R, at + 7500);
    const mine = stationAt(R, station, at);
    assert.ok(degBetween(mine.courseDeg, guide.courseDeg) < 2, `${mine.courseDeg} and ${guide.courseDeg}`);
    assert.ok(Math.abs(nmBetween(poseAt(R, at), mine) - station.nm) < 0.03);
    assert.ok(degBetween(bearing(poseAt(R, at), mine), LEG.courseDeg + station.bearingDeg) < 0.5, 'her true bearing stays');
  }
});

test('the plane guard stays astern in a turn', () => {
  for (let at = LEG.closeAt; at < LEG.closeAt + 6 * MIN; at += MIN) {
    const guide = poseAt(R, at);
    assert.ok(degBetween(bearing(guide, stationAt(R, S(165, 0.55, 'HEADING'), at)), guide.courseDeg + 165) < 0.5);
  }
});

test('an order given while the deck is open turns no escort early', () => {
  const now = LEG.closeAt - 1000;
  assert.ok(degBetween(stationAt(R, OPS[0], now + 3 * MIN, now).courseDeg, LEG.courseDeg) < 0.1);
  assert.equal(stationAt(R, OPS[0], R.segments.at(-1).toAt + MIN), null);
});

test('minutes to a station, near what was measured in DCS', () => {
  assert.equal(minutesOff(0.1), 0);
  for (const [nm, least, most] of [[1.6, 7, 9], [3, 14, 19], [5, 22, 26], [6, 28, 32]]) assert.ok(minutesOff(nm) >= least && minutesOff(nm) <= most, `${nm}: ${minutesOff(nm)}`);
});

test('the final and the departure path: no station of the design stands on one', () => {
  const guide = { lat: 35, lon: 34.8, courseDeg: 270 };
  for (const s of OPS) assert.equal(isInFairway(guide, DECK_DEG, placeOf(guide, 270, s)), false, JSON.stringify(s));
  assert.ok(isInFairway(guide, DECK_DEG, placeOf(guide, 270, S(171, 4))));
  assert.ok(isInFairway(guide, DECK_DEG, placeOf(guide, 270, S(0, 6))));
  const spot = (b, nm) => placeOf(guide, 270, S(b, nm));
  assert.ok(crossesFairway(guide, DECK_DEG, spot(214, 6), spot(147, 6)));
  assert.ok(crossesFairway(guide, DECK_DEG, spot(345, 6.2), spot(16, 6.3)));
  assert.equal(crossesFairway(guide, DECK_DEG, spot(214, 6), spot(271, 4.7)), false);
});

const shipAt = (at, p, more = {}) => ({ lat: p.lat, lon: p.lon, headingDeg: poseAt(R, at).courseDeg, kt: poseAt(R, at).kt, ...more });

test('while the deck is open nobody crosses: she runs beside the path until it closes', () => {
  const from = OPS[3];
  const q = (at) => ({ escort: shipAt(at, stationAt(R, from, at)), station: S(147, 7.5), others: [], route: R, now: at, deckDeg: DECK_DEG });
  const during = steerEscort(q(LEG.steadyAt + MIN));
  assert.equal(during.isWaiting, true);
  assert.ok(degBetween(during.courseDeg, LEG.courseDeg) < 0.1 && Math.abs(during.kt - LEG.kt) < 0.1);
  const after = steerEscort(q(LEG.closeAt + MIN));
  assert.equal(after.isWaiting, false);
  assert.ok(after.minutes > 20);
  assert.equal(steerEscort({ ...q(LEG.steadyAt + MIN), station: S(271, 4.7) }).isWaiting, false, 'a way that crosses nothing is sailed');
  assert.equal(steerEscort({ ...q(LEG.steadyAt), now: NOW - MIN }), null);
});

/** All escorts sailed as ships that turn and speed up no faster than DCS's, asked every ten seconds. */
function sail(route, stationsAt, toMin) {
  const ships = stationsAt(0).map(s => { const p = stationAt(route, s, NOW); return { ...p, headingDeg: p.courseDeg, kt: Math.max(4, p.kt), offNm: 0 }; });
  let nearest = { nm: Infinity };
  const seen = [];
  for (let at = NOW; at < NOW + toMin * MIN; at += 10_000) {
    const guide = poseAt(route, at);
    const orders = ships.map((escort, i) => steerEscort({ escort, station: stationsAt((at - NOW) / MIN)[i], others: [{ ...guide, isGuide: true }, ...ships.filter(o => o !== escort)], route, now: at, deckDeg: DECK_DEG }));
    ships.forEach((s, i) => {
      const o = orders[i];
      const by = ((o.courseDeg - s.headingDeg) % 360 + 540) % 360 - 180;
      s.headingDeg += Math.max(-10, Math.min(10, by)); // 60 degrees a minute, 0.25 NM at 15 kt
      s.kt += Math.max(-4.5, Math.min(4.5, o.kt - s.kt)); // 27 kt a minute, the cruiser's
      [s.lat, s.lon] = projectPos(s.lat, s.lon, s.headingDeg, s.kt / 360 * 1852);
      s.offNm = o.offNm;
      s.isWaiting = o.isWaiting;
    });
    const all = [poseAt(route, at + 10_000), ...ships];
    all.forEach((a, i) => all.slice(i + 1).forEach((b, k) => { const nm = nmBetween(a, b); if (nm < nearest.nm) nearest = { nm, min: (at - NOW) / MIN, who: [i, i + 1 + k] }; }));
    seen.push({ min: (at - NOW) / MIN, off: Math.max(...ships.map(s => s.offNm)), guide: all[0], places: ships.map(s => ({ lat: s.lat, lon: s.lon })) });
  }
  return { nearest, seen };
}

test('two hours of flight operations: in station all the time', () => {
  const { nearest, seen } = sail(R, () => OPS, 135);
  assert.ok(Math.max(...seen.map(s => s.off)) < 0.3, `${Math.max(...seen.map(s => s.off))}`);
  assert.ok(nearest.nm > 2, JSON.stringify(nearest));
});

test('column and back: they keep apart, are in station within half an hour, and nobody comes onto a path under an open deck', () => {
  const { nearest, seen } = sail(R, (min) => (min >= 71 && min < 100 ? COLUMN : OPS), 170);
  assert.ok(nearest.nm > 0.5, JSON.stringify(nearest));
  assert.ok(seen.find(s => s.min > 99).off < 0.4, `${seen.find(s => s.min > 99).off}`);
  assert.ok(seen.at(-1).off < 0.4, `${seen.at(-1).off}`);
  const isOpen = (min) => Object.values(R.windows).some(w => NOW + min * MIN >= w.startAt && NOW + min * MIN < w.endAt);
  seen.slice(1).forEach((s, k) => s.places.forEach((p, i) => {
    if (!isOpen(s.min) || !isInFairway(s.guide, DECK_DEG, p)) return;
    assert.ok(isInFairway(seen[k].guide, DECK_DEG, seen[k].places[i]), `ship ${i} comes onto a path at ${s.min}`);
  }));
});

test('a new formation ordered under an open deck: who would cross waits, and goes when it closes', () => {
  const swapped = OPS.map((s, i) => (i === 2 ? OPS[3] : i === 3 ? OPS[2] : s)); // the two astern change sides
  const { nearest, seen } = sail(R, (min) => (min >= 40 ? swapped : OPS), 118);
  for (const s of seen.filter(x => x.min >= 40 && x.min < 69)) {
    const side = (i) => Math.sin((bearing(s.guide, s.places[i]) - LEG.courseDeg) * Math.PI / 180);
    assert.ok(side(2) > 0 && side(3) < 0, `crossed at ${s.min}`);
  }
  assert.ok(seen.at(-1).off < 0.4, `${seen.at(-1).off}`);
  assert.ok(nearest.nm > 0.4, JSON.stringify(nearest)); // two that change places meet head on: 0.47, the push is a soft one
});

test('a formation that goes round to a new course is there when the deck opens', () => {
  const other = plan({ windows: EVENTS, axisDeg: LEG.courseDeg + 40 });
  assert.ok(degBetween(axisAt(other, NOW), LEG.courseDeg + 40) < 1e-6);
  const { nearest, seen } = sail(other, () => OPS, 45);
  assert.ok(seen.find(s => s.min >= 30).off < 0.3, `${seen.find(s => s.min >= 30).off}`);
  assert.ok(nearest.nm > 1, JSON.stringify(nearest));
});
