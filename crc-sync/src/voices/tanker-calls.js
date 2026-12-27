'use strict';

// What the recovery tanker's pilot says unasked, and to DEPARTURE's word about a jet (docs/adr/0225; CV NATOPS 6.10). As in own-calls.js it is said to the
// Position that has him, where a human works, and one that finds no gap is dropped: the board says the same.
//   sweet       the package check is done: what he can give
//   hawking     DEPARTURE has sent him to a jet
//   receiving   a jet is on the hose · complete   it is off: what it got, and what is left to give
//   going home
// Pounds are said in thousands, as every fuel state at a ship: "FOUR POINT TWO".

const { spokenName, spokenNumber, asSentence } = require('./words.js');
const { flightOfShipAircraft } = require('../flight/ship-aircraft/reads.js');
const { isTanker, tankerOfFlight } = require('../flight/ship/tankers.js');

const thousands = (lb) => spokenNumber((lb / 1000).toFixed(1));
const partyOf = (relation, role) => relation.parties.find(p => p.role === role).flightId;

/**
 * @param {object} d
 * @param {{ world() }} d.store @param {object} d.pilots pilots.js @param {object} d.saying saying.js @param {{ readbackS: number[] }} d.settings
 */
function createTankerCalls({ store, pilots, saying, settings }) {
  const calls = new Map(); // id -> Call with { what, jet, gaveLb }
  let made = 0;

  function add(flightId, what, more = {}) {
    const flight = pilots.get(flightId);
    const pos = flight && pilots.positionOf(flight.facts);
    if (!pos || !pilots.isHeard(pos)) return;
    const id = `t${made += 1}`;
    calls.set(id, { id, flightId, pos, dueAt: saying.later(settings.readbackS), what, ...more });
  }

  const nameOf = (world, flightId) => { const { callsign } = world.flights[flightId]; return /^\d+$/.test(callsign) ? spokenNumber(callsign) : callsign; };
  const spokenJet = (callsign) => { const [, name, rest] = /^([A-Z]*)(.*)$/.exec(callsign); return [name && spokenName(name), rest && spokenNumber(rest.trim())].filter(Boolean).join(' '); };

  function noteAircraft(world, id, { fact, from, to }) {
    const its = world.shipAircraft[id];
    const flightId = its && isTanker(its) ? flightOfShipAircraft(world, id)?.id : null;
    if (!flightId) return;
    if (fact === 'tanker' && from.state !== 'SWEET' && to.state === 'SWEET') add(flightId, 'SWEET');
    if (fact === 'recovery' && from.state !== 'COMMENCED' && to.state === 'COMMENCED') add(flightId, 'HOME');
  }

  function noteTanking(world, from, to) {
    if (from?.state === to.state) return;
    const [tanker, jet] = [partyOf(to, 'tanker'), nameOf(world, partyOf(to, 'receiver'))];
    if (to.state === 'HAWKED') add(tanker, 'HAWKING', { jet });
    if (to.state === 'RECEIVING') add(tanker, 'RECEIVING', { jet });
    if (to.state === 'ENDED' && from?.state === 'RECEIVING') add(tanker, 'COMPLETE', { jet, gaveLb: to.values.gaveLb });
  }

  /** Read when it is said: the give is what the board shows then. */
  function textOf({ pos, what, jet, gaveLb }, flight) {
    if (!pilots.isHeard(pos) || pilots.positionOf(flight.facts) !== pos) return null;
    const { giveLb } = tankerOfFlight(store.world(), flight.id)?.facts.tanker.values ?? { giveLb: null };
    const give = giveLb === null ? [] : [`${thousands(giveLb)} TO GIVE`];
    const words = { SWEET: () => ['SWEET', ...give], HAWKING: () => [`HAWKING ${spokenJet(jet)}`], RECEIVING: () => [`${spokenJet(jet)} PLUGGED AND RECEIVING`],
      COMPLETE: () => [`${spokenJet(jet)} COMPLETE`, ...(gaveLb === null ? [] : [`RECEIVED ${thousands(gaveLb)}`]), ...give], HOME: () => ['GOING HOME'] }[what]();
    return asSentence([pilots.wordsFor(flight, { altFt: null, unable: [] }).callsign, ...words].join(', '));
  }

  return {
    /** An item of the flight store. */
    note({ changes }) {
      const world = store.world();
      for (const { ref, from, to } of changes) {
        if (ref.type === 'fact' && from && to) noteAircraft(world, ref.subjectId, { fact: ref.fact, from, to });
        if (ref.type === 'relation' && to?.kind === 'tanking') noteTanking(world, from, to);
      }
    },
    waiting() {
      const said = [];
      for (const [id, call] of calls) {
        const now = saying.asSaid(call, textOf);
        if (now && !saying.isTooLate(call)) said.push(now); else calls.delete(id);
      }
      return said;
    },
    over(id, { isSaid }) {
      if (calls.has(id) && isSaid) saying.onAir(calls.get(id));
      calls.delete(id);
    },
    clear: () => calls.clear(),
  };
}

module.exports = { createTankerCalls };
