'use strict';

// What the automatic Center knows of an arrival and its field, read when asked and never kept: the approach in use and where it
// starts, who is before it, who a human works there, how high the ground is on its way. No field is named: it is the one its aircraft is
// made to land at (`landsAt`), or has landed at.

const { haversineM } = require('../geo.js');
const { ROLES } = require('../facility/roles.js');
const { approachInUse } = require('../flight/approach-in-use.js');
const { compareIds } = require('../flight/requests.js');
const { legsOver, pointsAlong } = require('../flight/along.js');
const { floorFtAt, keptFt } = require('../pilot-minimum.js');
const { sideFor } = require('./way-ahead.js');

const M_PER_NM = 1852;
const GROUND_EVERY_NM = 2;
const GROUND_BESIDE = [[0, 0], ...[0.035, 0.07].flatMap(by => [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]]
  .map(([north, east]) => [north * by, east * by * 1.2]))]; // degrees, about 2 and 4 NM (91.177 a 1)
const NEAR_NM = 10; // the 5 NM of 5-5-4, and as much again until the next look
const STACK_NM = 40; // from a start fix: its holding pattern, the turns to the final and the way there from the other side
const APART_FT = 1000; // 4-5-1
const AWAY_NM = 50; // an exit nearer to the field than that leads nowhere
const LEVEL_OFF_FT = 200;
const ON_IT = Object.freeze(['APPROACH_CLEARED', 'MISSED_APPROACH']);

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;

/** The start fix farther out: an aircraft that went around begins there again, whatever its type (human). */
const OUTER_START = 'HI';

const goesAround = ({ changes }) => changes.some(c => c.ref.type === 'fact' && c.ref.fact === 'lateral' && c.to?.state === 'MISSED_APPROACH' && c.from?.state !== 'MISSED_APPROACH');

/** How often it went around with no controller sending it, one after the other. */
function missesOf(items) {
  let misses = 0;
  for (const item of items) {
    const { source } = item;
    if (goesAround(item)) misses = source === 'world' ? misses + 1 : 0;
  }
  return misses;
}

/** How long ago it landed, in seconds. */
function landedFor(items, now) {
  const landing = items.findLast(({ changes }) => changes.some(c => c.ref.type === 'fact' && c.ref.fact === 'surface' && c.to?.state === 'LANDED' && c.from?.state !== 'LANDED'));
  return landing ? (now - landing.at) / 1000 : Infinity;
}

/** The altitude it was first given, less 1,000 ft: the way back is the other direction (4-5-1). */
function cruiseBack(items) {
  const first = items.flatMap(i => i.changes).find(c => c.ref.type === 'fact' && c.ref.fact === 'vertical' && Number.isInteger(c.to?.values.alt));
  return first ? (first.to.values.alt - 10) * 100 : null;
}

/**
 * @param {object} d
 * @param {{ endsOfField, endGeometry, runwayOwner, facilityOf, positionsOf, roleOf }} d.directory the facility directory
 * @param {(pos) => string} d.whoWorks flight-runtime/who-works.js @param {(name) => { lat, lon }|null} d.pointOf
 * @param {(lat, lon) => number|null} d.groundFt the ground's height, null where it is not known
 * @param {() => { name, lat, lon, exit }[]} [d.points] the published points
 */
function createArrivalPicture({ directory, whoWorks, pointOf, groundFt, points = () => [] }) {
  const humanAt = (pos) => (pos !== null && whoWorks(pos) === 'HUMAN' ? pos : null);

  function highestGround(track, fix) {
    let most = 0;
    const legs = legsOver(track, [fix]).slice(0, 1);
    for (const p of [...pointsAlong(legs, GROUND_EVERY_NM, legs[0].toNm), fix]) {
      for (const [north, east] of GROUND_BESIDE) {
        const ft = groundFt(p.lat + north, p.lon + east);
        if (ft === null) return null;
        most = Math.max(most, ft);
      }
    }
    return most;
  }

  /** The altitude it has: what the strip assigns, or the higher level its pilot kept because that was too low where it was told. */
  function hasFt({ vertical }, limited) {
    const { alt = null } = vertical.values;
    return alt === null ? null : Math.max(alt * 100, keptFt(limited, vertical) ?? 0);
  }

  /** The arrivals of the field still to be cleared for an approach, the first to land first: who holds, the lowest of them, then who is nearest. */
  function waiting(world, lookups, field, at) {
    const all = Object.values(world.flights).filter(f => f.life.state === 'ACTIVE' && !ON_IT.includes(f.facts.lateral.state) && f.facts.surface.state !== 'LANDED')
      .map(f => ({ id: f.id, isHolding: f.facts.lateral.state === 'HOLDING', alt: f.facts.vertical.values.alt ?? Infinity, track: lookups.aircraft(f.id) })).filter(f => f.track?.landsAt === field);
    return all.map(f => ({ ...f, nm: nmBetween(f.track, at) }))
      .sort((a, b) => Number(b.isHolding) - Number(a.isHolding) || (a.isHolding ? (a.alt < b.alt ? -1 : Number(a.alt > b.alt)) : a.nm - b.nm) || compareIds(a.id, b.id)).map(f => f.id);
  }

  /** The lowest it may be given above whoever is near and below it, or below it around the same start fix; 0 with nobody there. */
  function aboveOthers(world, lookups, id, track, start) {
    const isAtStart = (p) => start !== null && nmBetween(p, start) < STACK_NM;
    let floorFt = 0;
    for (const { id: other, life, facts: { surface, vertical } } of Object.values(world.flights)) {
      const at = other !== id && life.state === 'ACTIVE' && surface.state === 'AIRBORNE' ? lookups.aircraft(other) : null;
      const isNear = at && (nmBetween(at, track) < NEAR_NM || (at.landsAt === track.landsAt && isAtStart(at) && isAtStart(track)));
      if (!isNear || at.altFt > track.altFt || (at.altFt === track.altFt && compareIds(id, other) < 0)) continue;
      const assignedFt = (vertical.values.alt ?? 0) * 100;
      floorFt = Math.max(floorFt, at.altFt > assignedFt + LEVEL_OFF_FT ? Math.ceil(at.altFt / 1000) * 1000 + APART_FT : assignedFt + APART_FT);
    }
    return floorFt;
  }

  /** Whether somebody around the same start fix is above it, up to `ft`: no climb there (4-5-1). */
  const isUnderOthers = (world, lookups, id, track, start, ft) => Object.values(world.flights).some(({ id: other, life, facts: { surface } }) => {
    const at = other !== id && life.state === 'ACTIVE' && surface.state === 'AIRBORNE' ? lookups.aircraft(other) : null;
    return Boolean(at) && at.landsAt === track.landsAt && nmBetween(at, start) < STACK_NM && at.altFt > track.altFt && at.altFt < ft + APART_FT;
  });

  /** The start for one that went around: the outer one; the lowest where it holds too low for that and others are above it. */
  function startAgain({ world, lookups, flight, track, procedure }) {
    const outer = procedure.starts.find(s => s.name === OUTER_START && pointOf(s.fix));
    const { lateral, vertical } = flight.facts;
    if (!outer || lateral.state !== 'HOLDING' || (vertical.values.alt ?? Infinity) * 100 >= outer.minFt) return outer;
    if (!isUnderOthers(world, lookups, flight.id, track, pointOf(outer.fix), outer.minFt)) return outer;
    return procedure.starts.filter(s => pointOf(s.fix)).reduce((low, s) => (s.minFt < low.minFt ? s : low));
  }

  /** The way out for one that leaves without landing: back over the fixes it came by; where the start of the approach was the only one (its limit), over the exit nearest to the field. */
  function backOver({ route, limit }, starts, threshold) {
    const came = (route ?? []).filter(name => name !== limit && !starts.some(s => s.fix === name) && pointOf(name)).reverse();
    if (came.length) return came;
    const exits = points().filter(p => p.exit && pointOf(p.name)).map(p => ({ name: p.name, nm: nmBetween(p, threshold) })).filter(p => p.nm >= AWAY_NM);
    return exits.sort((a, b) => a.nm - b.nm || (a.name < b.name ? -1 : 1)).slice(0, 1).map(p => p.name);
  }

  /** The procedure one that went around flies the missed approach of, whichever end is in use by now; null for any other. */
  function flownOf({ facts: { lateral } }, lookups) {
    const { approach } = lateral.values;
    return lateral.state === 'MISSED_APPROACH' && approach ? lookups.procedure(approach.type, approach.runwayEnd) : null;
  }

  /** Whether another is on an approach there, a player too. */
  const isBusy = (world, lookups, field, id) => Object.values(world.flights).some(({ id: other, life, facts: { lateral, surface } }) => other !== id
    && life.state === 'ACTIVE' && ON_IT.includes(lateral.state) && surface.state !== 'LANDED'
    && (lookups.fieldOf(lateral.values.approach?.runwayEnd) === field || lookups.aircraft(other)?.landsAt === field));

  return {
    threshold: (field) => directory.endGeometry(directory.endsOfField(field)[0]).threshold,
    /** @param {{ flight, field: string, track, items: object[], world, lookups, startName: string|null, now: number }} q `startName` the start its type heads for
     *   the first time */
    of({ flight, field, track, items, world, lookups, startName, now }) {
      const ends = directory.endsOfField(field);
      const { threshold } = directory.endGeometry(ends[0]);
      const approach = approachInUse({ world, lookups, ends, refusedEnds: track.refusedEnds });
      const procedure = approach && lookups.procedure(approach.type, approach.runwayEnd);
      const again = procedure && items.some(goesAround) ? startAgain({ world, lookups, flight, track, procedure }) : null;
      const published = procedure && (again ?? procedure.starts.find(s => s.name === startName) ?? (procedure.starts.length === 1 ? procedure.starts[0] : null));
      const start = published && pointOf(published.fix) ? published : null;
      const towerPos = directory.runwayOwner(field);
      const approaches = directory.positionsOf(directory.facilityOf(towerPos)).filter(p => directory.roleOf(p) === ROLES.AP);
      const nmToStart = start ? nmBetween(track, start) : null;
      const line = start ? waiting(world, lookups, field, start) : [];
      return {
        approach, start, missedFt: (flownOf(flight, lookups) ?? procedure)?.missed.climbFt ?? null, nmToStart, nmToField: nmBetween(track, threshold),
        minutesToStart: start && track.groundSpeedKt > 0 ? nmToStart / track.groundSpeedKt * 60 : null,
        holdSide: start?.hold ? sideFor((start.hold.outboundTrue + 180) % 360) : start && sideFor(track.courseDeg ?? 0),
        before: Math.max(0, line.indexOf(flight.id)),
        isBusy: isBusy(world, lookups, field, flight.id),
        levelFt: track.altFt, assignedFt: hasFt(flight.facts, track.limited),
        get aboveOthersFt() { return aboveOthers(world, lookups, flight.id, track, start); },
        get highestGroundFt() { return highestGround(track, start); },
        /** the lowest its pilot takes here, null where the ground is not known */
        get lowestHereFt() { return floorFtAt(track, groundFt); },
        approachPos: approaches.length === 1 ? humanAt(approaches[0]) : null,
        towerPos: humanAt(towerPos),
        landedS: landedFor(items, now), misses: missesOf(items), cruiseFt: cruiseBack(items),
        get backWay() { return backOver(flight.facts.clearance.values, procedure?.starts ?? [], threshold); },
      };
    },
  };
}

module.exports = { createArrivalPicture };
