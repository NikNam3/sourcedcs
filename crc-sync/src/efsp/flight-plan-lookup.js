'use strict';

// The pilot-submitted DD Form 1801 (ICAO IFR) flight plans, as the SOT holds them (`flight-plans.dd1801`, docs/wip/
// DES-SSOT-P04.md §5.3). Read by CreateStrip's pre-fill by callsign (guide §10.1 "Auto-population — do it
// aggressively", §10.5: pre-population always degrades to full manual entry, never blocks Strip creation); the plan
// poster (plan-post/) maps a plan with toPostedSeed. The lookup reads the collection follower's kept answer
// (sim/collection-follower.js), never the network, so it can neither hang nor throw. No OK answer is "flight plans unavailable"; an answer the SOT client kept while the SOT is
// unreachable is still used, marked `old` with its `asOf`. The filer's Casdoor `sub` never leaves this module.
//
// DD Form 175 is not in the SOT and has no lookup.

const { designatorFor } = require('./aircraft-data');
const { realDepartureMs, toMissionHhmm } = require('./plan-post/plan-time');

const UNAVAILABLE = 'flight plans unavailable';
const NOT_FILED = 'no active flight plan for this callsign';

/**
 * Maps the DD1801 field names (the SOT keeps sourcedcs-web's) onto EFSP's flight data seed shape
 * (flight-data-store.js's createFlightData() seed — flat keys, nested into identity.* /
 * filed.* by createFlightData() itself) — [SOURCE-DEFINED] mapping, since
 * the DD1801 schema predates and is independent of EFSP's, and the
 * two use different field names for the same concepts. Only carries over
 * what EFSP actually models; DD1801-specific fields with no flight data
 * equivalent (fplMessage, worldTour, liveStreaming, endurance, pob, pic,
 * altn1/altn2, ...) are dropped, not stashed anywhere — nothing reads them.
 * aircraftType/wtc DO have a flight data home (identity.aircraftType/
 * wakeCategory) even though they're not part of `filed`, unlike this
 * function's name suggests — kept here anyway rather than a second mapping
 * function, since it's still exactly "what a DD1801 plan can seed a new
 * Strip's flight data with." tailNumber/unit/homeStation have no DD1801 equivalent
 * at all (not part of an ICAO flight plan — squadron bookkeeping a
 * controller enters by hand) and stay unseeded.
 * Never throws — a missing/malformed field on the plan just yields an
 * empty string for that seed field, same as an ordinary blank CreateStrip.
 */
function toFlightDataFiledSeed(plan) {
  if (!plan || typeof plan !== 'object') return {};
  return {
    route: plan.route || '',
    requestedAltitude: plan.levelValue || '',
    departureAirport: plan.depAerodrome || '',
    destinationAirport: plan.destAerodrome || '',
    remarks: plan.otherInfo || '',
    aircraftType: designatorFor(plan.aircraftType), // S-ARCH-53: "F-16C" -> F16 (aircraft-data.js)
    wakeCategory: plan.wtc || '',
    // Item 13's departure time, HHMM Zulu as the pilot typed it. createFlightData()
    // dates it by the mission clock into flightData.timeInputs, one source of the
    // P-time fallback chain (docs/adr/0073) — never into the controller's
    // filed.proposedDepartureTimeUtc.
    flightPlanDepartureTimeHhmm: plan.depTime || '',
  };
}

/**
 * The seed a posted plan's Strip is made from (DES-V26 §3.3): the filed seed, the callsign and formation size, and the
 * departure already in mission time (`missionDepMs`, plan-post/plan-time.js's toMissionMs). Only the Board's system path
 * (BoardStore#postPlan) honours `flightPlanDepartureUtc`; a client CreateStrip is stripped of it.
 */
function toPostedSeed(plan, missionDepMs) {
  const size = Number(plan && plan.numAircraft);
  return {
    ...toFlightDataFiledSeed(plan),
    callsign: (plan && plan.aircraftId) || '',
    flightSize: Number.isInteger(size) && size > 0 ? size : undefined,
    flightPlanDepartureUtc: missionDepMs,
  };
}

/**
 * The seed the CreateStrip lookup answers (GET /api/flight-plan-lookup): the filed seed with the departure HHMM moved
 * from the plan's real-world time to the mission clock's (plan-post/plan-time.js converts), since createFlightData dates
 * `flightPlanDepartureTimeHhmm` on the mission clock. A plan with no datable time seeds no departure.
 */
function toLookupSeed(plan, wallNow, missionNow) {
  const seed = toFlightDataFiledSeed(plan);
  if (!plan || typeof plan !== 'object') return seed;
  return { ...seed, flightPlanDepartureTimeHhmm: toMissionHhmm(realDepartureMs(plan), wallNow, missionNow) };
}

// A record as the readers see it: `submittedBy` is the filer's name only.
function withoutSub(plan) {
  const by = plan.submittedBy;
  return { ...plan, submittedBy: by && typeof by === 'object' ? { name: by.name ?? null } : null };
}

// The kept answer's plans with how old they are, or null when there is no OK answer.
function plansOf(follower) {
  const known = follower ? follower.last() : null;
  if (!known || known.state !== 'OK' || !Array.isArray(known.value)) return null;
  const marks = known.old ? { old: true, asOf: known.asOf } : {};
  return { plans: known.value.filter((p) => p && typeof p === 'object'), marks };
}

/**
 * @param {{last: () => object|null}|null} follower the `flight-plans.dd1801` follower (sim/collection-follower.js)
 * @returns {{lookup: (callsign: string) => object}}
 *   `lookup` gives `{found: true, plan, old?, asOf?}` or `{found: false, reason}`
 */
function createFlightPlanSource(follower) {
  function lookup(callsign) {
    if (!callsign || typeof callsign !== 'string') return { found: false, reason: 'no callsign given' };
    const held = plansOf(follower);
    if (!held) return { found: false, reason: UNAVAILABLE };
    const wanted = callsign.toUpperCase().trim(); // the rule sourcedcs-web's by-callsign route used
    const plan = held.plans.find((p) => p.aircraftId === wanted);
    if (!plan) return { found: false, reason: NOT_FILED };
    return { found: true, plan: withoutSub(plan), ...held.marks };
  }

  return { lookup };
}

module.exports = { createFlightPlanSource, toFlightDataFiledSeed, toPostedSeed, toLookupSeed };
