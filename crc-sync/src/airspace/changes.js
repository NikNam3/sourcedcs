'use strict';

// Makes a change (docs/wip/DES-AIRSPACE.md §3.5, §4): asks edits.js what it is, sends it to the SOT with the controller's name, lets flights in or
// not through the flight store, and answers its ack. Changes of one area run one after another, each judged by what the one before
// left; an ack waits until the bookings were read again, so the row it is about is there. Nothing is kept here.

const { resolveChange, airspaceIn } = require('./edits.js');
const { timesAt } = require('./times.js');
const { bandText } = require('./limits.js');
const { lettingInHat } = require('./authority.js');
const { sameCallsign } = require('./callsigns.js');
const { entriesOf } = require('../flight/airspace-reads.js');
const { no, isNo } = require('./refusal.js');

/** The longest an ack waits for the new list; after it, it goes out and the list follows. */
const REREAD_MS = 5000;

/** Who makes a change: the account the website knows its bookings' owners by, and the name shown. */
const actorOf = ({ user, controllerId }) => ({ sub: user?.sub ?? controllerId, name: controllerId });

/** An op as the SOT takes it: its ids are numbers, and a new booking says who booked it. */
const forSot = (op, actor) => (op.op === 'book' ? { ...op, booking: { ...op.booking, bookedBy: actor } } : { ...op, id: Number(op.id) });

const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, ms); timer.unref?.(); })]).finally(() => clearTimeout(timer));
};

/**
 * @param {object} d
 * @param {{ areas, refreshBookings(): Promise<void> }} d.airspace index.js
 * @param {() => string|null} d.theater  @param {() => number|null} d.transitionAltFt
 * @param {{ world(), apply(input) }} d.store the flight store
 * @param {(session) => string[]} d.hatsOf the Positions a session has, covered ones included
 * @param {{ now() }} d.clock mission time  @param {{ now() }} d.wallClock real time
 * @param {{ send }|null} d.sot  @param {{ error }} d.log
 * @returns {{ run(session, change): Promise<{ ok: true } | { ok: false, refusal: object }> }} never throws
 */
function createChanges({ airspace, theater, transitionAltFt, store, hatsOf, clock, wallClock, sot, log }) {
  const { areas } = airspace;
  const queues = new Map();   // airspace id -> the last change of it, settled or not

  const flightNamed = (callsign) => Object.values(store.world().flights).find(f => f.life.state === 'ACTIVE' && sameCallsign(f.callsign, callsign))?.id ?? null;
  const entryOf = (flightId, airspaceId) => entriesOf(store.world(), flightId).find(e => e.airspaceId === airspaceId)?.relation ?? null;

  function ctxFor(hats) {
    const [missionNow, realNow] = [clock.now(), wallClock.now()];
    return { areas, hats, theater: theater(), missionNow, realNow, times: timesAt({ missionNow, realNow }), transitionAltFt: transitionAltFt(), flightNamed, entryOf };
  }

  /** The SOT's refusal as ours. */
  function refusedBy({ status, error, detail, conflict }, { times }, airspaceId) {
    if (conflict) {
      const limits = areas.get(airspaceId);
      const block = bandText({ floor: conflict.floor ?? limits?.floor, ceiling: conflict.ceiling ?? limits?.ceiling });
      return no('CONFLICT', { conflict: { block, start: times.hhmm(Date.parse(conflict.startUtc)), end: times.hhmm(Date.parse(conflict.endUtc)), callsigns: conflict.callsigns } });
    }
    if (status === 404 || (status === 409 && /is over$/.test(error))) return no('OVER');
    return status >= 400 && status < 500 && ![401, 403].includes(status) ? no('SOT_REFUSED', { detail: detail ?? error }) : no('SOT_UNAVAILABLE');
  }

  async function send(op, session, ctx, airspaceId) {
    if (!sot) return no('SOT_UNAVAILABLE');
    const actor = actorOf(session);
    const answer = await sot.send('bookings', 'airspace', forSot(op, actor), actor);
    if (!answer.ok) return refusedBy(answer, ctx, airspaceId);
    await within(airspace.refreshBookings(), REREAD_MS);
    return null;
  }

  /** ENT or X ENT as the hat of the session that lets flights into the airspace. */
  function enter({ flightId, relationId, kind, args }, hats, airspaceId) {
    const out = store.apply({ source: 'controller', hat: lettingInHat(areas.get(airspaceId), hats), sessionHats: hats, subjectId: flightId, relation: 'airspaceEntry',
      kind, args, ...(relationId ? { relationId, basedOnVersion: store.world().relations[relationId].version } : {}) });
    return out.ok ? null : out.refusal;
  }

  async function make(session, asked, airspaceId) {
    const hats = hatsOf(session);
    const ctx = ctxFor(hats);
    const todo = resolveChange(asked, ctx);
    if (isNo(todo)) return todo;
    const refused = todo.send ? await send(todo.send, session, ctx, airspaceId) : null;
    if (refused) return refused;
    for (const entry of todo.enter ?? []) {
      const not = enter(entry, hats, airspaceId);
      if (not) return not;
    }
    return null;
  }

  async function guarded(session, asked, airspaceId) {
    try {
      const refusal = await make(session, asked, airspaceId);
      return refusal ? { ok: false, refusal } : { ok: true };
    } catch (err) {
      log.error('an airspace change failed', { airspaceId, kind: asked.kind, error: err?.message, stack: err?.stack });
      return { ok: false, refusal: no('SOT_UNAVAILABLE') };
    }
  }

  return {
    run(session, asked) {
      const airspaceId = airspaceIn(asked, areas);
      const mine = (queues.get(airspaceId) ?? Promise.resolve()).then(() => guarded(session, asked, airspaceId));
      queues.set(airspaceId, mine);
      return mine.finally(() => { if (queues.get(airspaceId) === mine) queues.delete(airspaceId); });
    },
  };
}

module.exports = { createChanges };
