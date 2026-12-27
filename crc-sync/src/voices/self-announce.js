'use strict';

// An arrival, and a departure on its runway, tells whoever listens on the tower's frequency what it does while nobody works the tower (AIM 4-1-9): 10 miles out, on final,
// going around, clear of the runway. Each once an approach, and only as it happens: what a restart, or a tower that has just left, missed is not
// said late. Whom it is talking to on its own frequency changes nothing: it has two radios. Dropped when it finds no gap, or when somebody
// comes on at the tower.

const { announcementOf } = require('./phrases.js');

const INBOUND_NM = 10;
const FINAL_NM = 5;

/** @param {{ pilots, saying, directory: { fieldOf(end), runwayOwner(field) }, settings: { readbackS: number[] } }} d */
function createSelfAnnounce({ pilots, saying, directory, settings }) {
  const calls = new Map(); // flight id -> Call with { kind, said }
  const last = new Map();  // flight id -> { nm, end, isRolling } at the last look
  let made = 0;

  const isAlone = (pos) => pos !== null && !pilots.isHeard(pos);

  /** What has just happened to it, `{ kind, said }`, or null; and what to remember of it. */
  function event(flight, was) {
    const lined = pilots.outbound.of(flight)?.isOnRunway ?? null;
    if (lined) return { now: { nm: null, end: lined, isRolling: false, isOut: true }, kind: was?.isOut ? null : 'DEPARTS', nm: null };
    const landed = pilots.inbound.landedOn(flight);
    if (landed) return { now: { nm: null, end: landed.end, isRolling: !landed.isOff }, kind: was?.isRolling && landed.isOff ? 'CLEAR' : null, nm: null };
    const inbound = pilots.inbound.of(flight);
    const approach = inbound?.approach?.isCleared ? inbound.approach : null;
    if (!approach) return { now: null, kind: inbound?.isMissed && was?.end ? 'MISSED' : null, nm: null, end: was?.end };
    const passed = (nm) => was?.end === approach.runwayEnd && was.nm > nm && inbound.nm <= nm;
    const kind = passed(FINAL_NM) && pilots.inbound.isEstablished(flight) ? 'FINAL' : passed(INBOUND_NM) ? 'INBOUND' : null;
    return { now: { nm: inbound.nm, end: approach.runwayEnd, isRolling: false }, kind, nm: inbound.nm, dir: inbound.dir, type: approach.type };
  }

  function look(flight) {
    const { now, kind, end = now?.end, ...said } = event(flight, last.get(flight.id) ?? null);
    if (now) last.set(flight.id, now); else last.delete(flight.id);
    if (kind === null) return;
    const field = directory.fieldOf(end);
    const pos = directory.runwayOwner(field);
    if (isAlone(pos)) calls.set(flight.id, { id: `t${made += 1}`, flightId: flight.id, pos, kind, said: { ...said, end, field }, dueAt: saying.later(settings.readbackS) });
  }

  return {
    /** The calls still to be made. */
    waiting() {
      const flights = pilots.all();
      const there = new Set(flights.map(f => f.id));
      for (const id of last.keys()) if (!there.has(id)) last.delete(id);
      flights.forEach(look);
      const said = [];
      for (const [id, call] of calls) {
        const now = saying.asSaid(call, (c, flight) => (isAlone(c.pos) ? announcementOf(c.kind, c.said, saying.wordsOf(c, flight)) : null));
        if (now && !saying.isTooLate(call)) said.push(now); else calls.delete(id);
      }
      return said;
    },
    over(id, { isSaid }) {
      for (const [flightId, call] of calls) {
        if (call.id !== id) continue;
        if (isSaid) saying.onAir(call);
        calls.delete(flightId);
      }
    },
    clear() { calls.clear(); last.clear(); },
  };
}

module.exports = { createSelfAnnounce };
