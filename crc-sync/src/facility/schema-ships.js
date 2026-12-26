'use strict';

// A facility file's `ships` (optional; docs/superpowers/plans/2026-12-26-carrier-backend-1-ship-states.md): the ships a
// Facility works, as `fields` are its airfields. Pure; schema.js calls it.
//
//   "ships": { "<SHIP>": {
//     "positions": ["CV_BRIDGE", ...],                     the Positions working the ship
//     "deck": {
//       "landingAreaDeg": 9,                               how far the landing area points left of the bow
//       "catapults": { "1": { "clearOfLandingArea": true }, ... } } } }   by number; {}: a ship without any
//
// A catapult clear of the landing area may launch while others land; the landing area crosses the others (CV NATOPS 6.5).
// How many ships and catapults there are is the file's word only: no rule counts them. A ship's id is a place's id, so it
// is never also a field's (checks.js).

const SHIP_ID = /^[A-Z][A-Z0-9]*$/;
const CATAPULT_NO = /^[1-9]$/;
const SHIP_KEYS = Object.freeze(['positions', 'deck']);
const DECK_KEYS = Object.freeze(['landingAreaDeg', 'catapults']);
const LANDING_AREA_MAX_DEG = 45;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const strayOf = (o, keys) => Object.keys(o).find(k => !keys.includes(k));

function checkPositions(at, list, positions) {
  if (!Array.isArray(list) || !list.length || new Set(list).size !== list.length) return `${at}: must be a non-empty list of unique Position ids`;
  const unknown = list.find(p => !positions.includes(p));
  return unknown === undefined ? null : `${at}: names unknown Position ${unknown}`;
}

function checkCatapults(at, catapults) {
  if (!isPlainObject(catapults)) return `${at}: must be an object by catapult number`;
  for (const [no, cat] of Object.entries(catapults)) {
    if (!CATAPULT_NO.test(no)) return `${at}: ${JSON.stringify(no)} is not a catapult's number`;
    if (!isPlainObject(cat)) return `${at}.${no}: must be { clearOfLandingArea }`;
    const stray = strayOf(cat, ['clearOfLandingArea']);
    if (stray) return `${at}.${no}: unknown key ${stray}`;
    if (typeof cat.clearOfLandingArea !== 'boolean') return `${at}.${no}.clearOfLandingArea: must be true or false`;
  }
  return null;
}

function checkDeck(at, deck) {
  if (!isPlainObject(deck)) return `${at}: must be { ${DECK_KEYS.join(', ')} }`;
  const stray = strayOf(deck, DECK_KEYS);
  if (stray) return `${at}: unknown key ${stray}`;
  const deg = deck.landingAreaDeg;
  if (!(Number.isFinite(deg) && deg >= 0 && deg < LANDING_AREA_MAX_DEG)) return `${at}.landingAreaDeg: must be degrees, 0 to under ${LANDING_AREA_MAX_DEG}`;
  return checkCatapults(`${at}.catapults`, deck.catapults);
}

/** @returns {string|null} the first problem of the file's `ships`, or null (also without any) */
function checkShips(c) {
  if (c.ships === undefined) return null;
  if (!isPlainObject(c.ships)) return 'ships: must be an object by ship id';
  for (const [id, ship] of Object.entries(c.ships)) {
    if (!SHIP_ID.test(id)) return `ships: ${JSON.stringify(id)} is not a ship id: upper-case letters and digits, a letter first`;
    const at = `ships.${id}`;
    if (!isPlainObject(ship)) return `${at}: must be { ${SHIP_KEYS.join(', ')} }`;
    const stray = strayOf(ship, SHIP_KEYS);
    if (stray) return `${at}: unknown key ${stray}`;
    const problem = checkPositions(`${at}.positions`, ship.positions, c.positions) ?? checkDeck(`${at}.deck`, ship.deck);
    if (problem) return problem;
  }
  return null;
}

module.exports = { checkShips };
