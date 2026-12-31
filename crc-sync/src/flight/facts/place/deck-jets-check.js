'use strict';

// Whether something is a value of the fact deckJets (deck-jets.js names the parts). Pure.
//   isPlace(p)   { f, r, h }, metres and degrees · isWay(w) legs of places (ship/deck/way.js) · checkDeckJets(values) the first problem, or null

const { TYPES } = require('../../ship/deck/types.js');
const { keysProblem } = require('../values-check.js');

const SETS = Object.freeze(['LAUNCH', 'RECOVERY', 'BOTH']);
const MARKS = Object.freeze(['SPARE', 'DOWN']);
const JET_KEYS = Object.freeze(['type', 'state', 'mark', 'at', 'to', 'queue', 'isBelow', 'isLanded', 'since', 'lift', 'unit', 'isByHand', 'way', 'fixedAt', 'isLeft', 'then']);
const LIFT_STATES = Object.freeze(['AT_DECK', 'GOING_DOWN', 'AT_HANGAR', 'GOING_UP']);
const SIDE = /^\d{3}$/;

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isPlace = (p) => isPlain(p) && Object.keys(p).sort().join() === 'f,h,r' && Object.values(p).every(Number.isFinite);

const isWay = (w) => Array.isArray(w) && w.length > 0 && w.every(leg => Array.isArray(leg) && leg.length > 1 && leg.every(isPlace));

/** What each state must have, and nothing else of `at to queue since lift unit`. */
const HAS = Object.freeze({ STANDING: ['at'], TOWED: ['at', 'to', 'since'], RIDING: ['at', 'lift'], HANGAR: [], OUT: ['unit'], LOST: [] }); // HANGAR and OUT: `at` is a place in the hangar (ship/deck/hangar.js)
const MAY = Object.freeze({ STANDING: ['to', 'queue'], HANGAR: ['at', 'to', 'since', 'lift'], OUT: ['at'] });

function jetProblem(j) {
  if (!isPlain(j)) return 'is no jet';
  const odd = keysProblem({ way: null, fixedAt: null, isLeft: false, then: null, ...j }, JET_KEYS); // stored before there were these: none
  if (odd) return odd;
  if (!Object.hasOwn(TYPES, j.type) || !Object.hasOwn(HAS, j.state) || !(j.mark === null || MARKS.includes(j.mark))) return 'type, state or mark';
  if (typeof j.isBelow !== 'boolean' || typeof j.isLanded !== 'boolean' || typeof j.isByHand !== 'boolean') return 'isBelow, isLanded or isByHand';
  const wrong = ['at', 'to', 'queue', 'since', 'lift', 'unit'].find(k => (j[k] === null ? HAS[j.state].includes(k) : ![...HAS[j.state], ...(MAY[j.state] ?? [])].includes(k)));
  if (![undefined, true, false].includes(j.isLeft)) return 'isLeft';
  if (j.then && !((j.then.to === null || isPlace(j.then.to)) && Number.isFinite(j.then.queue) && j.to !== null)) return 'then';
  if (wrong) return `${j.state} with ${wrong} ${JSON.stringify(j[wrong])}`;
  if (!(j.fixedAt === undefined || j.fixedAt === null || Number.isFinite(j.fixedAt))) return 'fixedAt';
  if (j.way !== undefined && j.way !== null && (!(j.state === 'TOWED' || (j.state === 'HANGAR' && j.since !== null)) || !isWay(j.way))) return 'way';
  if (['at', 'to'].some(k => j[k] !== null && !isPlace(j[k]))) return 'at or to';
  return j.to !== null && j.queue === null && j.state === 'STANDING' ? 'STANDING with to and no queue' : null;
}

function checkDeckJets(values) {
  const odd = keysProblem({ isRespotDue: false, ...values }, ['setFor', 'insteadOf', 'isRespotDue', 'jets', 'lifts']); // stored before there was that: false
  if (odd) return odd;
  if (![undefined, true, false].includes(values.isRespotDue)) return 'isRespotDue';
  if (!SETS.includes(values.setFor) || !(values.insteadOf === null || SETS.includes(values.insteadOf)) || !isPlain(values.jets) || !isPlain(values.lifts)) return 'setFor, insteadOf, jets or lifts';
  for (const [side, j] of Object.entries(values.jets)) { const p = SIDE.test(side) ? jetProblem(j) : 'side number'; if (p) return `${side} ${p}`; }
  const lift = Object.entries(values.lifts).find(([, l]) => !isPlain(l) || !LIFT_STATES.includes(l.state) || !(l.since === null || Number.isFinite(l.since)));
  return lift ? `elevator ${lift[0]}` : null;
}

module.exports = { SETS, MARKS, SIDE, isPlace, isWay, checkDeckJets };
