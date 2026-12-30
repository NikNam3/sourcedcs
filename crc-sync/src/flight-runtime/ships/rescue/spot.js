'use strict';

// Whether the rescue helicopter's spot is free, and which others have to be shut so that DCS takes it (docs/adr/0230): DCS puts a helicopter on its lowest spot with
// nothing on it. Pure.
//   spotFor(plan, deck, units, now) -> { shut: [no] } | { why }     `plan` her deck plan; `deck` flight/ship/deck/room.js's, null when nobody works it; `units` the aircraft
//                                   with a pilot on deck. `why` SPOT_TAKEN: something is on the spot, or its elevator is not up; DECK_BUSY: somebody is where one has to be shut
//   isOnSpot(plan, place)           of all the spots one of its own is the nearest: the pictures of the ship and of it are some seconds apart, the spots 30 m

const { standing, standingAt } = require('../../../flight/ship/deck/room.js');
const { underWay } = require('../../../flight/ship/deck/tows.js');

const CLEAR_M = 18; // its rotor, and a jet's length
const TOW_M = 50;   // and as far as a tow comes while the spots are shut
const SHUT_M = 9;   // DCS takes no spot with something so near (deck/room.js)
const apart = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);
const at = ([f, r]) => ({ f, r });

function spotFor({ helicopters: { spots, rescueSpot: ofSet }, spots: parking, elevators }, deck, units, now) {
  const rescueSpot = ofSet[deck?.setFor ?? 'BOTH'], own = at(spots[rescueSpot]);
  const tows = deck ? Object.keys(deck.jets).filter(side => deck.jets[side].state === 'TOWED').map(side => underWay(deck, side, now)) : [];
  const cold = deck ? [...standing(deck), ...standingAt(deck, own)] : [];
  if ([...cold, ...tows, ...units].some(q => apart(q, own) < CLEAR_M)) return { why: 'SPOT_TAKEN' };
  const isUnder = ({ places }) => places.some(n => parking[n] && apart(at(parking[n]), own) < CLEAR_M);
  if (deck && Object.keys(deck.lifts).some(no => deck.lifts[no].state !== 'AT_DECK' && isUnder(elevators[no]))) return { why: 'SPOT_TAKEN' };
  const lower = Object.keys(spots).filter(no => Number(no) < rescueSpot);
  if (lower.some(no => tows.some(q => apart(q, at(spots[no])) < TOW_M) || units.some(q => apart(q, at(spots[no])) < CLEAR_M))) return { why: 'DECK_BUSY' };
  const parked = deck ? Object.values(deck.jets).filter(j => j.state === 'STANDING' && j.queue === null) : [];
  return { shut: lower.filter(no => !parked.some(j => apart(j.at, at(spots[no])) < SHUT_M)) };
}

function isOnSpot({ helicopters: { spots, rescueSpot } }, place) { // whichever: the deck may be set for something else since
  const nearest = Object.keys(spots).sort((a, b) => apart(at(spots[a]), place) - apart(at(spots[b]), place))[0];
  return Object.values(rescueSpot).includes(Number(nearest));
}

module.exports = { spotFor, isOnSpot };
