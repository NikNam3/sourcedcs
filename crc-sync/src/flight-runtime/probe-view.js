'use strict';

// The airspace probe for the flight wire (STATE-MODEL-PLAN-S4-ALERTS Task 17): per flight, from its bound track's view
// (lookups.track), its assigned altitude (vertical: alt, else a block's top; none: its Mode C), the fix it is cleared
// direct to (lateral DIRECT: the course toward it; else its own course), its airspace entries (airspace-reads.js
// entriesOf) and the airspaces the reader knows, alerts/airspace-probe.js's answer `{ airspace, minutes }` or null.
// Worked out once per flight per second of the mission clock (the wire asks it for every session).

const { probe } = require('../alerts/airspace-probe.js');
const { entriesOf } = require('../flight/airspace-reads.js');
const { assignedAltFt, directFix } = require('../flight/cleared-path.js');
const { fixAt } = require('./track-geometry.js');
const { bearingDeg } = require('./nav.js');

const STEP_SEC = 30;

/**
 * @param {{ areas: object, pointIndex: () => object|null, lookupsFor: (world) => object, clock: { now() },
 *   config: { lookAheadMin: number } }} deps `areas` the one airspace reader (airspace/areas.js)
 */
function createProbeView({ areas, pointIndex, lookupsFor, clock, config }) {
  let second = null;
  let cache = new Map();

  function inOutline(area) {
    const mid = area.hot.length ? ((area.hot[0].lo + area.hot[area.hot.length - 1].hi) / 2) * 100 : null;
    return (id, p) => areas.isInside(id, { ...p, altFt: mid ?? p.altFt });
  }

  function work(world, flightId) {
    const f = world.flights[flightId];
    const lookups = lookupsFor(world);
    const t = f && lookups.track(flightId);
    if (!t) return null;
    const assigned = assignedAltFt(f.facts);
    const isDescending = f.facts.lateral.state === 'APPROACH_CLEARED' && t.modeCFt < assigned; // on the approach it comes down as published (4-8-1)
    const altFt = (isDescending ? null : assigned) ?? t.modeCFt;
    const fix = fixAt(pointIndex(), directFix(f.facts));
    const courseTrue = fix ? bearingDeg(t, fix) : t.courseDeg;
    const known = areas.all().map(a => lookups.airspace(a.airspaceId)).filter(Boolean);
    const entered = new Set(entriesOf(world, flightId).map(e => e.airspaceId));
    const ctxFor = { airspaces: known, entered, lookAheadMin: config.lookAheadMin, stepSec: STEP_SEC,
      inOutline: (id, p) => inOutline(known.find(a => a.id === id))(id, { ...p, altFt }) };
    return probe({ lat: t.lat, lon: t.lon, courseTrue, groundSpeedKt: t.groundSpeedKt, altFt }, ctxFor);
  }

  return {
    /** @returns {{ airspace: string, minutes: number }|null} */
    probeOf(world, flightId) {
      const s = Math.floor(clock.now() / 1000);
      if (s !== second) { second = s; cache = new Map(); }
      if (!cache.has(flightId)) cache.set(flightId, work(world, flightId));
      return cache.get(flightId);
    },
  };
}

module.exports = { createProbeView };
