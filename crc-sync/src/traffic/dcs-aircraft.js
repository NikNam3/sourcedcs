'use strict';

// The traffic's aircraft in DCS (docs/adr/0197): takes DCS's reports of them out of the unit stream, and sends the Lua that makes,
// steers and removes them (dcs-lua.js). Who is to be in DCS and where to fly is dcs-pilot.js's; nothing here knows a strip.
//   - ours are the groups named `<prefix>-<id>`: known by name from the first report on, also those a crc-sync before this one made.
//     Two crc-syncs on one DCS need two prefixes, or each removes the other's
//   - an aircraft being removed counts as gone at once. It is asked for again while DCS still reports it
//   - at most MOST_OPEN Evals are open. One without an answer after ANSWER_MS is given up, and nothing is asked for PAUSE_MS
//   - nothing is polled: where they are comes with the unit stream
// Times are wall time: DCS answers in it, whatever the mission clock does.

const { spawnLua, routeLua, removeLua } = require('./dcs-lua.js');
const { parkLua } = require('./dcs-parking-lua.js');

const MOST_OPEN = 3;
const ANSWER_MS = 10_000;
const PAUSE_MS = 30_000;
const AGAIN_MS = 10_000;  // before an aircraft is asked to be removed once more
const QUIET_MS = 5_000;   // unreported for so long after its removal it is gone
const SETTLE_MS = 15_000; // after a start, a mission load or a lost link: time for DCS to report what is there

/**
 * @param {object} d
 * @param {string} d.prefix what the names of our groups begin with (settings.js)
 * @param {(lua: string) => Promise<object>} d.evalLua grpc-client.js @param {() => boolean} d.linkUp
 * @param {{ now(): number }} d.wallClock @param {{ warn }} d.log
 */
function createDcsAircraft({ prefix, evalLua, linkUp, wallClock, log }) {
  const reports = new Map(); // id -> { unit, at }
  const gones = new Map();   // id -> when DCS said it is no more
  const leaving = new Map(); // id -> { askedAt, seenAt, answered }
  const unitIds = new Map(); // DCS unit id -> id
  const open = new Set();
  let pausedUntil = -Infinity;
  let settledAt = wallClock.now() + SETTLE_MS;
  let wasUp = false;

  const nameOf = (id) => `${prefix}-${id}`;
  const unitNameOf = (id) => `${nameOf(id)}-1`;
  function idOf(unitName) {
    const [head, tail] = [`${prefix}-`, '-1'];
    return unitName?.startsWith(head) && unitName.endsWith(tail) ? unitName.slice(head.length, -tail.length) || null : null;
  }

  const canAsk = () => linkUp() && open.size < MOST_OPEN && wallClock.now() >= pausedUntil;

  /** Sends `lua`; `done(ok, answer)` once. @returns {boolean} whether it was sent */
  function ask(what, lua, done) {
    if (!canAsk()) return false;
    const call = { at: wallClock.now(), settle(ok, why, answer = null) {
      if (!open.delete(call)) return; // given up, or of a mission that is gone
      if (!ok) log.warn('DCS did not do it', { what, why });
      done(ok, answer);
    } };
    open.add(call);
    Promise.resolve().then(() => evalLua(lua))
      .then((answer) => call.settle(answer?.ok === true, answer?.why ?? 'no answer to read', answer), (e) => call.settle(false, e?.message));
    return true;
  }

  function removeDue(now) {
    const due = [...leaving].filter(([, l]) => l.askedAt === null || (now - l.askedAt >= AGAIN_MS && (!l.answered || now - l.seenAt < QUIET_MS)));
    const names = due.map(([id]) => nameOf(id));
    const asked = names.length > 0 && ask(`remove ${names.join(' ')}`, removeLua(names), (ok) => { for (const [, l] of due) l.answered = ok; });
    if (asked) for (const [, l] of due) Object.assign(l, { askedAt: now, answered: false });
    for (const [id, l] of leaving) if (l.answered && now - Math.max(l.askedAt, l.seenAt) >= QUIET_MS) leaving.delete(id);
  }

  return {
    /** A unit of the stream. @returns {boolean} whether it is one of ours, and so nobody else's to show */
    takes(unit) {
      const id = idOf(unit.name);
      if (id === null) return false;
      const now = wallClock.now();
      unitIds.set(unit.id, id);
      gones.delete(id);
      if (leaving.has(id)) leaving.get(id).seenAt = now;
      else reports.set(id, { unit, at: now });
      return true;
    },
    /** DCS says a unit is no more. @returns {boolean} whether it was one of ours */
    gone(unitId) {
      const id = unitIds.get(unitId);
      if (id === undefined) return false;
      unitIds.delete(unitId);
      if (reports.get(id)?.unit.id === unitId) { reports.delete(id); gones.set(id, wallClock.now()); }
      return true;
    },
    /** Another mission, or the link to DCS anew: what was known of the aircraft there no longer counts. */
    missionLoaded() {
      for (const known of [reports, gones, leaving, unitIds, open]) known.clear();
      pausedUntil = -Infinity;
      settledAt = wallClock.now() + SETTLE_MS;
    },
    /** The last report, `{ unit, ageS }`, null with none. */
    reportOf(id) {
      const r = reports.get(id);
      return r ? { unit: r.unit, ageS: (wallClock.now() - r.at) / 1000 } : null;
    },
    /** Seconds since DCS said it is no more, null when it did not. */
    goneS: (id) => (gones.has(id) ? (wallClock.now() - gones.get(id)) / 1000 : null),
    /** What was last heard of it no longer counts; the next report does. */
    forget(id) { reports.delete(id); gones.delete(id); },
    ids: () => [...reports.keys()],
    canAsk,
    /** Whether DCS has had the time to report what is there already. */
    isReady: () => canAsk() && wallClock.now() >= settledAt,
    isLeaving: (id) => leaving.has(id),
    remove(id) {
      if (!leaving.has(id)) leaving.set(id, { askedAt: null, seenAt: wallClock.now(), answered: false });
      reports.delete(id);
      gones.delete(id);
    },
    spawn: (id, d, done) => ask(`spawn ${nameOf(id)}`, spawnLua({ ...d, name: nameOf(id), unitName: unitNameOf(id) }), done),
    /** One in its parking place, engines off (dcs-parking-lua.js). */
    park: (id, d, done) => ask(`park ${nameOf(id)}`, parkLua({ ...d, name: nameOf(id), unitName: unitNameOf(id) }), done),
    route: (id, points, done) => ask(`route ${nameOf(id)}`, routeLua({ name: nameOf(id), points }), done),
    /** Any other order for it: `luaOf(its group's name)`, `what` in one word for the log. */
    order: (id, what, luaOf, done) => ask(`${what} ${nameOf(id)}`, luaOf(nameOf(id)), done),
    /** A question about a field, not about an aircraft. */
    askField: (field, what, lua, done) => ask(`${what} ${field}`, lua, done),
    /** Once a second, before anybody asks for something. */
    tick() {
      const now = wallClock.now();
      const isUp = linkUp();
      if (isUp && !wasUp) settledAt = Math.max(settledAt, now + SETTLE_MS);
      wasUp = isUp;
      for (const call of [...open]) {
        if (now - call.at < ANSWER_MS) continue;
        pausedUntil = now + PAUSE_MS;
        call.settle(false, 'no answer');
      }
      removeDue(now);
    },
  };
}

module.exports = { createDcsAircraft };
