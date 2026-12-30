'use strict';

// Effect rows of a ship's deck (state page machines D and Y).
//   39  the landing area is prepared: the catapults it crosses are secured
//   40  a window that ran is over: after a recovery the landing area closes and the Delta ends, after a launch the catapults
//       are secured. A launch that ends leaves a landing area prepared for the next recovery alone
//   41  the deck is given to AUTO: what HANDLER held by hand is let go, and it is set anew

const { factChange, input, row } = require('./kit.js');
const { lands, launches, isRunning, isOver } = require('../ship/windows.js');
const { landingAreaOf, launchingCatapults } = require('../ship/reads.js');

const { deckOf } = require('../ship/deck/room.js');

const shut = (ids) => ids.map(id => input(id, 'catapult', 'shut'));

/** The window that ran before the change and is over after it, or null. */
function endedBy(c) {
  const ran = c.from.values.windows.find(isRunning);
  const now = ran && c.to.values.windows.find(w => w.id === ran.id);
  return now && isOver(now) ? now : null;
}

module.exports = [
  row('39', 'CV NATOPS 6.5', (c, world, ctx) => (factChange(c, 'landingArea', ['prepare'])
    ? shut(launchingCatapults(world, c.subjectId, ctx.lookups).filter(id => ctx.lookups.isClearOfLandingArea(id) !== true)) : [])),

  row('40', 'local', (c, world, ctx) => {
    const w = factChange(c, 'airPlan') ? endedBy(c) : null;
    if (!w) return [];
    const ship = c.subjectId;
    return [
      ...(lands(w) && landingAreaOf(world, ship) !== 'CLOSED' ? [input(ship, 'landingArea', 'close')] : []),
      ...(lands(w) && world.places[ship].facts.delta.state === 'DELTA' ? [input(ship, 'delta', 'clear')] : []),
      ...(launches(w) ? shut(launchingCatapults(world, ship, ctx.lookups)) : []),
    ];
  }),

  row('41', 'local', (c, world, ctx) => (factChange(c, 'deckCrew', ['auto']) && deckOf(world, c.subjectId, ctx.lookups)
    ? [input(c.subjectId, 'deckJets', 'release')] : [])),
];
module.exports.endedBy = endedBy;
