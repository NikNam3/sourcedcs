/* A ship whose flight deck is worked, over the real store, measuring and queue of orders and a fake DCS (ship-steer.mjs).
 *   deckKit(more?)   `more` replaces keys of `deckPlan` · k.deck the fake (fake-dcs-deck.js) · k.pilots Map unit -> [f, r, put's options] each second
 *   k.values() deckJets' · k.side(no) one jet · k.names() those DCS shows · k.standing() those the facts have on deck · k.view() · k.recordOf(unit) */
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './ship-steer.mjs';
import { deckFile, steeredFile } from './ship-kit.mjs';
import { deckJet } from './ship-sea.mjs';

const require = createRequire(import.meta.url);
const { createFakeDeck } = require('./fake-dcs-deck.js');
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
