'use strict';

// A ship's `deckPlan` in a facility file (optional; docs/adr/0227): the cold jets on her flight deck, worked by crc-sync. Without it nobody works
// her deck here. Pure; schema-ships.js calls it.
//
//   "deckPlan": {
//     "orders": false,                      true: DCS shows them. false: there are none, on the panel too
//     "plan": "NIMITZ",                     her deck: flight/ship/deck/plans
//     "airWing": [ { "side": "403", "type": "FA18", "code": "5403" }, … ] }     flight/ship/deck/types.js; in the order they stand on deck, the rest begin
//                                           in the hangar. `code` (optional): the squawk of that side number, always the same (docs/adr/0231).
//                                           `downMin` (optional): it begins broken in the hangar and is ready so many minutes later (docs/adr/0232)

//     "teams": { "tugs": 5 }                optional (docs/adr/0237): so many tugs, one of them always standing by, and the people of her catapults do the tows. Without it a jet rolls by itself

const PLANS = require('../flight/ship/deck/plans/index.js');
const { TYPES } = require('../flight/ship/deck/types.js');
const { isUsSpecialCode } = require('../codes/us-special-codes.js');

const KEYS = Object.freeze(['orders', 'plan', 'airWing']);
const SIDE = /^\d{3}$/;
const CODE = /^[0-7]{4}$/;
const MOST = 90;
const OPTIONAL = Object.freeze(['code', 'downMin']);

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isExactly = (o, keys) => isPlainObject(o) && Object.keys(o).sort().join() === [...keys].sort().join();

const isJet = (j) => isPlainObject(j) && isExactly(j, ['side', 'type', ...OPTIONAL.filter(k => k in j)]) && (!('downMin' in j) || (Number.isInteger(j.downMin) && j.downMin > 0)) && SIDE.test(j.side) && Object.hasOwn(TYPES, j.type);
const isTwice = (list) => new Set(list).size !== list.length;

/** @returns {string|null} the first problem of `deckPlan`, or null (also without one) */
function checkDeckPlan(at, deckPlan, catapults = []) {
  if (deckPlan === undefined) return null;
  if (!isPlainObject(deckPlan) || !isExactly(deckPlan, [...KEYS, ...('teams' in deckPlan ? ['teams'] : [])])) return `${at}: carries exactly { ${KEYS.join(', ')} }, and teams if tugs and people do the tows`;
  const { orders, plan, airWing, teams } = deckPlan;
  if (typeof orders !== 'boolean') return `${at}.orders: must be true or false`;
  if (!Object.hasOwn(PLANS, plan)) return `${at}.plan: must be one of ${Object.keys(PLANS).join(', ')}`;
  if (teams !== undefined) {
    const most = PLANS[plan].teams?.tugs.length ?? 0;
    if (!isExactly(teams, ['tugs']) || !Number.isInteger(teams.tugs) || teams.tugs < 2 || teams.tugs > most) return `${at}.teams: must be { tugs: 2 to ${most} }`;
  }
  const stray = catapults.find(no => !Object.hasOwn(PLANS[plan].catapults, no));
  if (stray !== undefined) return `${at}.plan: ${plan} has no catapult ${stray}, the ship's "deck" names one`;
  if (!Array.isArray(airWing) || airWing.length > MOST) return `${at}.airWing: must be a list of at most ${MOST}`;
  const odd = airWing.findIndex(j => !isJet(j));
  if (odd >= 0) return `${at}.airWing[${odd}]: must be { side: three digits, type: ${Object.keys(TYPES).join(' or ')} }, and a code if it has its own, and whole minutes downMin if it begins broken`;
  const codes = airWing.filter(j => 'code' in j).map(j => j.code), wrong = codes.find(c => !CODE.test(c) || isUsSpecialCode(c));
  if (wrong !== undefined) return `${at}.airWing: ${JSON.stringify(wrong)} is no discrete code`;
  if (isTwice(codes)) return `${at}.airWing: a code is named twice`;
  return isTwice(airWing.map(j => j.side)) ? `${at}.airWing: a side number is named twice` : null;
}

module.exports = { checkDeckPlan };
