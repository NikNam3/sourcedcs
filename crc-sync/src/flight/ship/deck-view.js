'use strict';

// What HANDLER is shown of the deck beside its facts (deckJets, deckCrew), worked out each second and stored nowhere. Pure.
//   deckView(world, ship, lookups, now) -> null: nobody works her deck here (no `deckPlan` in the file), else
//     isWorked   DCS shows her cold jets (`orders`)
//     units      [{ id, side, type, f, r, h }]   the aircraft with a pilot on deck; `type` flight/ship/deck/types.js's, or null
//     next       { FA18, F14 }   the spot DCS puts the next one on, null: none is free · landing  { f, r, h } where the next one that lands parks, or null
//     wants      LAUNCH, RECOVERY, BOTH or null: what the next window needs
//     minutes    { LAUNCH, RECOVERY, BOTH }   how long that respot takes from now
//     minutesLeft   until the tows ordered are done · late  [{ window, readyAt }] the windows for which the deck is not set in time (deck-late.js)
//     area       [name]   who stands in the landing area · inWay  [side] of the jets where players taxi, without those HANDLER put there
//     catapults  { number: { blocked: [name], by: name|null } }
//                a name is a side number (the rescue helicopter's too); of a pilot who has none yet the id of his ship aircraft; JET: no record of it
//     lifts      { number: { by: [name], over: [name], isShut, isKept } }   who stands on an elevator or over its opening or is towed to it, who keeps it from moving now, and what else keeps it (deck/lifts.js liftUse, tows.js keepsLift)
//     tows       { side: [[f, r], …] } the way of each tow · moving  { side: { f, r, h, done } } where each is on it, `done` 0 to 1 · waits  [side] of the tows that do not move: not begun, or held on their way
//     noWay      { side: [name] } of those that wait, the ones for which there is no way, and who is in it ([]: nobody alone) · troubled  [{ work: TOW|FUEL|ARM, side }] broken off again and again · proposed  { aircraft id: catapult id } (deck-launch.js)

const R = require('./deck/room.js');
const G = require('./deck/geometry.js');
const T = require('./deck/tows.js');
const L = require('./deck/lifts.js');
const W = require('./deck/way.js');
const { typeOf } = require('./deck/types.js');
const { deckUse } = require('./deck-use.js');
const { deckLate } = require('./deck-late.js');
const { deckWants } = require('./deck-wants.js');
const { proposedCatapults } = require('./deck-launch.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const NO_MINUTES = Object.freeze({ LAUNCH: null, RECOVERY: null, BOTH: null }); // not worked out yet
const tenth = (v) => Number(v.toFixed(1));
const rounded = ({ f, r, h }) => ({ f: tenth(f), r: tenth(r), h: Math.round(h) });

/** The work at a jet that was broken off three times or more (crew/schedule.js): it is tried again, but somebody has to look. */
function troubledIn(crew) {
  return Object.entries(crew?.tries ?? {}).filter(([, t]) => t.isForHandler).map(([id]) => ({ id, m: /^([TUL])(.+)$/.exec(id) })).filter(x => x.m).map(({ m }) => ({ work: { T: 'TOW', U: 'FUEL', L: 'ARM' }[m[1]], side: m[2] }));
}

function deckView(world, ship, lookups, now) {
  const handled = lookups.deckPlanOf(ship);
  if (!handled) return null;
  const deck = R.deckOf(world, ship, lookups), { plan } = handled, seen = lookups.deckUnits(ship).here;
  const all = deck ?? { plan, ...world.places[ship].facts.deckJets.values, units: seen };
  const byUnit = new Map(shipAircraftOf(world, ship).filter(a => a.unit !== null).map(a => [a.unit, a]));
  const nameOf = ({ side, unit, catapult, lift }) => (catapult ? `CAT ${catapult}` : lift ? `EL ${lift}` : null) ?? side ?? byUnit.get(unit)?.side ?? byUnit.get(unit)?.id ?? Object.keys(all.jets).find(s => all.jets[s].unit === unit) ?? 'JET';
  const use = deck && deckUse(world, ship, lookups), think = (question, args) => lookups.deckThought(ship, question, deck, args, { isOldGood: true });
  const isWaiting = deck !== null && Object.values(deck.jets).some(j => j.queue !== null);
  const [free] = R.landingRoom(all), waiting = Object.entries(all.jets).filter(([, j]) => j.queue !== null || j.state === 'TOWED').map(([side, j]) => ({ side, to: j.to }));
  return {
    isWorked: deck !== null,
    units: seen.map(u => ({ id: byUnit.get(u.unit)?.id ?? null, side: byUnit.get(u.unit)?.side ?? null, type: typeOf(u.type), ...rounded(u) })),
    next: { FA18: R.nextSpot(all, 'FA18'), F14: R.nextSpot(all, 'F14') }, landing: free ? rounded(free) : null, wants: deckWants(world, ship),
    minutes: (deck && think('minutes', {})) ?? NO_MINUTES,
    minutesLeft: deck ? Math.ceil(T.minutesFor(deck, waiting)) : 0, late: deck ? deckLate(world, ship, deck, now, kinds => think('series', { kinds })) : [],
    area: R.inLandingArea(all).map(nameOf), inWay: (deck && think('inWay', {})) ?? [],
    catapults: Object.fromEntries(Object.keys(plan.catapults).map((no) => { const { blocked, by } = R.onCatapult(all, no); return [no, { blocked: blocked.map(nameOf), by: by === null ? null : nameOf({ unit: by }) }]; })),
    lifts: Object.fromEntries(Object.keys(deck?.lifts ?? {}).map((no) => { const { by, ...more } = L.liftUse(deck, use, no); return [no, { by: by.map(nameOf), over: T.keepsLift(deck, no, now).map(nameOf), ...more }]; })),
    tows: Object.fromEntries(Object.entries(all.jets).filter(([, j]) => j.state === 'TOWED').map(([side, j]) => [side, W.wayOf(j).flat().filter((_, i, all) => i % 4 === 0 || i === all.length - 1).map(p => [tenth(p.f), tenth(p.r)])])),
    moving: Object.fromEntries(Object.keys(deck?.jets ?? {}).filter(side => deck.jets[side].state === 'TOWED').map((side) => { const at = T.underWay(deck, side, now); return [side, { ...rounded(at), done: Number(at.done.toFixed(3)) }]; })),
    waits: Object.keys(all.jets).filter(side => all.jets[side].queue !== null || all.towed?.[side]?.isHeld),
    noWay: Object.fromEntries(Object.entries((isWaiting && think('blockers', { use })) || {}).filter(([side]) => all.jets[side].queue !== null).map(([side, by]) => [side, by.map(nameOf)])),
    proposed: proposedCatapults(world, ship, lookups), troubled: troubledIn(deck?.crew ?? null),
  };
}

module.exports = { deckView };
