'use strict';

// What the pilot of an arrival says unasked (docs/adr/0218), each once, dropped when it finds no gap:
//   going around       when it does so by itself: the world's `missed` on its strip (one a controller sent around reads that back, calls.js),
//                      to whoever it is talking to
//   established       once on the final approach course, when a controller asked for it (`R ESTABLISHED`), after its readback, to whoever it
//                     is talking to; once each time it is asked. Asked before a restart it is not made
//   clear of runway    once it has left the runway it landed on, to whoever works that runway. Only one seen on the runway: after a
//                      restart nobody says it late

const { ESTABLISHED } = require('../flight/facts/pattern-reports.js');
const { goingAroundOf, clearOf, establishedOf } = require('./phrases.js');
const { factsByFlight } = require('./saying.js');

/** @param {{ pilots, saying, hasReadback(flightId): boolean, settings: { readbackS: number[] } }} d pilots.js, saying.js, calls.js, settings.js */
function createArrivalCalls({ pilots, saying, hasReadback, settings }) {
  const calls = new Map(); // flight id -> Call with { textOf(flight, ctx) }
  const rolling = new Set(); // flight ids seen on the runway they landed on
  const clear = new Set();   // those that have left it since: taxiing back across it is no landing
  const asked = new Set();   // those told to report established and not there yet
  let made = 0;

  function say(flight, pos, textOf) {
    if (pilots.isHeard(pos)) calls.set(flight.id, { id: `a${made += 1}`, flightId: flight.id, pos, dueAt: saying.later(settings.readbackS), textOf });
  }

  function lookForClear(flights) {
    for (const id of clear) if (!pilots.get(id)) clear.delete(id);
    for (const flight of flights) {
      const landed = pilots.inbound.landedOn(flight);
      if (!landed) { rolling.delete(flight.id); clear.delete(flight.id); continue; }
      if (clear.has(flight.id)) continue;
      if (!landed.isOff) { rolling.add(flight.id); continue; }
      if (!rolling.delete(flight.id)) continue;
      clear.add(flight.id);
      say(flight, landed.pos, (_flight, ctx) => clearOf(landed.end, ctx));
    }
  }

  function lookForEstablished() {
    for (const id of asked) {
      const flight = pilots.get(id);
      const isAsked = flight?.facts.pattern.values.reports.includes(ESTABLISHED) && flight.facts.lateral.state !== 'MISSED_APPROACH';
      if (!isAsked) { asked.delete(id); continue; }
      if (hasReadback(id) || flight.facts.frequency.state === 'SENT' || !pilots.inbound.isEstablished(flight)) continue;
      asked.delete(id);
      say(flight, pilots.positionOf(flight.facts), ({ facts }, ctx) => (facts.lateral.state === 'APPROACH_CLEARED' ? establishedOf(ctx) : null));
    }
  }

  return {
    /** An item of the flight store. */
    note({ source, cause, changes }) {
      const isReport = source === 'controller' && cause?.fact === 'pattern' && cause.kind === 'report';
      if (isReport && pilots.get(cause.subjectId)?.facts.pattern.values.reports.includes(ESTABLISHED)) asked.add(cause.subjectId);
      if (source !== 'world') return;
      for (const [id, facts] of factsByFlight(changes)) {
        const flight = pilots.get(id);
        if (!flight || !facts.some(({ fact, from, to }) => fact === 'lateral' && to.state === 'MISSED_APPROACH' && from.state !== to.state)) continue;
        say(flight, pilots.positionOf(flight.facts), ({ facts: now }, ctx) => (now.lateral.state === 'MISSED_APPROACH' ? goingAroundOf(ctx) : null));
      }
    },
    /** The calls still to be made. */
    waiting() {
      lookForClear(pilots.all());
      lookForEstablished();
      const said = [];
      for (const [id, call] of calls) {
        const now = saying.asSaid(call, (c, flight) => (pilots.isHeard(c.pos) ? c.textOf(flight, saying.wordsOf(c, flight)) : null));
        if (now && !saying.isTooLate(call)) said.push(now); else calls.delete(id);
      }
      return said;
    },
    /** The call is on the air (`isSaid`), or could not be made. */
    over(id, { isSaid }) {
      for (const [flightId, call] of calls) {
        if (call.id !== id) continue;
        if (isSaid) saying.onAir(call);
        calls.delete(flightId);
      }
    },
    clear() { for (const kept of [calls, rolling, clear, asked]) kept.clear(); },
  };
}

module.exports = { createArrivalCalls };
