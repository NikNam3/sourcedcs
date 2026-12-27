'use strict';

// One look a second at every aircraft moved on the ground (docs/adr/0221): its way over the field's taxiways from what it was told (word.js),
// how far it may go on it (how-far.js), and the order for the DCS side (hook.js). What is kept is the way each one has.
//   - a way is worked out when what it was told changes, from where it is then
//   - no way over the taxiways it was given: it stands, and that is logged once
//   - the DCS side could not take the way (too few points left in DCS's own): DCS drives it on over its own, and it still stands on our word
//   - NO_ROOM for a way over a slot in the last chance: it goes to the hold line instead
//   - OTHER_END: DCS takes off from the other end of that runway only (movement.lua): it stays where it is
//   - what the DCS side says counts only for the way it names: just after a new one it still speaks of the last
//   - its place on the way is the DCS side's; before that has it, where it is

const { localM } = require('../flight-runtime/nav.js');
const { alongLine, lengths } = require('./geometry.js');
const { routeOver } = require('./route.js');
const { routeOverSlot, routeInOverSlot } = require('./last-chance.js');
const { howFar, takes, BESIDE_M } = require('./how-far.js');

const OTHER_END = 'OTHER_END';
const AHEAD_M = 150; // of a way others are told of
const SLOT_M = 20;
const CLEAR_M = 2;   // between its wing and what stands beside its way

/**
 * @param {object} d
 * @param {{ of(field) }} d.networks network.js @param {object} d.hook hook.js @param {{ now() }} d.wallClock @param {{ warn }} d.log
 */
function createMover({ networks, hook, wallClock, log }) {
  const ways = new Map(); // id -> { text, key, route, alongM, objectId, takes, behindId, why } `takes` runway ends, `behindId` whom it waits for; `why` the DCS side did not take it, null: it did, or has not said
  const slotless = new Set(); // ids whose way over a slot DCS had too few points for
  let made = 0;

  /** The way over a slot in the last chance, or null: `slot` `{ id, runwayEnd }`, the row's end. */
  const overSlot = (net, from, { end, spot, slot, via }) => (end !== null ? routeOverSlot(net, { from, runwayEnd: end, slot: slot.id, via })
    : routeInOverSlot(net, { from, runwayEnd: slot.runwayEnd, slot: slot.id, spot, via }));
  const isPast = (way) => Boolean(way) && (way.isPast || (way.route?.slotM !== undefined && way.alongM > way.route.slotM + SLOT_M));

  function wayFor(id, net, at, { end, via, spot, slot = null, isSafe = false }) {
    const text = `${net.field} ${end ?? spot} ${slot?.id ?? ''} ${via?.join(' ') ?? ''}`;
    const had = ways.get(id);
    // cleared onto the runway its taxi route is gone from the strip: the way over its slot leads there already
    if (had?.text === text || (had?.end === end && had.slot === (slot?.id ?? null) && had.route?.slotM !== undefined && via === null)) return had;
    const over = slot !== null && !isSafe && !isPast(had) ? overSlot(net, at, { end, spot, slot, via }) : null;
    const route = over ?? (end === null && spot === null ? null : routeOver(net, { from: at, to: end !== null ? { runwayEnd: end } : { spot }, via }));
    if (!route && (end ?? spot) !== null) log.warn('no way over the taxiways', { id, from: `${at.lat.toFixed(5)} ${at.lon.toFixed(5)}`, to: end ?? spot, via });
    const way = { text, end, slot: slot?.id ?? null, route, isPast: isPast(had), waitsM: null, alongM: 0, takes: [], behindId: null, why: null, key: `${wallClock.now().toString(36)}-${made += 1}` };
    ways.set(id, way);
    return way;
  }

  /** Where the way leads next, for the others. */
  function aheadOf(id) {
    const way = ways.get(id);
    if (!way?.route) return [];
    const at = lengths(way.route.points);
    return way.route.points.filter((_p, i) => at[i] > way.alongM && at[i] < Math.min(way.alongM + AHEAD_M, way.waitsM ?? Infinity));
  }

  return {
    /**
     * @param {{ id, objectId: number, lat, lon, hdg: number|null, kt: number, noseM: number }} ac `hdg` null: in its parking place
     * @param {string} field @param {object} word word.js's, and `spot` for one that taxis in, `slot` `{ id, runwayEnd }` for one that waits in the last chance, `isSafe` it did after its landing
     * @param {{ id, lat, lon, noseM }[]} others aircraft on the ground, itself not among them
     * @returns {{ why: string|null, isFree: boolean, shortOf: string[]|null, isAtStop: boolean, leftM: number|null }} `isFree` it is past the hold line of its
     *   runway and nothing holds it: it takes off; `leftM` to the end of its way, null with none
     */
    move(ac, field, word, others) {
      const net = networks.of(field);
      const local = (p) => ({ ...p, ...localM(net.origin, p) });
      const at = local(ac);
      const way = wayFor(ac.id, net, at, slotless.has(ac.id) ? { ...word, slot: null } : word);
      way.objectId = ac.objectId;
      if (!way.route) {
        hook.drive(ac.objectId, { stopM: 0, tower: 'TAXI' });
        return { why: 'NO_WAY', isFree: false, shortOf: null, isAtStop: true, leftM: null };
      }
      const said = hook.of(ac.objectId);
      const seen = said?.key === way.key ? said : null;
      way.why ??= seen?.why ?? null;
      if (way.why === 'NO_ROOM' && way.route.slotM !== undefined) {
        slotless.add(ac.id);
        log.warn('DCS has too few points for the way over the last chance: to the hold line', { id: ac.id, slot: word.slot.id });
        return this.move(ac, field, word, others);
      }
      way.alongM = seen?.isSet ? seen.alongM : alongLine(way.route.points, at, way.alongM).atM;
      const near = others.map(o => ({ ...local(o), ahead: aheadOf(o.id), isFirst: !ways.has(o.id) || o.id < ac.id }));
      const told = howFar(way.route, { alongM: way.alongM, kt: ac.kt, noseM: ac.noseM }, word, near);
      way.waitsM = ['RUNWAY', 'SLOT'].includes(told.why) && told.stopM === way.route.slotM ? told.stopM : null; // it stays in its slot: others may pass ahead of it
      way.behindId = told.behindId ?? null;
      way.takes = takes(way.route, { alongM: way.alongM, noseM: ac.noseM }, told.stopM);
      // one that landed and waits for its taxi clearance stands clear of the runway (AIM 4-3-20)
      const stopM = told.why === 'WORD' && !word.isHeld ? Math.max(told.stopM, word.end === null ? way.route.clearM : 0) : told.stopM;
      const wayOrder = { key: way.key, fastM: way.route.toRunway ? Math.round(way.route.holds.at(-1).atM) : null, to: way.route.toRunway ? 'RUNWAY' : 'SPOT', points: way.route.points.map(p => [p.lat, p.lon]) };
      if (way.why === OTHER_END) {
        hook.drive(ac.objectId, { way: wayOrder, stopM: 0, tower: 'TAXI' });
        return { why: OTHER_END, isFree: false, shortOf: null, isAtStop: true, leftM: null };
      }
      if (way.why) hook.drive(ac.objectId, { stopM: stopM !== null && stopM - way.alongM <= ac.noseM ? 0 : null, tower: told.tower });
      else hook.drive(ac.objectId, { way: wayOrder, stopM: stopM === null ? null : Math.round(stopM), tower: told.tower });
      return { why: told.why, isFree: stopM === null && way.alongM + ac.noseM > way.route.holds.at(-1).atM, shortOf: told.shortOf, isAtStop: stopM !== null && stopM - way.alongM < 5 && ac.kt < 1, leftM: way.route.lengthM - way.alongM };
    },
    /** The metres its way leads over the runway it departs from, back along it too; 0 while it has no such way. */
    onRunwayM(id) {
      const route = ways.get(id)?.route;
      return route?.toRunway ? route.lengthM - route.holds.at(-1).atM : 0;
    },
    /** Whether another than `id` goes onto that runway now, or is on it. */
    isTaken: (end, id) => [...ways].some(([other, way]) => other !== id && way.takes.includes(end)),
    /** The one it waits for, when that one waits for it too: neither goes on by itself. */
    facing(id) {
      const other = ways.get(id)?.behindId ?? null;
      return other !== null && ways.get(other)?.behindId === id ? other : null;
    },
    /** Whether it has left its slot in the last chance for the runway. */
    isPastSlot: (id) => isPast(ways.get(id)),
    /** Whether it stands in its slot. */
    isInSlot(id, kt) { const way = ways.get(id); return way?.route?.slotM !== undefined && kt < 1 && Math.abs(way.alongM - way.route.slotM) < 5; },
    /** DCS's own again. */
    letGo(id) {
      const way = ways.get(id);
      if (way) hook.forget(way.objectId);
      ways.delete(id);
      slotless.delete(id);
    },
    /** The metres of a way from there to a parking place or a runway end (`slot`: over that one), null when there is none, or when one of `standing` (local metres) is in it, or its
     *  wings, `spanM`, would touch one of `beside`. */
    metersTo(field, from, to, standing = [], { spanM = 0, beside = [] } = {}) {
      const net = networks.of(field);
      const at = { ...from, ...localM(net.origin, from) };
      const route = to.slot === undefined ? routeOver(net, { from: at, to }) : overSlot(net, at, { end: to.runwayEnd ?? null, spot: to.spot, slot: to.slot, via: null });
      const isIn = (p, m) => alongLine(route.points, p).offM <= m;
      return route && !standing.some(p => isIn(p, BESIDE_M)) && !beside.some(p => isIn(p, (spanM + p.spanM) / 2 + CLEAR_M)) ? route.lengthM : null;
    },
    missionLoaded() { ways.clear(); slotless.clear(); hook.missionLoaded(); },
  };
}

module.exports = { createMover };
