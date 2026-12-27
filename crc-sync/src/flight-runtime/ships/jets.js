'use strict';

// The jets at the ships: one memory for each (ship/measured/jet.js), at the ship nearest to it, and what is told of them. One object
// for all ships.
//   see(ships, tracks)      a second's look at them; `ships` is [{ ship, frame, deck, her, headingDeg, at }]
//   inputsOf(world, ship)   due now, [{ input, unit?, tells? }] · note(entry) it was sent
//   all()                   every jet it has seen this second
//   at(trackId)             { ship, jet, place } or null · isAreaEmpty(ship)

const { stepJet } = require('../../ship/measured/jet.js');
const { aircraftOfUnit, jetInputs, areaInputs, wasDropped, isExpected } = require('../../ship/measured/inputs.js');
const { SHIP } = require('../../ship/tuning.js');
const { norm } = require('../nav.js');

const NOTHING_TOLD = Object.freeze({ approach: false, off: false, aboard: false });
const APPROACH = Object.freeze(['PATTERN', 'FINAL']);

/** What stays told: an approach until it is over, a launch and a landing until the next one. */
const stillTold = (told, was, jet) => ({
  approach: told.approach && APPROACH.includes(jet.phase) && was.phase !== 'AIR',
  off: told.off && jet.hasLeftDeck,
  aboard: told.aboard && jet.phase === 'DECK',
});

function createJets({ measuredOf, jetsOf }) {
  let jets = new Map();          // unit -> { ship, unit, type, jet, place, told, since, isDropped, isKnown }
  const stoodAt = new Map();     // ship -> when somebody stood in her landing area last

  function look(entry, track) {
    const unit = Number(track.id);
    const m = measuredOf(track);
    if (!m) return;
    const place = entry.frame.placeOf(m);
    const other = jets.get(unit);
    const was = other?.ship === entry.ship ? other : null;
    const jet = stepJet(was?.jet ?? null, place, entry.at, entry.deck);
    const isSame = was !== null && jet.phase !== 'AIR' && (jet.phase === was.jet.phase || (jet.phase === 'FINAL' && was.jet.phase === 'PATTERN')); // the same stay
    return { ship: entry.ship, unit, type: track.type || null, jet, place, courseDeg: m.courseDeg, h: m.headingDeg === null ? null : norm(m.headingDeg - entry.headingDeg), told: was ? stillTold(was.told, was.jet, jet) : NOTHING_TOLD,
      since: was?.since ?? entry.at,
      isDropped: isSame && was.isDropped, isKnown: isSame && was.isKnown };
  }

  function see(ships, tracks) {
    const next = new Map();
    for (const entry of ships) {
      for (const track of jetsOf(entry.her, tracks)) {
        const seen = look(entry, track);
        const other = next.get(seen?.unit);
        if (seen && !(other && other.place.rangeNm <= seen.place.rangeNm)) next.set(seen.unit, seen);
      }
    }
    jets = next;
    for (const { ship, at } of ships) {
      const isUsed = [...jets.values()].some(j => j.ship === ship && j.jet.phase === 'DECK' && j.place.isInLandingArea);
      if (isUsed || !stoodAt.has(ship)) stoodAt.set(ship, at);
    }
  }

  function inputsOf(world, ship, at) {
    const hers = [...jets.values()].filter(j => j.ship === ship);
    for (const j of hers) {
      if (wasDropped(world, j)) j.isDropped = true;
      j.isKnown = aircraftOfUnit(world, j.unit) !== null;
      if (APPROACH.includes(j.jet.phase) && isExpected(world, j.unit, at - j.since <= SHIP.newSec * 1000)) j.told = { ...j.told, approach: true }; // waved off from here on, it stays so
    }
    return [...hers.flatMap(j => jetInputs(world, j).map(due => ({ ...due, unit: j.unit }))),
      ...areaInputs(world, ship, stoodAt.has(ship) && at - stoodAt.get(ship) >= SHIP.areaEmptySec * 1000)];
  }

  function note({ unit, tells, input }) {
    const j = jets.get(unit);
    if (!j) return;
    if (tells) j.told = { ...j.told, [tells]: true };
    if (input.kind === 'passed') j.jet = { ...j.jet, passed: null };
  }

  return { see, inputsOf, note, all: () => [...jets.values()], at: (trackId) => jets.get(Number(trackId)) ?? null, clear: () => { jets = new Map(); stoodAt.clear(); } };
}

module.exports = { createJets };
