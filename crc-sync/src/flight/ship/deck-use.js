'use strict';

// What of a ship's deck is in use: no tow crosses it, and the elevator at its edge stays up (CV NATOPS 7.1). Pure.
//   deckUse(world, ship, lookups) -> { isLandingAreaReady, isLandingAreaClosed, launching: [catapult numbers] }
//   catapultNo(id)   the number in a catapult's id, `CVN72/CAT1`

const { landingAreaOf, launchingCatapults } = require('./reads.js');

const catapultNo = (id) => id.slice(id.lastIndexOf('/CAT') + '/CAT'.length);

function deckUse(world, ship, lookups) {
  const area = landingAreaOf(world, ship);
  return { isLandingAreaReady: area === 'READY', isLandingAreaClosed: area === 'CLOSED', launching: launchingCatapults(world, ship, lookups).map(catapultNo) };
}

module.exports = { deckUse, catapultNo };
