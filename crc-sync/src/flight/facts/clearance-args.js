'use strict';

// The argument checks of the clearance fact (STATE-MODEL-PLAN-S1 Task 5): each answers a refusal or null. Route words
// follow the lateral fact's rule, its own check (lateral-route.js routeRefusal: a fix the lookups know, or an airway
// name; final review 1 #11); a clearance limit is a fix or an airport (ICAO-shaped: stage 1 has no airport lookup,
// TBL 2-3-11 A / F).

const { refuse } = require('../refusal.js');
const { routeRefusal } = require('./lateral-route.js');

const ICAO = /^[A-Z]{4}$/;
const OCTAL_CODE = /^[0-7]{4}$/;

const isText = (x) => typeof x === 'string' && x !== '';
const isIcao = (x) => typeof x === 'string' && ICAO.test(x);

/** Each route word a fix or an airway, else UNKNOWN_FIX; not a list of words, BAD_ARGS (the lateral fact's rule). */
const routeProblem = (route, lookups) => routeRefusal(route, lookups);

/** A clearance limit: a fix the lookups know or an ICAO-shaped airport, else UNKNOWN_FIX. */
function limitProblem(limit, lookups) {
  if (!isText(limit)) return refuse('BAD_ARGS', { detail: 'limit is not a word' });
  return lookups.isFix(limit) || isIcao(limit) ? null : refuse('UNKNOWN_FIX', { detail: limit });
}

/** A destination is an airport (ICAO-shaped). */
const destinationProblem = (d) => (isIcao(d) ? null : refuse('BAD_ARGS', { detail: `destination ${d} is not an airport` }));

/** The optional values of a clearance: departure frequency, beacon code (four octal digits), expected altitude. */
function detailProblem({ depFreq, code, expectAlt }) {
  if (depFreq !== undefined && !isText(depFreq)) return refuse('BAD_ARGS', { detail: 'depFreq is not a word' });
  if (code !== undefined && !(typeof code === 'string' && OCTAL_CODE.test(code))) return refuse('BAD_ARGS', { detail: `code ${code} is not four octal digits` });
  if (expectAlt !== undefined && !(Number.isInteger(expectAlt) && expectAlt > 0)) return refuse('BAD_ARGS', { detail: 'expectAlt is not an altitude' });
  return null;
}

/**
 * Release and void times: numbers when given, the void time after the release time and after `now` (4-3-4 c, f: a
 * void time is "if not off by", a time still to come; final review 1 #8). A release time already past is a release now.
 */
function timesProblem(releaseAt, voidAt, now) {
  for (const [name, t] of [['release time', releaseAt], ['void time', voidAt]]) {
    if (t !== undefined && t !== null && !Number.isFinite(t)) return refuse('BAD_ARGS', { detail: `${name} is not a time` });
  }
  if (Number.isFinite(releaseAt) && Number.isFinite(voidAt) && voidAt <= releaseAt) {
    return refuse('BAD_ARGS', { detail: 'the void time is not after the release time' });
  }
  if (Number.isFinite(voidAt) && Number.isFinite(now) && voidAt <= now) return refuse('BAD_ARGS', { detail: 'the void time has passed (4-3-4 f)' });
  return null;
}

module.exports = { routeProblem, limitProblem, destinationProblem, detailProblem, timesProblem, isIcao };
