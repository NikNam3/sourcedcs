'use strict';

// The calls a simulated pilot makes unasked (docs/adr/0196, 0214). As in calls.js a call keeps no text.
//   a check-in     for a strip that says SENT to a Position a human works, at the time, fix or altitude it names, after the
//                  flight's readback. It ends when the strip says otherwise: the Position heard from the pilot, or took them on
//                  without a call (CI, or any instruction). One per frequency change; after a restart the pilots still SENT
//                  call again. A MONITOR gets none (2-1-17 e). One that found no gap is tried again
//   a fix report   on reaching the fix of a hold or a clearance limit, the time and altitude there (AIM 5-3-3 a 6): once per
//                  hold, after a restart once more. One that found no gap is dropped, and one is not made while the pilot still
//                  has to call the next Position. Leaving the fix is said in the readback (calls.js, `reportedFix`; a 7)

const { PASSED_NM } = require('../flight/cleared-path.js');
const { conditionMet } = require('../flight/control-triggers.js');
const { checkInOf, fixReportOf } = require('./phrases.js');
const { factsByFlight } = require('./saying.js');

const ON_THE_RUNWAY = Object.freeze(['LUAW', 'CLEARED_FOR_TAKEOFF']);

/**
 * @param {object} d
 * @param {object} d.pilots pilots.js @param {object} d.saying saying.js
 * @param {(flightId) => boolean} d.hasReadback calls.js: a readback of the flight is still to be made
 * @param {{ readbackS: number[], checkInS: number[] }} d.settings @param {{ now() }} d.clock mission time
 */
function createOwnCalls({ pilots, saying, hasReadback, settings, clock }) {
  const checkIns = new Map(); // flight id -> Call with { version, isSaid }
  const reports = new Map();  // flight id -> Call with { fix, atMs, altFt }, as it was over the fix
  const reached = new Map();  // flight id -> the fix it holds at and was over
  let made = 0;

  const newCall = (kind, flight, pos, delay, more) => ({ id: `${kind}${made += 1}`, flightId: flight.id, pos, dueAt: saying.later(delay), ...more });

  /** Sent to departure with its takeoff clearance, it calls once it is up, with its altitude (human, 2026-12-27). */
  const isTakingOff = (flight) => ON_THE_RUNWAY.includes(flight.facts.surface.state) && pilots.outbound.of(flight) !== null;

  /** The check-ins the strips ask for now; those they no longer ask for are gone. */
  function lookForCheckIns(flights) {
    const asked = new Set();
    for (const flight of flights) {
      const { state, version, values: { position, at } } = flight.facts.frequency;
      if (state !== 'SENT' || !position || !pilots.isHeard(position)) continue;
      asked.add(flight.id);
      if (checkIns.get(flight.id)?.version === version) continue;
      checkIns.delete(flight.id);
      if (hasReadback(flight.id) || isTakingOff(flight)) continue;
      if (at !== null && !conditionMet(at, { now: clock.now(), track: pilots.trackOf(flight.id) })) continue;
      checkIns.set(flight.id, newCall('c', flight, position, settings.checkInS, { version, isSaid: false }));
    }
    for (const id of checkIns.keys()) if (!asked.has(id)) checkIns.delete(id);
  }

  /** Who came over the fix they hold at since the last look. */
  function lookForReports(flights) {
    for (const flight of flights) {
      const fix = pilots.heldFix(flight);
      if (fix !== null && reached.get(flight.id) === fix) continue;
      reached.delete(flight.id);
      reports.delete(flight.id);
      const nm = fix === null ? null : pilots.nmTo(flight, fix);
      if (nm === null || nm > PASSED_NM) continue;
      reached.set(flight.id, fix);
      const pos = pilots.positionOf(flight.facts);
      if (!pilots.isHeard(pos) || flight.facts.frequency.state === 'SENT') continue;
      const altFt = pilots.altFtOf(flight);
      reports.set(flight.id, newCall('f', flight, pos, settings.readbackS, { fix, atMs: clock.now(), altFt }));
    }
    const there = new Set(flights.map(f => f.id));
    for (const id of reached.keys()) if (!there.has(id)) { reached.delete(id); reports.delete(id); }
  }

  const checkInNow = (call, flight) => checkInOf(call.pos, flight.facts, saying.wordsOf(call, flight));

  function reportNow({ pos, fix, atMs, altFt }, flight) {
    if (!pilots.isHeard(pos) || pilots.positionOf(flight.facts) !== pos) return null;
    return fixReportOf(fix, atMs, flight.facts, pilots.wordsFor(flight, { altFt, unable: [], inbound: null }));
  }

  function reportsWaiting() {
    const said = [];
    for (const [id, call] of reports) {
      const now = saying.asSaid(call, reportNow);
      if (now && !saying.isTooLate(call)) said.push(now); else reports.delete(id);
    }
    return said;
  }

  function checkInsWaiting() {
    const open = [...checkIns.values()].filter(c => !c.isSaid);
    for (const call of open) if (saying.isTooLate(call)) call.dueAt = saying.later(settings.checkInS);
    return open.map(call => saying.asSaid(call, checkInNow)).filter(Boolean);
  }

  return {
    /** An item of the flight store: the pilot looks again when a controller changed something. */
    note({ source, changes }) {
      if (source !== 'controller') return;
      for (const id of factsByFlight(changes).keys()) if (checkIns.has(id)) checkIns.get(id).seen = null;
    },
    /** The calls still to be made. */
    waiting() {
      const flights = pilots.all();
      lookForCheckIns(flights);
      lookForReports(flights);
      return [...reportsWaiting(), ...checkInsWaiting()];
    },
    /** The call is on the air (`isSaid`), or could not be made. */
    over(id, { isSaid }) {
      for (const [flightId, call] of reports) {
        if (call.id !== id) continue;
        if (isSaid) saying.onAir(call);
        reports.delete(flightId);
      }
      for (const call of checkIns.values()) {
        if (call.id !== id) continue;
        if (isSaid) { call.isSaid = true; saying.onAir(call); } else call.dueAt = saying.later(settings.checkInS);
      }
    },
    clear() { for (const kept of [checkIns, reports, reached]) kept.clear(); },
    /** The fix the flight holds at and was over, null before. */
    reportedFix: (flightId) => reached.get(flightId) ?? null,
  };
}

module.exports = { createOwnCalls };
