// A steered carrier with the rescue helicopter in a fake DCS (ship-steer.mjs, fake-dcs-rescue.js): the real windows, measuring, steering, deck and pilot.
//   const k = rescueKit({ rescue })     as steerKit; `rescue` replaces keys of the file's · k.start() again is a restart
//   k.sky          the fake, k.sky.it the helicopter in it or null · k.asked(what) how many such orders · k.said(why) whether the log has it
//   k.plan(kind, inMin, minutes)   BRIDGE plans a window, its id · k.window(id) · k.until(is, min)
//   k.fromShip()   { aheadNm, rightNm } of it, on the course its pattern is laid on · k.cold(side) a jet of the wing · k.stand(unit, f, r) a player there from now on, k.leave(unit)
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './ship-steer.mjs';
import { steeredFile, deckFile, rescueFile } from './ship-kit.mjs';
import { deckJet } from './ship-sea.mjs';
import { MIN } from '../ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createFakeRescue } = require('./fake-dcs-rescue.js');
const { createRescue } = require('../../src/flight-runtime/ships/rescue/index.js');
const { framesOf } = require('../../src/ship/flown/frames.js');
const { planeAt } = require('../../src/ship/plane.js');
const { windAt } = require('../../src/wind.js');
const PLANS = require('../../src/flight/ship/deck/plans/index.js');

const RAD = Math.PI / 180;
export { SHIP, MIN };

export function rescueKit({ rescue = {}, wind = { fromDegTrue: 245, speedMps: 4.5 } } = {}) {
  let k = null;
  const at = (s) => ({ ...s, courseDeg: s.headingDeg });
  const sky = createFakeRescue({ her: () => k.her(), wind: windAt({ wind, aloft: { at2000: wind, at8000: wind } }, 91), spots: PLANS.NIMITZ.helicopters.spots, isTaken: (f, r) => Object.values(k.fact('deckJets').values.jets).some(j => j.state === 'STANDING' && Math.hypot(j.at.f - f, j.at.r - r) < 9), onDeck: (s, f, r) => deckJet(at(s), f, r) });
  const fly = ({ k: kit, directory, store, ships, steering, lookupsFor, orders, clock, wallClock, log }) => {
    kit.rescue = createRescue({ directory, store, ships, routeOf: steering.orderedRouteOf, trackStore: kit.trackStore, weather: () => kit.weather, convergenceAt: () => 0, lookupsFor, orders, clock, wallClock, log });
    return null;
  };
  k = steerKit({ wind, sky, fly, files: [rescueFile({ orders: true, ...rescue }, deckFile({}, steeredFile({ orders: true })))] });
  const players = new Map();
  Object.assign(k, {
    sky,
    asked: (what) => sky.asked.filter(a => a === what).length,
    said: (why) => k.logs.some(([, , d]) => d?.why === why),
    plan(kind, inMin, minutes = 20) {
      const before = new Set(k.fact('airPlan').values.windows.map(w => w.id));
      k.bridge('airPlan', 'add', { kind, startAt: k.t.now + inMin * MIN, minutes });
      return k.fact('airPlan').values.windows.find(w => !before.has(w.id)).id;
    },
    window: (id) => k.fact('airPlan').values.windows.find(w => w.id === id),
    async until(is, min = 60) { for (let i = 0; i < min * 60; i++) { if (is()) return i; await k.sec(1); } throw new Error(`not in ${min} minutes: ${is}`); },
    fromShip() {
      const [s, p] = [k.her(), sky.it];
      const axis = framesOf({ route: k.steering.orderedRouteOf(SHIP), her: at(s), now: k.t.now })(k.t.now).courseDeg;
      const { x, y } = planeAt(s).toXY(p);
      const [sin, cos] = [Math.sin(axis * RAD), Math.cos(axis * RAD)];
      return { aheadNm: x * sin + y * cos, rightNm: x * cos - y * sin };
    },
    cold: (side) => k.fact('deckJets').values.jets[side],
    stand: (unit, f, r) => players.set(unit, [f, r]),
    leave: (unit) => { players.delete(unit); k.gone(unit); },
  });
  k.onSecond = () => {
    sky.step();
    for (const [unit, place] of players) k.put(unit, deckJet(at(k.her()), ...place));
    for (const u of [...k.units.keys()]) if (u > 9500 && u !== sky.it?.unit) k.gone(u);
    const p = sky.it;
    if (p?.lat !== undefined) k.put(p.unit, { lat: p.lat, lon: p.lon, altM: p.altM, headingDeg: p.headingDeg, courseDeg: p.courseDeg, kt: p.kt }, { category: 2, type: 'SH-60B', name: `${p.name}-1` });
  };
  return k;
}
