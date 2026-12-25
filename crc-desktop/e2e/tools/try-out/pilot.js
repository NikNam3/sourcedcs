'use strict';

/* One pilot of the try-out: does what the flight record says it was told, a second at a time. Pure but for `ac`, the
   aircraft it moves: { lat, lon, altFt, hdg (true), kt, missed, flown }. In the air it flies as crc-sync's own traffic does
   (crc-sync/src/traffic/fly.js, what the strip says from flight/cleared-path.js); taxi, takeoff and approach are here. */

const { clearedPath, flownOn } = require('../../../../crc-sync/src/flight/cleared-path');
const { step: flyPath, steer } = require('../../../../crc-sync/src/traffic/fly');
const { ahead, to, turn } = require('./geo');
const { ends, ramp, FIELD_FT, FAF_NM } = require('./field');

const TAXI_KT = 25;
const ROTATE_KT = 150;
const APPROACH_KT = 160;
const CLIMB_FT_S = 60; // a fighter's
const RATES = { upFtPerS: () => CLIMB_FT_S, downFtPerS: () => CLIMB_FT_S, mostDownFtMin: CLIMB_FT_S * 60, ktPerS: 4, degPerS: () => 3, minKt: 100, maxMach: 1.5 };
const GLIDE_FT_NM = 318;
const JOIN_NM = 5;   // final is joined no closer in than this
const DECIDE_NM = 1; // no landing clearance by here: go around
const MAG_VAR = 5;   // Adana, east: an assigned heading is magnetic

const near = (a, b, step) => (Math.abs(b - a) <= step ? b : a + Math.sign(b - a) * step);

function move(ac, dt) {
  Object.assign(ac, ahead(ac, ac.hdg, (ac.kt * dt) / 3600));
}

/** Taxi to a place; true once there. */
function taxi(ac, place, dt) {
  const { nm, deg } = to(ac, place);
  if (nm <= (TAXI_KT * dt) / 3600) { Object.assign(ac, { lat: place.lat, lon: place.lon, kt: 0 }); return true; }
  ac.hdg = deg; ac.kt = TAXI_KT;
  move(ac, dt);
  return false;
}

function takeOff(ac, end, dt) {
  const onIt = ac.rolling || taxi(ac, end.threshold, dt);
  if (!onIt) return;
  ac.rolling = true; ac.hdg = end.course;
  ac.kt = Math.min(ROTATE_KT, ac.kt + 8 * dt);
  if (ac.kt >= ROTATE_KT) ac.altFt += CLIMB_FT_S * dt;
  move(ac, dt);
}

/** Down final to the runway; stops on it when cleared to land, goes around when not. */
function approach(ac, end, cleared, dt) {
  const at = to(ac, end.threshold);
  if (ac.down) { ac.altFt = FIELD_FT; ac.hdg = end.course; ac.kt = near(ac.kt, 15, 8 * dt); move(ac, dt); return; }
  if (!ac.established) {
    const gate = to(ac, end.final);
    if (gate.nm < 1 || (at.nm < FAF_NM && at.nm > JOIN_NM && Math.abs(turn(at.deg, end.course)) < 10)) ac.established = true;
    else { fly(ac, { deg: gate.deg, altFt: Math.min(ac.altFt, FIELD_FT + FAF_NM * GLIDE_FT_NM + Math.max(0, gate.nm - 10) * 200), kt: gate.nm < 10 ? 200 : 280 }, dt); return; }
  }
  if (at.nm < DECIDE_NM && !cleared) { ac.missed = true; return; }
  if (at.nm <= (ac.kt * dt) / 3600 || Math.abs(turn(at.deg, end.course)) > 90) {
    Object.assign(ac, { lat: end.threshold.lat, lon: end.threshold.lon, down: true, altFt: FIELD_FT });
    return;
  }
  fly(ac, { deg: at.deg, altFt: FIELD_FT + at.nm * GLIDE_FT_NM, kt: APPROACH_KT }, dt);
}

/** `next`, an aircraft of fly.js, into the try-out's `ac`. */
const become = (ac, next) => { Object.assign(ac, { lat: next.lat, lon: next.lon, hdg: next.hdg, kt: next.kt, altFt: next.levelFt }); };

function fly(ac, { deg, altFt, kt }, dt) {
  become(ac, steer({ ...ac, levelFt: ac.altFt }, { course: deg, altFt, kt }, dt, RATES));
}

/** En route: what the strip says, climbing to 5,000 ft until it says an altitude. */
function flyStrip(ac, facts, points, dt) {
  const pointOf = (name) => points[name] ?? null;
  ac.flown = flownOn(facts, ac.flown, ac, pointOf);
  const path = clearedPath(facts, ac.flown, pointOf, ac);
  const altFt = ac.missed ? 2500 : path.altFt ?? Math.max(5000, ac.altFt);
  become(ac, flyPath({ ...ac, levelFt: ac.altFt, cruiseKt: ac.altFt < 10000 ? 300 : 420 }, { ...path, altFt, crossings: ac.missed ? [] : path.crossings },
    { pointOf, magVarAt: () => MAG_VAR, rates: RATES }, dt));
}

/**
 * @param {object} ac
 * @param {object|null} facts the flight's facts, null with no flight: it stays as it is
 * @param {{ [fix: string]: { lat, lon } }} points
 * @param {number} dt seconds
 */
function step(ac, facts, points, dt) {
  const surface = facts?.surface ?? { state: null, values: {} };
  const v = surface.values ?? {};
  const airborne = ac.altFt > FIELD_FT + 50 || ac.established;
  if (!airborne && !ac.down) {
    const at = ends[v.runwayEnd ?? v.holdShort?.at(-1)];
    if (surface.state === 'CLEARED_FOR_TAKEOFF' && at) takeOff(ac, at, dt);
    else if (ac.rolling && ac.kt > 100) takeOff(ac, { course: ac.hdg }, dt);
    else if (surface.state === 'LUAW' && at) { if (taxi(ac, at.threshold, dt)) ac.hdg = at.course; }
    else if (['TAXIING', 'HOLDING_SHORT'].includes(surface.state)) taxi(ac, v.afterLanding ? ramp(ac.stand) : (at ?? Object.values(ends)[0]).holdShort, dt);
    else ac.kt = 0;
    return;
  }
  ac.rolling = false;
  if (ac.down && surface.state === 'TAXIING') { ac.down = false; ac.established = false; taxi(ac, ramp(ac.stand), dt); return; }
  const cleared = surface.state === 'CLEARED_TO_LAND' || surface.state === 'LANDED';
  const lateral = facts?.lateral;
  if (lateral?.version !== ac.lateralVersion) { ac.lateralVersion = lateral?.version; ac.missed = false; ac.established = false; }
  const end = ends[lateral?.values?.approach?.runwayEnd ?? (cleared ? v.runwayEnd : null)];
  if (ac.down) { approach(ac, end ?? ends[v.runwayEnd] ?? { course: ac.hdg }, true, dt); return; }
  if (end && !ac.missed && (lateral?.state === 'APPROACH_CLEARED' || cleared)) { approach(ac, end, cleared, dt); return; }
  flyStrip(ac, facts, points, dt);
}

module.exports = { step };
