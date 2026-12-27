'use strict';

// Which aircraft of the traffic DCS flies, and where it is told to go (docs/adr/0197). The fleet asks once a second for each one;
// the answer is where DCS has it, or that crc-sync flies it on. What it says is all read again each time: an aircraft is DCS's as
// long as DCS reports it inside the map, whoever made it and when.
//   in     IN_NM inside the map's edge, and the way stays inside for STAY_S: no change for a corner or half a hold. crc-sync flies
//          on until DCS's first report. None after SPAWN_S: it is taken out again and tried later, each time later
//   out    at the edge crc-sync flies on from the last report and DCS's aircraft is removed
//   way    the points of look-ahead.js, sent anew when the strip's path, level or speed changed, and before they run out
//   silent no report for SILENT_S (the link): crc-sync flies on for the time it missed; the next report counts again
//   lost   shot down, crashed: DCS says it is no more, and in LOST_S neither the link broke nor a mission was loaded. The strip
//          stays for its controller, without a target (the automatic Center ends its own, automation/center-duties.js)
//   cold   one that is to take off is put into its parking place, PARK_TRIES times; after that it is lost
//   own    one that taxis, takes off, lands or has landed (phase.js isDcsOwn) is DCS's alone: no way is sent, no report means no target, and crc-sync
//          does not take it over. Unreported for GONE_S with the link up it is not there any more: another mission, or taken away
// With no map known nothing is inside. Nothing here moves an aircraft of its own: fly.js does.

const { flownOn, assignedAltFt } = require('../flight/cleared-path.js');
const { holdLimitOf } = require('../flight/clearance-limit.js');
const { MS_PER_KT } = require('../units.js');
const { throughAir } = require('../wind.js');
const { approachOf, onApproach } = require('./fly.js');
const { limitedOn } = require('./limits.js');
const { lookAhead } = require('./look-ahead.js');
const { isDcsOwn } = require('./phase.js');
const { startLua } = require('./dcs-parking-lua.js');
const { landLua, breakLua } = require('./dcs-landing-lua.js');

const IN_NM = 5;
const STAY_S = 10 * 60;
const SPAWN_S = 20;
const PARK_TRIES = 3;
const SILENT_S = 12;
const LOST_S = 30;
const GONE_S = 60;
const LOOK_AGAIN_S = 60;
const LATEST_TRY_S = 15 * 60;
const RENEW_S = 4 * 60;      // before the points run out
const ROUTE_AGAIN_S = 10;
const PATTERN_FT = 5000;     // where the way after a takeoff begins
const LATE_S = 15;           // how far DCS may be behind the points

const norm = (deg) => ((deg % 360) + 360) % 360;
/**
 * @param {object} d
 * @param {object} d.dcs dcs-aircraft.js @param {() => boolean} d.linkUp
 * @param {object} d.geometry fleet.js's, with `insideMapNm(place)`, `altMFor(levelFt)` and `runwayAt(field)`, a threshold of it
 * @param {{ now(): number }} d.wallClock @param {{ info, warn }} d.log
 */
function createDcsPilot({ dcs, linkUp, geometry, wallClock, log }) {
  const { insideMapNm, convergenceAt, pressureAltFt, altMFor, windOver, pointOf, runwayAt } = geometry;
  const orders = new Map(); // id -> { key, at, untilS, over }: the way DCS has, or is being given
  const tries = new Map();  // id -> { at: when it was asked for or null, count, notBefore }

  const refused = new Set(); // ids whose landing DCS did not take
  const owed = new Set();    // ids whose way back could not be sent
  const unseen = new Map();  // id -> since when DCS has not reported one that is its own

  const kept = [orders, tries, refused, owed, unseen];

  const now = () => wallClock.now();
  /** What a new way depends on: the clearance and its limit, the level and the speed as given. */
  const keyOf = (ac, facts) => [...['lateral', 'vertical', 'speed'].map(name => facts[name]?.version ?? 0), holdLimitOf(facts, pointOf, ac.field !== null)].join();
  const triesOf = (id) => tries.get(id) ?? { at: null, count: 0, notBefore: -Infinity };
  const inS = (s) => now() + s * 1000;
  const forDcs = ({ lat, lon, levelFt, kt }) => ({ lat, lon, kt, altM: altMFor(levelFt) });

  /** The aircraft where DCS reports it; without `facts` its strip has ended. */
  function reported(ac, unit, facts) {
    const { lat, lon } = unit;
    const gamma = convergenceAt(lat, lon) ?? 0;
    const levelFt = pressureAltFt(unit.alt);
    const hdg = unit.heading === null ? ac.hdg : norm(unit.heading + gamma);
    // a zero is not on the wire: one that stands still comes with no speed and no course, one without a velocity with null
    const course = Number.isFinite(unit.course) ? norm(unit.course + gamma) : hdg;
    const groundKt = unit.groundSpeed === null ? ac.groundKt : (unit.groundSpeed ?? 0) / MS_PER_KT;
    const there = { ...ac, lat, lon, levelFt, hdg, course, groundKt, kt: throughAir(course, groundKt, windOver(levelFt)).kt,
      flown: facts ? flownBy(ac, facts, { lat, lon }) : ac.flown };
    if (!facts) return there;
    return onApproach({ ...there, limited: limitedOn(there, facts, assignedAltFt(facts), geometry) }, approachOf(there, facts, geometry));
  }

  /** What it has flown over: by where it is, or by its points where DCS cut a corner. */
  function flownBy(ac, facts, place) {
    const flown = flownOn(facts, ac.flown, place, pointOf, ac.field !== null);
    const order = orders.get(ac.id);
    if (order?.key !== keyOf(ac, facts)) return flown;
    const sinceS = (now() - order.at) / 1000 - LATE_S;
    const planned = order.over.findLast(o => o.s <= sinceS)?.flown;
    const isFarther = planned?.version === flown.version && (planned.behind.length > flown.behind.length || (planned.fix && !flown.fix));
    return isFarther ? planned : flown;
  }

  function orderOf(ac, way, facts) {
    return { key: keyOf(ac, facts), at: now(), untilS: way.untilS, over: way.over };
  }

  /** Gives DCS a new way when the one it has is not what the strip says, or runs out. */
  function direct(ac, facts) {
    const order = orders.get(ac.id);
    if (order && (order.key === keyOf(ac, facts) ? now() < order.at + (order.untilS - RENEW_S) * 1000 : now() < (order.notBefore ?? 0))) return;
    if (!dcs.canAsk()) return;
    const way = lookAhead(ac, facts, geometry);
    const next = orderOf(ac, way, facts);
    const sent = dcs.route(ac.id, way.points.map(forDcs), (ok) => {
      if (!ok && orders.get(ac.id) === next) orders.set(ac.id, { ...next, key: null, notBefore: inS(ROUTE_AGAIN_S) });
    });
    if (sent) orders.set(ac.id, next);
  }

  /** Asks DCS for the aircraft when it is time to; crc-sync flies it meanwhile. */
  function offer(ac, facts) {
    const t = triesOf(ac.id);
    if (t.at !== null) {
      if (now() - t.at < SPAWN_S * 1000) return;
      const waitS = Math.min(LATEST_TRY_S, LOOK_AGAIN_S * 2 ** t.count);
      tries.set(ac.id, { at: null, count: t.count + 1, notBefore: inS(waitS) });
      orders.delete(ac.id);
      dcs.remove(ac.id);
      log.warn('a traffic flight did not appear in DCS', { id: ac.id, type: ac.dcsType, tries: t.count + 1, againInS: waitS });
      return;
    }
    if (now() < t.notBefore || insideMapNm(ac) < IN_NM || dcs.isLeaving(ac.id) || !dcs.isReady()) return;
    const way = lookAhead(ac, facts, geometry);
    if (way.points.some(p => p.s <= STAY_S && insideMapNm(p) < 0)) {
      tries.set(ac.id, { ...t, notBefore: inS(LOOK_AGAIN_S) });
      return;
    }
    const sent = dcs.spawn(ac.id, { type: ac.dcsType, paint: ac.paint, fuelKg: ac.fuelKg,
      gridHdg: norm(ac.hdg - (convergenceAt(ac.lat, ac.lon) ?? 0)), points: [ac, ...way.points].map(forDcs),
      landsAt: ac.field === null ? null : runwayAt(ac.field) }, () => {});
    if (!sent) return;
    tries.set(ac.id, { ...t, at: now() });
    orders.set(ac.id, orderOf(ac, way, facts));
  }

  /** Puts one in its parking place. @returns {boolean} whether DCS does not take it */
  function park(ac, facts) {
    const t = triesOf(ac.id);
    if (t.at !== null && now() - t.at < SPAWN_S * 1000) return false;
    if (t.count >= PARK_TRIES) return true;
    if (dcs.isLeaving(ac.id) || !dcs.isReady()) return false;
    const { points } = lookAhead({ ...ac, kt: ac.cruiseKt, levelFt: PATTERN_FT }, facts, geometry);
    const sent = dcs.park(ac.id, { type: ac.dcsType, paint: ac.paint, fuelKg: ac.fuelKg, spot: ac.ground.spot, runwayAt: runwayAt(ac.ground.field), points: points.map(forDcs) }, () => {});
    if (sent) tries.set(ac.id, { ...t, at: now(), count: t.count + 1 });
    return false;
  }

  function forget(id) {
    for (const known of kept) known.delete(id);
  }

  /** One that is DCS's own: where it is, no target without a report, `isGone` after GONE_S of none. */
  function ownOf(ac, report, facts) {
    if (report && report.ageS < SILENT_S) {
      unseen.delete(ac.id);
      return { ac: reported(ac, report.unit, facts), by: 'DCS' };
    }
    if (!unseen.has(ac.id) || !dcs.isReady()) unseen.set(ac.id, now());
    return { by: 'NOBODY', isGone: now() - unseen.get(ac.id) >= GONE_S * 1000 };
  }

  /** The landing or the way back, as phase.js says. A landing DCS did not take is `refused`; a way back that did not go out is tried again. */
  function order(ac, facts, asked) {
    const what = asked === 'ROUTE' && owed.has(ac.id) ? 'BREAK' : asked;
    for (const known of [refused, owed]) known.delete(ac.id);
    if (what === 'ROUTE') {
      orders.delete(ac.id);
      direct(ac, facts);
      return;
    }
    if (what === 'START') {
      if (!dcs.order(ac.id, 'start', (name) => startLua({ name }), (ok) => { if (!ok) refused.add(ac.id); })) refused.add(ac.id);
      return;
    }
    const failed = what === 'BREAK' ? owed : refused;
    const runwayAt = geometry.runwayAt(ac.field);
    const kt = geometry.speedsOf(ac).finalKt;
    const way = what === 'BREAK' ? lookAhead(ac, facts, geometry) : null;
    const luaOf = (name) => (way ? breakLua({ name, runwayAt, kt, points: way.points.map(forDcs) }) : landLua({ name, runwayAt, kt }));
    const sent = dcs.order(ac.id, what.toLowerCase(), luaOf, (ok) => { if (!ok) failed.add(ac.id); });
    if (!sent) failed.add(ac.id);
    if (way) orders.set(ac.id, orderOf(ac, way, facts)); else orders.delete(ac.id);
  }

  return {
    /**
     * @returns {{ ac: object, by: 'DCS'|'CRC'|'NOBODY', missedS: number|null, lost: boolean, isGone: boolean }} `CRC`: crc-sync flies `ac` on, for
     *   `missedS` where DCS had it last, else for the tick; `NOBODY`: DCS says it is no more, `lost` once that is certain, or does not
     *   report one of its own, `isGone` once that is
     */
    fly(ac, facts) {
      const answer = (by, more = {}) => ({ ac, by, missedS: null, lost: false, isGone: false, ...more });
      const goneS = dcs.goneS(ac.id);
      if (goneS !== null) {
        if (linkUp()) return answer('NOBODY', { lost: goneS >= LOST_S });
        dcs.forget(ac.id);
        if (!isDcsOwn(ac.step)) return answer('CRC', { missedS: goneS });
      }
      const report = dcs.reportOf(ac.id);
      if (ac.step.name === 'COLD' && !report) return answer('NOBODY', { isGone: facts !== null && park(ac, facts) });
      if (isDcsOwn(ac.step)) return answer('DCS', ownOf(ac, report, facts));
      if (!report) {
        offer(ac, facts);
        return answer('CRC');
      }
      if (report.ageS >= SILENT_S) {
        dcs.forget(ac.id);
        orders.delete(ac.id);
        return answer('CRC', { missedS: report.ageS });
      }
      const there = reported(ac, report.unit, facts);
      if (insideMapNm(there) < 0) {
        dcs.remove(ac.id);
        forget(ac.id);
        log.info('a traffic flight left DCS', { id: ac.id });
        return answer('CRC', { ac: there, missedS: report.ageS });
      }
      if (tries.delete(ac.id)) log.info('a traffic flight is in DCS', { id: ac.id, type: ac.dcsType });
      if (ac.step.name === 'FLYING') direct(there, facts);
      return answer('DCS', { ac: there });
    },
    order,
    canAsk: dcs.canAsk,
    isRefused: (id) => refused.has(id),
    /** Once a second, first: removes what DCS reports and is no aircraft of `ids` (any more). */
    tick(ids) {
      for (const id of dcs.ids()) if (!ids.has(id)) dcs.remove(id);
      for (const id of kept.flatMap(known => [...known.keys()])) if (!ids.has(id)) forget(id);
      dcs.tick();
    },
    missionLoaded() {
      for (const known of kept) known.clear();
      dcs.missionLoaded();
    },
  };
}

module.exports = { createDcsPilot };
