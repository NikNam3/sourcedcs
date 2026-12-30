'use strict';

// The aircraft with a pilot on the ships' decks, as DCS shows them: the lookup `deckUnits` (docs/adr/0227).
//   deckUnitsOf(ship) -> { here: [{ unit, type, f, r, h, isLanded }], left: [{ unit, at, isLanded }], towed, lost }
//     here   with the rescue helicopter, `helicoptersOn` (rescue/index.js); metres ahead and right of her middle, heading from her bow · left  of those that had a jet of the wing (deckJets OUT) the ones DCS
//            does not show any more; `at` where it stood last, null when it flew or nobody saw it
//     towed  how far the tows are that DCS shows (rolling.js)
//     isCrashed  true for one DCS said has crashed and still shows
//   crashed(unit)   DCS said so
//   note()   once a second, after the ships are measured: where each stands

/** @param {{ ships: { jetsOf, isMissing }, store: { world() }, directory: { shipIds() }, towedOf(ship): object, lostOf(ship): string[], helicoptersOn?(ship): object[] }} d */
function createDeckUnits({ ships, store, directory, towedOf, lostOf, helicoptersOn = () => [] }) {
  const crashes = new Set(); // units DCS said have crashed, as long as it shows them
  const stood = new Map(); // unit -> { at, isLanded }, `at` null in the air
  const placed = ({ unit, type, place, h, hasLanded = false }) => ({ unit, type, f: place.aheadM, r: place.rightM, h, isLanded: hasLanded, ...(crashes.has(unit) ? { isCrashed: true } : {}) });
  const onDeck = (ship) => ships.jetsOf(ship).filter(j => j.phase === 'DECK' && j.h !== null);
  const outOf = (ship) => Object.values(store.world().places[ship]?.facts.deckJets.values.jets ?? {}).filter(j => j.state === 'OUT').map(j => j.unit);

  return {
    note() {
      for (const ship of directory.shipIds()) {
        for (const j of ships.jetsOf(ship)) {
          const { f, r, h } = placed(j);
          if (j.phase !== 'DECK' || h !== null) stood.set(j.unit, { at: j.phase === 'DECK' ? { f, r, h } : null, isLanded: j.hasLanded });
        }
      }
      for (const unit of crashes) if (ships.isMissing(unit)) crashes.delete(unit);
      for (const unit of stood.keys()) if (ships.isMissing(unit) && !directory.shipIds().some(s => outOf(s).includes(unit))) stood.delete(unit);
    },
    deckUnitsOf: (ship) => ({ here: [...onDeck(ship).map(placed), ...helicoptersOn(ship)], left: outOf(ship).filter(ships.isMissing).map(unit => ({ unit, at: null, isLanded: false, ...stood.get(unit) })), towed: towedOf(ship), lost: lostOf(ship) }),
    crashed: (unit) => { crashes.add(unit); },
    clear: () => { stood.clear(); crashes.clear(); },
  };
}

module.exports = { createDeckUnits };
