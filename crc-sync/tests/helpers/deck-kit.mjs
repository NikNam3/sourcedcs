/* A ship whose flight deck is worked, over the real store, measuring and queue of orders and a fake DCS (ship-steer.mjs).
 *   deckKit(more?)   `more` replaces keys of `deckPlan` · k.deck the fake (fake-dcs-deck.js) · k.pilots Map unit -> [f, r, put's options] each second
 *   rollingKit({ sides? })   her jets are aircraft of the mission too, over a fake hook: k.sides, k.at(side) where DCS has it, k.told(side), k.dcsHook, k.onSecondMore; k.putLate(unit, [f, r], late, more) a pilot's
 *                     aircraft that DCS looked at `late` seconds after the ship
 *   k.values() deckJets' · k.side(no) one jet · k.names() those DCS shows · k.standing() those the facts have on deck · k.view() · k.recordOf(unit) */
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './ship-steer.mjs';
import { deckFile, steeredFile } from './ship-kit.mjs';
import { deckJet, offset } from './ship-sea.mjs';
import { SHIP_UNIT } from './ship-watch.mjs';

const require = createRequire(import.meta.url);
const { createFakeDeck } = require('./fake-dcs-deck.js');
const { createGroundHook } = require('../../src/ground/hook.js');
const { createFakeDeckHook } = require('./fake-deck-hook.js');
const { deckView } = require('../../src/flight/ship/deck-view.js');

export const HORNET = 'FA-18C_hornet';

export function deckKit(more = {}) {
  const deck = createFakeDeck();
  const k = steerKit({ sky: deck, files: [deckFile(more, steeredFile({ orders: true }))] });
  const at = (f, r) => deckJet({ ...k.her(), courseDeg: k.her().headingDeg }, f, r);
  return Object.assign(k, { deck, values: () => k.fact('deckJets').values, side: (s) => k.values().jets[s], view: () => deckView(k.store.world(), SHIP, k.lookupsFor(), k.t.now), pilots: new Map(),
    records: () => Object.values(k.store.world().shipAircraft).filter(a => a.life.state === 'ACTIVE'), recordOf: (unit) => k.records().find(a => a.unit === unit),
    onSecond: () => { for (const [unit, [f, r, more2]] of k.pilots) k.put(unit, at(f, r), { type: HORNET, ...more2 }); },
    names: () => [...deck.objects.keys()].map(n => n.replace(`CRCDECK-${SHIP}-`, '')).sort(),
    standing: () => Object.keys(k.values().jets).filter(s => k.side(s).state === 'STANDING').sort() });
}

const SIDES = ['210', '403', '204', '314', '308', '103', '302', '321', '407', '316', '600', '602', '721', '405', '310', '100', '400', '410'];
const idOf = (side) => 1000 + Number(side);

export function rollingKit({ sides = SIDES, ...more } = {}) {
  const k = deckKit(more), dcs = createFakeDeckHook(), start = k.start, seconds = k.onSecond, { put } = k;
  for (const side of sides) k.deck.wing.set(side, idOf(side));
  let hook;
  k.onSecond = () => { seconds(); k.onSecondMore?.(); dcs.step(); hook.tick(); };
  k.start = () => {
    start();
    hook = createGroundHook({ evalHook: dcs.evalHook, linkUp: () => true, wallClock: { now: () => k.t.wall }, log: { info: () => {}, warn: (m, d) => k.logs.push(['warn', m, d]) } });
    k.decks.useHook(hook);
    return k;
  };
  k.putLate = (unit, [f, r], late, more = {}) => {
    const her = k.her(), then = { ...her, courseDeg: her.headingDeg }, sampledAt = k.t.now / 1000;
    k.units.get(SHIP_UNIT).sampledAt = sampledAt;
    put(unit, { ...deckJet({ ...then, ...offset(then, her.kt * 0.514444 * late, 0) }, f, r) }, { type: HORNET, sampledAt: sampledAt + late, ...more });
  };
  return Object.assign(k, { sides, dcsHook: dcs, idOf, at: (side) => dcs.at.get(idOf(side)), told: (side) => dcs.orders.filter(o => o.id === idOf(side)), apply: (input) => k.store.apply(input) });
}
