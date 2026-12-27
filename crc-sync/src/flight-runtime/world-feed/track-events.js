'use strict';

// World events from a flight's track (STATE-MODEL-PLAN-S2 Task 10; docs/wip/DES-STATE-MODEL.md §5.2; questions.md
// Q14 "the world follows the world", Q36). Pure: each answers the world inputs a flight's track asks for now, and only
// when the fact is not already there, so a quiet picture asks for nothing.
//   airborne     the track airborne (airborne.js instantPhase AIRBORNE) while the surface is on the ground: `surface
//                airborne` (3-9-11: the departure is airborne; DES §5.2 "AIRBORNE E (track)")
//   landed       the track on a runway (track view onRunway) below LANDED_BELOW_KT ground speed while the surface is
//                CLEARED_TO_LAND or AIRBORNE: `surface landed { runwayEnd, landingType: 'FULL_STOP' }` (3-10-5; Q36; the
//                40 kt line is local: a touch-and-go or a go-around stays faster), so 5-1-9 b's rows fire
//   7700, 7500   `emergency squawk { code }` unless already DISTRESS for that code (10-2-5 e; 5-2-3, 5-2-5)
//   7600         `frequency lost { cause: '7600' }` unless the frequency is LOST (5-2-4, 2-1-17 c; H222)
//   speed        the mile of the final an assigned speed was good until (facts/speed.js): `speed reached`
//   contact      `radarId lost` when an IDENTIFIED flight's radar contact is lost (5-3-7 b; docs/adr/0213), `radarId regained`
//                when a CONTACT_LOST flight is bound again where the automation identifies it (5-3-3 d, en route); an
//                approach or a tower identifies it itself (5-3-4 a, 5-3-7 a 2)
// Each input comes with the fact it changes, so the sender (world-send.js) can tell a refusal it already logged.

const { GROUND } = require('../../flight/facts/surface-values.js');

const LANDED_BELOW_KT = 40;
const DISTRESS_CODES = Object.freeze(['7700', '7500']);
const LOST_COMMS_CODE = '7600';
const LANDING = ['CLEARED_TO_LAND', 'AIRBORNE'];

const worldInput = (fl, fact, kind, args = {}) => ({ source: 'world', subjectId: fl.id, fact, kind, args });
const stateOf = (fl, fact) => fl.facts[fact]?.state ?? null;

/** The runway end a stopped track is on, or null. */
function stoppedOn(view) {
  if (view.airborne === true || !Number.isFinite(view.groundSpeedKt) || view.groundSpeedKt >= LANDED_BELOW_KT) return null;
  const end = typeof view.onRunway === 'function' ? view.onRunway() : null;
  return typeof end === 'string' && end ? end : null;
}

/** Whether it is on final to its approach's runway at, or inside, the mile its speed ends at. */
function isUntilHere(fl, view) {
  const untilNm = fl.facts.speed?.values.untilFinalNm ?? null;
  const end = fl.facts.lateral?.values.approach?.runwayEnd ?? null;
  const nm = untilNm !== null && end !== null && typeof view.finalNm === 'function' ? view.finalNm(end) : null;
  return nm !== null && nm <= untilNm;
}

/**
 * @param {object} fl an ACTIVE flight
 * @param {object} view its bound track's view (track-view.js)
 * @returns {object[]} the world inputs its track asks for
 */
function trackInputs(fl, view) {
  const out = [];
  const surface = stateOf(fl, 'surface');
  if (view.airborne === true && GROUND.includes(surface)) out.push(worldInput(fl, 'surface', 'airborne'));
  const end = LANDING.includes(surface) ? stoppedOn(view) : null;
  if (end) out.push(worldInput(fl, 'surface', 'landed', { runwayEnd: end, landingType: 'FULL_STOP' }));
  if (isUntilHere(fl, view)) out.push(worldInput(fl, 'speed', 'reached'));
  const em = fl.facts.emergency;
  if (DISTRESS_CODES.includes(view.code) && !(em?.state === 'DISTRESS' && em.values.cause === view.code)) {
    out.push(worldInput(fl, 'emergency', 'squawk', { code: view.code }));
  }
  if (view.code === LOST_COMMS_CODE && stateOf(fl, 'frequency') !== 'LOST') out.push(worldInput(fl, 'frequency', 'lost', { cause: LOST_COMMS_CODE }));
  return out;
}

/**
 * @param {object} fl an ACTIVE flight
 * @returns {object[]} radarId lost, or nothing
 */
const lostInputs = (fl) => (stateOf(fl, 'radarId') === 'IDENTIFIED' ? [worldInput(fl, 'radarId', 'lost')] : []);

/**
 * @param {object} fl an ACTIVE flight with a track binding, identified by the automation
 * @returns {object[]} radarId regained, or nothing
 */
const regainedInputs = (fl) => (stateOf(fl, 'radarId') === 'CONTACT_LOST' ? [worldInput(fl, 'radarId', 'regained')] : []);

module.exports = { trackInputs, lostInputs, regainedInputs, LANDED_BELOW_KT };
