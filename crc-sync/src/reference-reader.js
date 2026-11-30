'use strict';

// crc-sync's reader of the SOT's shared reference data (docs/wip/DES-SSOT-P05.md §5.4): the `theaters` and `airfields`
// domains, each one item `all`. Read with sot-client `get` at start and at every mission load crc-sync itself sees (the
// "next ordinary request"), so a change lands at the next mission or on a restart. While either answer is not a fresh
// OK, an OK sim.time answer reads them again (app/sim-wiring.js), so a crc-sync started before the SOT gets its data.
// Nothing is subscribed and nothing is written to disk: the last answers are kept in memory, and the sot-client marks
// them `old` while the SOT is unreachable.
// With no answer, theater facts and ICAO codes are unknown; each kind logs one line until an OK answer comes again.

const log = require('./log').logger('reference');

const KINDS = ['theaters', 'airfields'];
const UNKNOWN = {
  theaters: 'no theater data: transition altitude, grid convergence and the variation override are unknown',
  airfields: 'no airfield data: airfields get no ICAO code',
};

/**
 * @param {object} d
 * @param {{get: Function}|null} d.sot the sot-client (src/sot.js), or null
 * @param {(kind: 'theaters'|'airfields', known: object) => void} [d.onAnswer] after each answer is kept
 * @returns {{refresh: () => Promise<void>, theaters: () => object|null, airfields: () => object|null}} each accessor is the
 *   last answer (a sot-client Known), or null before the first
 */
function createReferenceReader({ sot, onAnswer = () => {} }) {
  const known = { theaters: null, airfields: null };
  const logged = { theaters: false, airfields: false };
  let running = null;
  let again = false;

  function note(kind, answer) {
    if (answer && answer.state === 'OK') { logged[kind] = false; return; }
    if (logged[kind]) return;
    logged[kind] = true;
    log.warn(UNKNOWN[kind], { kind, reason: answer ? answer.reason : 'NO_SOT' });
  }

  async function readAll() {
    for (const kind of KINDS) {
      let answer;
      try {
        answer = await sot.get(kind, 'all');
      } catch (err) {
        log.error('read failed', { kind, error: err && err.message });
        continue;
      }
      known[kind] = answer;
      note(kind, answer);
      try { onAnswer(kind, answer); } catch (err) { log.error('answer consumer failed', { kind, error: err && err.message }); }
    }
  }

  // One refresh at a time: a refresh asked for during one gives one more after it, not one each.
  async function refresh() {
    if (!sot) { for (const kind of KINDS) note(kind, null); return; }
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        do { again = false; await readAll(); } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return { refresh, theaters: () => known.theaters, airfields: () => known.airfields };
}

module.exports = { createReferenceReader };
