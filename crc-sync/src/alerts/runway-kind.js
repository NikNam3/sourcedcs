'use strict';

// The runway safety logic as an alert kind (STATE-MODEL-PLAN-S4-ALERTS Task 12; alerts/index.js's kind contract). Per
// towered field of the directory: the layout (runway-layout.js, once), the picture's targets near it turned into
// occupancy (runway-occupancy.js), the alerts (runway-safety.js). Shown to the field's LC Positions (ASDE-X is the
// tower's), never by track control; audible. The tower's own inhibits live here:
//   inhibitTarget(trackId, on)    the per-target inhibit (the square around the target, Task 13)
//   arrivalsOff(positionId, on)   the arrival alerts off at a Position for config.arrivalsOffSec
// A formation member takes no part (its lead is the one tracked; alerts/inhibits.js). Nothing on the wire carries
// `tracks`: ASDE-X is the tower's own surveillance, so the record names its targets with their positions instead and
// the hub's "sees every track" filter does not apply (tracks: []).

const { ROLES } = require('../facility/roles.js');
const { distanceM } = require('../flight-runtime/nav.js');
const { targetOf } = require('./target.js');
const { runwayStatusOf } = require('../flight/world-reads.js');
const { runwayLayout } = require('./runway-layout.js');
const { occupancy } = require('./runway-occupancy.js');
const { runwaySafety } = require('./runway-safety.js');

const NEAR_FIELD_M = 10000;

/**
 * @param {object} deps
 * @param {object} deps.directory the facility directory (fieldIds, towered, fieldLayout, positionsWithRole, fieldsOf)
 * @param {() => object|null} deps.missionData the airports' elevations (surveillance/airborne.js footprintElevationM)
 * @param {(lat, lon) => number|null} deps.convergenceAt grid to true
 * @param {() => object} deps.world the flight store's world (the runway's status)
 * @param {(track) => string|null} deps.callsignFor
 * @param {() => Map<string, string>} deps.formationMemberTracks alerts/inhibits.js
 * @param {{ arrivalSec, alignDeg, rollingKt, arrivalsOffSec }} deps.config alerting.json runwaySafety
 * @param {{ now: () => number }} deps.clock the mission clock
 */
function createRunwayKind(deps) {
  const { directory, missionData, convergenceAt, world, callsignFor, formationMemberTracks, config, clock } = deps;
  const fields = directory.fieldIds().filter(f => directory.towered(f) === true);
  const layouts = new Map(fields.map(f => [f, runwayLayout(f, directory.fieldLayout(f))]));
  const towerOf = new Map(fields.map(f => [f, new Set(directory.positionsWithRole(ROLES.LC).filter(p => directory.fieldsOf(p).includes(f)))]));
  const inhibited = new Set();
  const arrivalsOffUntil = new Map(); // positionId -> mission ms

  return {
    find(tracks) {
      const air = tracks.filter(t => t.category === 1 || t.category === 2 || t.category === 4); // aircraft and ground vehicles
      const excluded = new Set([...inhibited, ...formationMemberTracks().keys()]);
      const byId = new Map(air.map(t => [String(t.id), t]));
      const now = clock.now();
      const md = missionData();
      const out = [];
      for (const [fieldId, layout] of layouts) {
        const near = air.filter(t => Number.isFinite(t.lat) && distanceM(t, layout.origin) <= NEAR_FIELD_M).map(t => targetOf(t, { missionData: md, convergenceAt }));
        const found = runwaySafety(layout, occupancy(layout, near, config), {
          statusOf: (end) => runwayStatusOf(world(), end),
          callsignOf: (id) => callsignFor(byId.get(id)) || id,
          excluded,
        });
        const tower = towerOf.get(fieldId);
        for (const a of found) {
          const shownAt = (p) => tower.has(p.positionId) && !(a.arrival && (arrivalsOffUntil.get(p.positionId) ?? 0) > now);
          out.push({ alert: { ...a, tracks: [], flights: [], audible: true }, flights: [], positions: tower, shownAt });
        }
      }
      return out;
    },
    inhibitTarget(trackId, on) { if (on) inhibited.add(String(trackId)); else inhibited.delete(String(trackId)); },
    inhibitedTargets: () => [...inhibited],
    arrivalsOff(positionId, on) {
      if (on) arrivalsOffUntil.set(positionId, clock.now() + config.arrivalsOffSec * 1000);
      else arrivalsOffUntil.delete(positionId);
    },
    arrivalsOffAt: (positionId) => (arrivalsOffUntil.get(positionId) ?? 0) > clock.now(),
    forget(liveIds) { for (const id of [...inhibited]) if (!liveIds.has(id)) inhibited.delete(id); },
  };
}

module.exports = { createRunwayKind };
