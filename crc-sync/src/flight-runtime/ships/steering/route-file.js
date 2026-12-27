'use strict';

// state/ship-routes.json: the route each ship is on, so that a restart keeps what was promised: the final bearing of a recovery is told to
// the pilots twenty minutes before, and the escorts stand for a course. Nobody decided anything in it: it is made again from the
// store within a second. So, unlike the rest of state/ (ADR 0095), a file that cannot be used is left alone with a warning and
// written over, and never stops start-up.

const fs = require('fs');
const { writePath } = require('../../../state-paths');
const { checkShape, anyOf, arrayOf, mapOf } = require('../../../persisted-shape');
const { writeAtomic } = require('../../store/atomic-write.js');

const VERSION = 1;
const PLACE = anyOf('lat', 'lon');
const ROUTE = Object.freeze({
  ...anyOf('plannedAt', 'axisDeg', 'readyDeg', 'trouble'), middle: PLACE,
  segments: arrayOf({ ...anyOf('kind', 'fromAt', 'toAt', 'nm', 'kt', 'leg', 'isDeckLeg'), from: anyOf('lat', 'lon', 'courseDeg') }),
  legs: arrayOf({ ...anyOf('courseDeg', 'finalDeg', 'kt', 'alongKt', 'crossKt', 'startAt', 'steadyAt', 'closeAt', 'mustTurnAt', 'lands', 'windows'), start: PLACE }),
  windows: mapOf(anyOf('startAt', 'endAt', 'lateMin', 'cutMin', 'leg', 'reason')),
});
const SHAPE = Object.freeze({ v: true, routes: mapOf(ROUTE) });
const NUMBERS = Object.freeze({ segments: ['fromAt', 'toAt', 'nm', 'kt'], legs: ['courseDeg', 'finalDeg', 'kt', 'startAt', 'steadyAt', 'closeAt'] });

function problemOf(json) {
  if (json?.v !== VERSION || json.routes === null || typeof json.routes !== 'object') return `not version ${VERSION}`;
  let problem = null;
  const bad = (at) => { problem ??= at; return new Error(at); };
  try { checkShape(json, SHAPE, { unknownKey: bad, arrayWhereObject: bad }); } catch { return problem; }
  for (const route of Object.values(json.routes)) {
    if (!Array.isArray(route?.segments) || !route.segments.length || !Array.isArray(route.legs) || !route.windows || !route.middle) return 'a route without its parts';
    for (const [part, keys] of Object.entries(NUMBERS)) if (!route[part].every(p => keys.every(k => Number.isFinite(p?.[k])))) return `a number in ${part}`;
  }
  return null;
}

/** @param {{ env: object, log: { warn, error } }} d */
function createRouteFile({ env, log }) {
  const file = writePath('ship-routes.json', undefined, env);
  let written = JSON.stringify({ v: VERSION, routes: {} }); // no file is no route: none is written for it
  return {
    /** @returns {Object<string, Route>} by ship */
    read() {
      if (!fs.existsSync(file)) return {};
      written = null;
      let json = null;
      let problem;
      try { json = JSON.parse(fs.readFileSync(file, 'utf8')); problem = problemOf(json); } catch (e) { problem = e.message; }
      if (problem === null) return json.routes;
      log.warn('the ships\' routes are planned anew: their file cannot be used', { file, problem });
      return {};
    },
    /** Writes them, unless the file holds them already. A failed write is logged and tried again with the next change. */
    write(routes) {
      const body = JSON.stringify({ v: VERSION, routes });
      if (body === written) return;
      written = body;
      try { writeAtomic(file, body); } catch (e) { log.error('the ships\' routes are not saved', { file, error: e.message }); }
    },
  };
}

module.exports = { createRouteFile };
