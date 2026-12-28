'use strict';

// The hangar below a flight deck (docs/adr/0229): where a jet stands there and how it gets to an elevator and away from it. Pure; a Deck is room.js's.
// A jet below (HANGAR, or OUT: a pilot has it) stands `at` a place of plan.hangar. With a `lift` it belongs to that elevator: `isBelow` it is to roll off, else on.
// One rolls at a time, the elevator waits. Without a way it is put there at once: an elevator that never came up again would be worse.
//   hangarInputs(deck, now, look) -> [[kind, args]]   of deckJets: `stow` one that has no place yet, `rolled` it is there, `roll` the next one
//                            `look(side, to)` has { way } for it, or null: not yet found (thoughts.js looks beside the server's work)
//   wayTo(deck, side, to)    that way, or null: there is none
//   isLiftDone(deck, no)     nobody has to roll any more for the elevator that is down

const G = require('./geometry.js');
const W = require('./way.js');

const APART_M = 8;
const at = ([f, r, h]) => ({ f, r, h });
const isDown = (j) => j.state === 'HANGAR' || j.state === 'OUT';
const goalOf = (j) => j.to ?? j.at;

const below = (deck) => Object.entries(deck.jets).filter(([, j]) => isDown(j));
const waitingFor = (deck, no) => below(deck).filter(([, j]) => j.lift === no);
const isLiftDone = (deck, no) => waitingFor(deck, no).length === 0;

/** The first place nobody has; seventeen in all. */
function freePlace(deck, side) {
  const taken = below(deck).filter(([s, j]) => s !== side && goalOf(j)).map(([, j]) => goalOf(j));
  return deck.plan.hangar.places.map(at).find(p => taken.every(q => G.gap(p, q) >= APART_M)) ?? null;
}

function liftPlace(deck, no, side) {
  const riding = Object.entries(deck.jets).filter(([s, j]) => s !== side && j.state === 'RIDING' && j.lift === no).map(([, j]) => j.at);
  return deck.plan.elevators[no].places.map(n => G.placeAt(deck.plan, n)).find(p => riding.every(q => G.gap(p, q) >= APART_M)) ?? null;
}

function wayTo(deck, side, to) {
  const jet = deck.jets[side], others = [...below(deck).filter(([s, j]) => s !== side && j.at), ...Object.entries(deck.jets).filter(([, j]) => j.state === 'RIDING' && deck.lifts[j.lift].state === 'AT_HANGAR')].map(([, j]) => ({ ...j.at, type: j.type }));
  return W.findWay({ plan: deck.plan.hangar, from: jet.at, to, type: jet.type, others, isShut: (p) => isOverHole(deck, p) });
}
/** On an elevator that is not down there is no floor. */
const isOverHole = (deck, p) => Object.entries(deck.plan.elevators).some(([no, { places }]) => deck.lifts[no].state !== 'AT_HANGAR' && places.some(n => G.gap(G.placeAt(deck.plan, n), p) < 11));

function hangarInputs(deck, now, look = (side, to) => ({ way: wayTo(deck, side, to) })) {
  const homeless = below(deck).find(([, j]) => j.at === null);
  if (homeless) { const place = freePlace(deck, homeless[0]); if (place) return [['stow', { side: homeless[0], at: place }]]; }
  const rolling = below(deck).find(([, j]) => j.since !== null);
  if (rolling) {
    const [side, jet] = rolling, isThere = deck.towed[side]?.isThere ?? now >= jet.since + W.towedMs(W.wayOf(jet));
    return isThere ? [['rolled', { side }]] : [];
  }
  const no = Object.keys(deck.lifts).find(n => deck.lifts[n].state === 'AT_HANGAR' && !isLiftDone(deck, n));
  if (no === undefined) return [];
  const [side, jet] = waitingFor(deck, no)[0], to = jet.isBelow ? freePlace(deck, side) : liftPlace(deck, no, side);
  if (!to) return [['rolled', { side }]];
  const found = jet.at ? look(side, to) : { way: null };
  return found ? [['roll', { side, to, way: found.way }]] : [];
}

module.exports = { hangarInputs, wayTo, isLiftDone };
