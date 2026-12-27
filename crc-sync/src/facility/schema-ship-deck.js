'use strict';

// A ship's `deckPlan` in a facility file (optional; docs/adr/0227): the cold jets on her flight deck, worked by crc-sync. Without it nobody works
// her deck here. Pure; schema-ships.js calls it.
//
//   "deckPlan": {
//     "orders": false,                      true: DCS shows them. false: there are none, on the panel too
//     "plan": "NIMITZ",                     her deck: flight/ship/deck/plans
//     "airWing": [ { "side": "403", "type": "FA18" }, … ] }     flight/ship/deck/types.js; in the order they stand on deck, the rest begin in the hangar

const PLANS = require('../flight/ship/deck/plans/index.js');
const { TYPES } = require('../flight/ship/deck/types.js');

const KEYS = Object.freeze(['orders', 'plan', 'airWing']);
const SIDE = /^\d{3}$/;
const MOST = 90;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isExactly = (o, keys) => isPlainObject(o) && Object.keys(o).sort().join() === [...keys].sort().join();

/** @returns {string|null} the first problem of `deckPlan`, or null (also without one) */
function checkDeckPlan(at, deckPlan, catapults = []) {
  if (deckPlan === undefined) return null;
  if (!isExactly(deckPlan, KEYS)) return `${at}: carries exactly { ${KEYS.join(', ')} }`;
  const { orders, plan, airWing } = deckPlan;
  if (typeof orders !== 'boolean') return `${at}.orders: must be true or false`;
  if (!Object.hasOwn(PLANS, plan)) return `${at}.plan: must be one of ${Object.keys(PLANS).join(', ')}`;
  const stray = catapults.find(no => !Object.hasOwn(PLANS[plan].catapults, no));
  if (stray !== undefined) return `${at}.plan: ${plan} has no catapult ${stray}, the ship's "deck" names one`;
  if (!Array.isArray(airWing) || airWing.length > MOST) return `${at}.airWing: must be a list of at most ${MOST}`;
  const odd = airWing.findIndex(j => !isExactly(j, ['side', 'type']) || !SIDE.test(j.side) || !Object.hasOwn(TYPES, j.type));
  if (odd >= 0) return `${at}.airWing[${odd}]: must be { side: three digits, type: ${Object.keys(TYPES).join(' or ')} }`;
  return new Set(airWing.map(j => j.side)).size === airWing.length ? null : `${at}.airWing: a side number is named twice`;
}

module.exports = { checkDeckPlan };
