'use strict';

// The PAR picture on the wire (docs/adr/0190, V26-PLAN-PAR §4.6): one server-to-client frame, `par-picture`, sent every
// `sampleMs` to each session holding a PAR hat. Not on the flight wire and not through deliverEfsp (ADR 0112 §7: a
// sensor's output, no seq, nothing to resync or audit).
//
//   { version: 1, type: 'par-picture', at, approaches: [ { id, field, inUse, courseTrueDeg, courseMagneticDeg, values,
//     daFt, sensor, flights: [ { flightId, positionId, plot, plotAgeMs, trail, headings } ], others } ] }
//
// Who gets what: a session gets the approaches of the fields its PAR hats work (`fieldsOf`), and of their worked flights
// only those one of its PAR hats holds or receives (finals.js), so the read scope holds by construction; `others` carry no
// id (Q3). AP holding the PAR's hat (consolidation) holds a PAR hat and gets it. A session that had approaches and has
// none now gets one empty frame. Order: approaches with a worked flight first, then those in use (the weather branch's
// seam, null until it is wired), then the directory's order. An order, not a default: the client shows the first unless
// the controller picked another.

const { ROLES } = require('../efsp/authority/roles.js');

const VERSION = 1;
const PICTURE = 'par-picture';
const FRAME_TYPES = Object.freeze([PICTURE]);
const APPROACH_KEYS = Object.freeze(['id', 'field', 'inUse', 'courseTrueDeg', 'courseMagneticDeg', 'values', 'daFt', 'sensor', 'flights', 'others']);
const FLIGHT_KEYS = Object.freeze(['flightId', 'positionId', 'plot', 'plotAgeMs', 'trail', 'headings']);

/** The frame. */
const pictureFrame = (at, approaches) => ({ version: VERSION, type: PICTURE, at, approaches });

/** One approach as the session `pars` (its PAR hats) sees it. */
function approachFor(picture, pars, inUseOf) {
  const flights = [];
  for (const f of picture.flights) {
    const positionId = f.positionIds.find(p => pars.includes(p));
    if (positionId !== undefined) flights.push({ flightId: f.flightId, positionId, plot: f.plot, plotAgeMs: f.plotAgeMs, trail: f.trail, headings: f.headings });
  }
  const inUse = inUseOf(picture.id);
  return {
    id: picture.id, field: picture.field, inUse: typeof inUse === 'boolean' ? inUse : null,
    courseTrueDeg: picture.courseTrueDeg, courseMagneticDeg: picture.courseMagneticDeg, values: picture.values,
    daFt: picture.daFt, sensor: picture.sensor, flights, others: picture.others,
  };
}

const rank = (a) => (a.flights.length > 0 ? 0 : a.inUse === true ? 1 : 2);

/**
 * @param {object} d
 * @param {() => object[]} d.pictures the sampler's last pictures (sampler.js)
 * @param {(session) => string[]} d.hatsOf the hats a session holds
 * @param {object} d.directory roleOf, fieldsOf
 * @param {(end) => boolean|null} d.inUseOf the runway-in-use seam (§4.9)
 * @param {{ now(): number }} d.clock the mission clock
 * @returns {{ frameFor(session): object|null }} the session's frame, or null (it has no PAR approach, and had none)
 */
function createParWire({ pictures, hatsOf, directory, inUseOf, clock }) {
  const had = new WeakMap(); // session -> true while its last frame had approaches

  function frameFor(session) {
    const pars = hatsOf(session).filter(h => directory.roleOf(h) === ROLES.PAR);
    const fields = new Set(pars.flatMap(h => directory.fieldsOf(h)));
    const list = pictures().filter(p => fields.has(p.field)).map(p => approachFor(p, pars, inUseOf))
      .map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(x => x.a);
    if (list.length === 0) {
      if (!had.get(session)) return null;
      had.delete(session);
      return pictureFrame(clock.now(), []);
    }
    had.set(session, true);
    return pictureFrame(clock.now(), list);
  }

  return { frameFor };
}

module.exports = { createParWire, pictureFrame, FRAME_TYPES, APPROACH_KEYS, FLIGHT_KEYS };
