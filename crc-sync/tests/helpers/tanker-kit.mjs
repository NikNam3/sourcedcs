// A steered carrier with recovery tankers in a fake DCS (ship-steer.mjs, fake-dcs-tanker.js): the real records, measuring, steering and pilot.
//   const k = tankerKit({ tanker, … })     as steerKit; `tanker` replaces keys of the file's · k.start() again is a restart
//   k.sky                       the fake · k.tk(i) the i-th tanker in it · k.its(i) its record, null without one · k.flight(i)
//   k.plan(kind, inMin, more)   BRIDGE plans a window, its id · k.launchOn() PRIFLY opens CAT1
//   k.up({ inMin })             a window LAUNCH and a RECOVERY `inMin` after it; the tanker is up and SWEET
//   `stands`    [ahead, right] where DCS puts them on deck; a list of such: the spots in DCS's order, one for each it is told to leave out
//   `deckPlan`  replaces keys of her deck's (ship-kit.mjs deckFile); without it nobody works her deck · jet.stand = [ahead, right] puts it on deck
//   k.jet(side)                 a jet of a flight in the picture: { unit, id, flight, at }; `isFar` keeps it 12 NM abeam, commence(jet, nm) puts it on her final, moving
//   k.rel()                     the latest relation tanking · k.fromShip(i) { aheadNm, rightNm } of a tanker, on the course its pattern is laid on · k.asked(what) how many such orders
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './ship-steer.mjs';
import { steeredFile, tankerFile, deckFile, TANKER, cat } from './ship-kit.mjs';
import { deckJet, finalJet, offset } from './ship-sea.mjs';
import { MIN } from '../ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createFakeTankers } = require('./fake-dcs-tanker.js');
const { createTankers } = require('../../src/flight-runtime/ships/tanker/index.js');
const { framesOf } = require('../../src/ship/flown/frames.js');
const { windAt } = require('../../src/wind.js');
const { planeAt } = require('../../src/ship/plane.js');
const { openTankings } = require('../../src/flight/ship/tankers.js');

const RAD = Math.PI / 180;
export { SHIP, TANKER, MIN };

export function tankerKit({ tanker = {}, deckPlan = null, stands = [-100, 28], homeSec, wind = { fromDegTrue: 245, speedMps: 4.5 }, ...rest } = {}) {
  let k = null;
  const withDeck = (file) => (deckPlan ? deckFile(deckPlan, file) : file);
  const at = (s) => ({ ...s, courseDeg: s.headingDeg });
  const flow = { wind: { ...wind }, aloft: { at2000: wind, at8000: wind } };
  const sky = createFakeTankers({ her: () => k.her(), wind: windAt(flow, 762), homeSec, onDeck: (s, held) => deckJet(at(s), ...(Array.isArray(stands[0]) ? stands[held] : stands)), onFinal: (s, nm) => finalJet(at(s), nm) });
  const fly = ({ k: kit, directory, store, ships, steering, lookupsFor, orders, clock, wallClock, log }) => { const made = createTankers({ directory, store, ships, routeOf: steering.orderedRouteOf,
    trackStore: kit.trackStore, weather: () => kit.weather, convergenceAt: () => 0, lookupsFor, orders, clock, wallClock, log }); made.useHook(sky.hook); return made; };
  k = steerKit({ ...rest, wind, sky, fly, files: [withDeck(tankerFile({ orders: true, ...tanker }, steeredFile({ orders: true })))] });
  const nameOf = (i) => `CRCTKR-${SHIP}-${TANKER.aircraft[i].side}`;
  Object.assign(k, {
    sky, tk: (i = 0) => sky.plane(nameOf(i)),
    its: (i = 0) => k.jets().find(a => a.unit === k.tk(i)?.unit) ?? null,
    flight: (i = 0) => k.store.world().flights[k.its(i)?.flightId] ?? null,
    plan(kind, inMin, more = {}) {
      const before = new Set(k.fact('airPlan').values.windows.map(w => w.id));
      k.bridge('airPlan', 'add', { kind, startAt: k.t.now + inMin * MIN, minutes: 20, ...more });
      return k.fact('airPlan').values.windows.find(w => !before.has(w.id)).id;
    },
    window: (id) => k.fact('airPlan').values.windows.find(w => w.id === id),
    launchOn: () => k.as('CV_PRIFLY', cat(1), 'catapult', 'launch'),
    async until(is, min = 60) { for (let i = 0; i < min * 60; i++) { if (is()) return i; await k.sec(1); } throw new Error(`not in ${min} minutes: ${is}`); },
    async up({ inMin = 60, minutes = 20, tankers = 1 } = {}) {
      const launch = k.plan('LAUNCH', 25);
      const recovery = k.plan('RECOVERY', 25 + inMin, { tankers, minutes });
      await k.until(() => k.window(launch).state === 'OPEN' && k.ships.motionOf(SHIP)?.state === 'STEADY');
      k.launchOn();
      await k.until(() => k.its()?.facts.tanker.state === 'SWEET', 20);
      return { launch, recovery };
    },
    jet(side, unit = Number(side)) {
      const id = k.ok({ source: 'world', shipAircraft: { ship: SHIP, side, unit } }).cause.subjectId;
      const jet = { unit, id, nm: null, kt: 250 };
      k.moving.push(jet);
      return jet;
    },
    moving: [],
    commence(jet, nm) { Object.assign(jet, { nm }); k.ok({ source: 'world', subjectId: jet.id, fact: 'recovery', kind: 'seen', args: {} }); },
    flightOf: (jet) => k.store.world().shipAircraft[jet.id].flightId,
    rel: () => Object.values(k.store.world().relations).filter(r => r.kind === 'tanking').at(-1) ?? null,
    open: () => openTankings(k.store.world()),
    fromShip(i = 0) {
      const [s, p] = [k.her(), k.tk(i)];
      const axis = framesOf({ route: k.steering.orderedRouteOf(SHIP), her: at(s), now: k.t.now })(k.t.now).courseDeg;
      const { x, y } = planeAt(s).toXY(p);
      const [sin, cos] = [Math.sin(axis * RAD), Math.cos(axis * RAD)];
      return { aheadNm: x * sin + y * cos, rightNm: x * cos - y * sin };
    },
    asked: (what) => sky.asked.filter(a => a.what === what).length,
  });
  k.onSecond = () => {
    sky.step();
    for (const jet of k.moving) {
      if (jet.isFar) k.put(jet.unit, { ...offset(at(k.her()), 0, 22_000), altM: 2000, courseDeg: k.her().headingDeg, kt: 250, climbMs: 0 });
      if (jet.stand) k.put(jet.unit, deckJet(at(k.her()), ...jet.stand));
      if (jet.nm === null) continue;
      jet.nm -= (jet.nm > 10 ? jet.kt - k.her().kt : 150 - k.her().kt) / 3600;
      k.put(jet.unit, jet.nm > 0 ? { ...finalJet(at(k.her()), jet.nm), kt: jet.nm > 10 ? jet.kt : 150 } : jet.past ? jet.past() : { ...finalJet(at(k.her()), jet.nm), altM: 200, climbMs: 3 });
    }
    for (const u of [...k.units.keys()]) if (u > 9000 && ![...sky.planes.values()].some(p => p.unit === u)) k.gone(u);
    for (const p of sky.planes.values()) if (p.lat !== undefined) k.put(p.unit, { lat: p.lat, lon: p.lon, altM: p.altM, headingDeg: p.headingDeg, courseDeg: p.courseDeg, kt: p.kt, climbMs: p.climbMs ?? 0 }, { type: 'S-3B Tanker', name: `${p.name}-1`, callsign: p.callsign });
  };
  return k;
}
