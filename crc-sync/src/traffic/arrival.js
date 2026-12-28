'use strict';

// An aircraft made to land at a field, once a second (docs/adr/0218): what it is about to do is read here from its strip, from DCS and
// from the runway; phase.js says the step that follows, and the order that goes with it is sent (dcs-pilot.js). An aircraft for no
// field is not looked at. What is kept is the aircraft's: `step` and `stillS`.

const { onLine } = require('../flight/approach-procedure.js');
const { nextStep, isDown } = require('./phase.js');
const { aboveFt, fitToLand, isLeaving, ownGoAround } = require('./landing.js');
const { trackIdOf } = require('./as-track.js');

const DOWN_FT = 40;          // over the field on a runway: flaring or rolling, too late to go around
const STANDS_KT = 1;
const PLAYER_NM = 3;
const TAXIES_KT = 40;        // slower than that it is off the runway for good
const CLIMBING_FT_MIN = 500;
const FOLLOWS_AFTER_S = 12; // the way was sent again twice by then

const NOTHING_CLEARED = Object.freeze({ clearedEnd: null, fit: 'NOT_YET', goesAround: false, why: null, isLeaving: false });

/**
 * @param {object} d
 * @param {object} d.geometry the fleet's, with `procedureOf`, `speedsOf` and `isTowerHuman(end)`
 * @param {object} d.runway runway-watch.js
 * @param {object} d.ends landing-ends.js
 * @param {{ order(ac, facts, order), isRefused(id), canAsk() }} d.dcs dcs-pilot.js
 * @param {{ info }} d.log
 * @param {object|null} [d.taxiing] taxiing.js, null: DCS taxis them all
 */
function createArrival({ geometry, runway, dcs, ends, taxiing = null, log }) {
  /** The approach the strip clears it for, `{ end, procedure }`, or null. */
  function clearedFor(facts) {
    const { state, values: { approach } } = facts.lateral;
    const procedure = state === 'APPROACH_CLEARED' ? geometry.procedureOf(approach.type, approach.runwayEnd) : null;
    return procedure && { end: approach.runwayEnd, procedure };
  }

  /** What the way down looks like: whether it is DCS's to land (`isReady`: DCS can take one), and whether its pilot goes around. */
  function onTheWay(ac, facts, isReady) {
    const cleared = clearedFor(facts);
    const numbers = geometry.speedsOf(ac);
    if (!cleared || !numbers) return NOTHING_CLEARED;
    const { end, procedure } = cleared;
    const { alongNm, rightNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
    const { state, values } = facts.surface;
    const why = ac.step.name !== 'RELEASED' ? null : ownGoAround(alongNm, numbers, {
      needsClearance: geometry.isTowerHuman(end), isCleared: state === 'CLEARED_TO_LAND' && values.runwayEnd === end,
      onRunway: runway.onRunway(end, trackIdOf(ac)) });
    return { clearedEnd: end, alongNm, rightNm, aboveFt: aboveFt(ac, alongNm, procedure), fit: fitToLand(ac, procedure, numbers, { isTaken: isReady }), goesAround: why !== null, why,
      isLeaving: ac.step.name === 'RELEASED' && isLeaving(ac, procedure, numbers) };
  }

  /** Off the runway, for the first time or not yet with a parking place of ours: the aircraft with one, or null. */
  function takenOver(ac, facts, onRunway) {
    if (ac.step.name !== 'ROLLING_OUT' || onRunway || !taxiing?.isReady(ac.field) || ac.groundKt > TAXIES_KT) return null;
    const spot = taxiing.toldSpot(ac, facts) ?? taxiing.spotFor(ac.field, ac.dcsType, ac);
    return spot === null ? null : { ...ac, ground: { field: ac.field, spot, isIn: true } };
  }

  /** The aircraft on its way to the parking place its strip names. */
  function redirected(ac, facts) {
    const spot = ac.step.name === 'TAXIING_IN' ? taxiing?.toldSpot(ac, facts) ?? null : null;
    return spot === null || spot === ac.ground.spot ? ac : { ...ac, ground: { ...ac.ground, spot } };
  }

  /** Whether it climbs on our way again: DCS holds on to a landing for a while. */
  const isFollowing = (was, ac, dtS) => dtS > 0 && ac.step.forS >= FOLLOWS_AFTER_S && (ac.levelFt - was.levelFt) / dtS * 60 >= CLIMBING_FT_MIN;

  function stillFor(ac, onRunway, dtS) {
    return isDown(ac.step) && ac.groundKt < STANDS_KT && !onRunway ? ac.stillS + dtS : 0;
  }

  /** What the landing DCS was given says about the runway end: it landed there, or left the approach with nothing to explain it. */
  function learn({ step: was }, { step: is }, way, trackId) {
    if (was.name !== 'RELEASED') return;
    if (is.name === 'ROLLING_OUT') ends.lands(was.end);
    else if (is.name === 'BREAKING_OFF' && way.isLeaving && !way.goesAround && way.clearedEnd === was.end && !runway.isBusy(was.end, trackId)) ends.refuses(was.end);
  }

  /** Says why it goes around, with what it was doing: nothing else keeps that. */
  function logGoAround(ac, { why, isLeaving: leaves, clearedEnd, alongNm, rightNm, aboveFt: above }) {
    const reason = why ?? (ac.step.name !== 'RELEASED' ? 'NOT_GIVEN_TO_DCS_IN_TIME' : leaves ? 'DCS_LEFT_THE_APPROACH' : 'DCS_REFUSED');
    log.info('a traffic flight goes around', { id: ac.id, type: ac.dcsType, runwayEnd: clearedEnd, reason, step: ac.step.name, alongNm: alongNm.toFixed(1),
      rightNm: rightNm.toFixed(2), aboveGlidepathFt: Math.round(above), groundKt: Math.round(ac.groundKt), levelFt: Math.round(ac.levelFt) });
  }

  return {
    refusedEnds: ends.refused,
    /**
     * @param {object} was the aircraft a moment ago @param {object} flown where it is now
     * @param {object|null} facts its strip's; null: the strip ended, which only one that has landed outlives
     * @param {{ isInDcs: boolean, isFieldTaken: boolean, dtS: number }} q `isFieldTaken`: another is landing there. DCS takes the next one
     *   only after the one before has touched down, and sends one that comes earlier on a wide circle
     * @returns {{ ac: object, missed: boolean, isOver: boolean }} `missed`: the strip is to say that it goes around; `isOver`: it is taken away
     */
    look(was, flown, facts, { isInDcs, isFieldTaken, dtS }) {
      const ac = redirected(flown, facts);
      if (ac.field === null) return { ac, missed: false, isOver: false };
      const onRunway = isInDcs && ac.step.name !== 'FLYING' ? runway.ownOn(ac.field, trackIdOf(ac)) : null;
      const stillS = stillFor(ac, onRunway, dtS);
      const way = facts ? onTheWay(ac, facts, isInDcs && dcs.canAsk() && !isFieldTaken) : NOTHING_CLEARED;
      const taken = takenOver(ac, facts, onRunway);
      const taxi = ac.step.name === 'TAXIING_IN' ? taxiing?.look(ac, facts) ?? null : null;
      const { step, order, missed } = nextStep(ac.step, {
        ...way,
        canTaxi: taken !== null,
        isThere: taxi === null || taxi.isThere,
        stillS,
        isRefused: dcs.isRefused(ac.id) || way.isLeaving,
        isOnGround: onRunway !== null && onRunway.aglFt !== null && onRunway.aglFt < DOWN_FT,
        isFollowing: !isInDcs || isFollowing(was, ac, dtS),
        isPlayerNear: ac.step.name === 'PARKED' && runway.isPlayerWithin(PLAYER_NM, ac),
      }, dtS);
      // Off the final now, not at its next move: cleared again before that, it would fly on down the final and go around once more
      const around = missed && ac.approach ? { approach: { ...ac.approach, leg: 'AROUND' } } : {};
      const next = { ...(taken ?? ac), step, stillS, ...around };
      if (step.name === 'PARKED' && ac.step.name === 'TAXIING_IN') taxiing.letGo(ac.id);
      learn(ac, next, way, trackIdOf(ac));
      if (missed) logGoAround(ac, way);
      if (order !== null && order !== 'REMOVE') dcs.order(next, facts, order);
      return { ac: next, missed, isOver: order === 'REMOVE' || (taxi?.isStuck ?? false), shortOf: taxi?.shortOf ?? null };
    },
  };
}

module.exports = { createArrival };
