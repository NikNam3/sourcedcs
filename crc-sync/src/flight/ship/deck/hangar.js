'use strict';

// The hangar below a flight deck (docs/adr/0229): where a jet stands there and how it gets to an elevator and away from it. Pure; a Deck is room.js's.
// A jet below (HANGAR, or OUT: a pilot has it) stands `at` a place of plan.hangar. With a `lift` it belongs to that elevator: `isBelow` it is to roll off, else on.
// Several roll at once where none comes near another, for one elevator or for two; an elevator waits until all of its own are there. Where nobody rolls and there is no way it is put there at once: an elevator
// that never came up again would be worse.
//   hangarInputs(deck, now, look) -> [[kind, args]]   of deckJets: `stow` one that has no place yet, `rolled` it is there, `roll` the next one
//                            `look()` is nextRoll(deck, now), or null: not yet found (thoughts.js looks beside the server's work)
//   nextRoll(deck, now)      { side, to, way } the next that can roll, { side: null }: none before one of those under way is there
//   isLiftDone(deck, no)     nobody has to roll any more for the elevator that is down

const G = require('./geometry.js');
const W = require('./way.js');
const { findOnce } = require('./no-way.js');

const APART_M = 8;
const at = ([f, r, h]) => ({ f, r, h });
const isDown = (j) => j.state === 'HANGAR' || j.state === 'OUT';
const goalOf = (j) => j.to ?? j.at;

const below = (deck) => Object.entries(deck.jets).filter(([, j]) => isDown(j));
/** Those that roll off first: the others need their places. */
const waitingFor = (deck, no) => below(deck).filter(([, j]) => j.lift === no).sort(([, a], [, b]) => b.isBelow - a.isBelow);
const isLiftDone = (deck, no) => waitingFor(deck, no).length === 0;

/** The first place nobody has; seventeen in all. */
function freePlace(deck, side) {
  const taken = below(deck).filter(([s, j]) => s !== side && goalOf(j)).map(([, j]) => goalOf(j));
  return deck.plan.hangar.places.map(at).find(p => taken.every(q => G.gap(p, q) >= APART_M)) ?? null;
}

function liftPlace(deck, no, side) {
  const taken = Object.entries(deck.jets).filter(([s, j]) => s !== side && j.lift === no && (j.state === 'RIDING' || isRolling(j))).map(([, j]) => goalOf(j));
  return deck.plan.elevators[no].places.map(n => G.placeAt(deck.plan, n)).find(p => taken.every(q => G.gap(p, q) >= APART_M)) ?? null;
}

const isRolling = (j) => j.state === 'HANGAR' && j.since !== null;
const alongOf = (deck, side, now) => deck.towed[side]?.alongM ?? W.alongAfter(W.wayOf(deck.jets[side]), now - deck.jets[side].since);

function wayTo(deck, side, to, now) {
  const { type, at: from, lift } = deck.jets[side], all = below(deck).filter(([s, j]) => s !== side && j.at), rolling = all.filter(([, j]) => isRolling(j));
  const riding = Object.values(deck.jets).filter(j => j.state === 'RIDING' && deck.lifts[j.lift].state === 'AT_HANGAR'), others = [...all.map(([, j]) => ({ ...goalOf(j), type: j.type })), ...riding.map(j => ({ ...j.at, type: j.type }))];
  return findOnce({ plan: deck.plan.hangar, from, to, type, others, towed: rolling.map(([s, j]) => ({ legs: W.wayOf(j), alongM: alongOf(deck, s, now) })), isShut: (p) => isOverHole(deck, p, lift) }, ['hangar', lift]);
}
/** On an elevator that is not down there is no floor, and one it does not go to may go up. */
const isOverHole = (deck, p, its) => Object.entries(deck.plan.elevators).some(([no, { places }]) => (no !== its || deck.lifts[no].state !== 'AT_HANGAR') && places.some(n => G.gap(G.placeAt(deck.plan, n), p) < 11));

/** Those that can roll now: the first that waits for each elevator that is down. */
const nextOnes = (deck) => Object.keys(deck.lifts).filter(no => deck.lifts[no].state === 'AT_HANGAR').flatMap((no) => {
  const next = waitingFor(deck, no).find(([, j]) => !isRolling(j)), isFirstOff = next && (next[1].isBelow || waitingFor(deck, no).every(([, j]) => !j.isBelow)); // those that roll off have left before others roll on
  return isFirstOff ? [{ side: next[0], to: next[1].isBelow ? freePlace(deck, next[0]) : liftPlace(deck, no, next[0]) }] : [];
});

function nextRoll(deck, now) {
  const ones = nextOnes(deck).filter(({ to }) => to);
  for (const { side, to } of ones) { const way = deck.jets[side].at && wayTo(deck, side, to, now); if (way) return { side, to, way }; }
  return ones.length && !Object.values(deck.jets).some(isRolling) ? { ...ones[0], way: null } : { side: null };
}

function hangarInputs(deck, now, look = () => nextRoll(deck, now)) {
  const homeless = below(deck).find(([, j]) => j.at === null);
  if (homeless) { const place = freePlace(deck, homeless[0]); if (place) return [['stow', { side: homeless[0], at: place }]]; }
  const there = below(deck).find(([side, j]) => isRolling(j) && (deck.towed[side]?.isThere ?? now >= j.since + W.towedMs(W.wayOf(j))));
  if (there) return [['rolled', { side: there[0] }]];
  const next = nextOnes(deck), lost = next.find(({ to }) => !to);
  if (lost) return [['rolled', { side: lost.side }]];
  const found = next.length ? look() : null;
  return found && found.side !== null ? [['roll', found]] : [];
}

module.exports = { hangarInputs, nextRoll, isLiftDone };
