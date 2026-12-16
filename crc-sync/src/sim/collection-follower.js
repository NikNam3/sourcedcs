'use strict';

// Follows one SOT collection item (docs/wip/DES-SSOT-P04.md §4.1): an event names only the record that changed, so on every
// change, on a resync and on every stream state the whole item is read again with `get`, and that answer is kept. A read
// when the stream goes down is what marks the kept answer: the sot-client answers it with its last OK marked `old` (or
// NONE), so a reader never serves a fresh-looking answer through an outage; the read when it is live again clears it. One read at a time: cues that come during a read give one more read after it, not one each. A failed read keeps
// the last answer (the sot-client already marks it old). Without a SOT nothing is followed and there is no answer.

const log = require('../log').logger('sot-collection');

/**
 * @param {object} d
 * @param {{get: Function, subscribe: Function}|null} d.sot the sot-client (src/sot.js), or null
 * @param {string} d.domain
 * @param {string} d.item
 * @param {(known: object) => void} [d.onAnswer] called with every answer read
 * @returns {{last: () => object|null, refresh: () => Promise<void>, stop: () => void}} `last()` is the last answer read (a
 *   sot-client Known), or null; `refresh()` settles after a read that began after the call
 */
function followCollection({ sot, domain, item, onAnswer = () => {} }) {
  let known = null;
  if (!sot) return { last: () => null, refresh: async () => {}, stop() {} };
  const topic = `${domain}.${item}`;
  let stopped = false;
  let reading = false;
  let current = Promise.resolve(); // the read under way, which takes in every cue that comes during it
  let again = false;

  // A throw from the consumer is its own failure, not a failed read.
  function hand(answer) {
    try { onAnswer(answer); } catch (err) { log.error('answer consumer failed', { topic, error: err && err.message }); }
  }

  async function readUntilQuiet() {
    try {
      do {
        again = false;
        try {
          const answer = await sot.get(domain, item);
          if (!stopped) { known = answer; hand(answer); }
        } catch (err) {
          log.error('read failed', { topic, error: err && err.message });
        }
      } while (again && !stopped);
    } finally {
      reading = false;
    }
  }

  function read() {
    if (stopped) return Promise.resolve();
    if (reading) { again = true; return current; }
    reading = true;
    current = readUntilQuiet();
    return current;
  }

  const subscription = sot.subscribe([topic], {
    onChange: () => { read(); },
    onResync: () => { read(); },
    onState: () => { read(); },
  });
  return {
    last: () => known,
    refresh: read,
    stop() { stopped = true; subscription.close(); },
  };
}

module.exports = { followCollection };
