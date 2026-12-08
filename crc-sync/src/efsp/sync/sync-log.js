'use strict';

// One sync counter for every synced store (S3-1, docs/adr/0095): the sequence a client follows, and for a store that
// asks for one the epoch (the store's lifetime, docs/adr/0081). The kept stores (synced-store.js) and the flight store
// (src/flight-runtime/store/flight-store.js) both ask for the epoch. The Board's ring, touched set and delta resync went
// with the Board (STATE-MODEL-PLAN-S2 Task 15): a client that is behind gets the store's slice or a snapshot. An epoch
// nobody asked for would change output: it is a `crypto.randomUUID()` call (seeded in a test host, so one extra call
// renumbers every later id).

const crypto = require('crypto');

class SyncLog {
  /**
   * @param {object} [opts]
   * @param {boolean} [opts.epoch] mint an epoch now and on newEpoch()
   */
  constructor({ epoch = false } = {}) {
    this._seq = 0;
    // The lifetime a seq belongs to (docs/adr/0081, L6's F2). The seq is per process and deliberately not persisted, so
    // a seq from before a restart means nothing after it, and once the new lifetime's seq overtakes a client's, nothing
    // but a name for the lifetime can tell the two apart. Never persisted.
    this._epoch = epoch ? crypto.randomUUID() : null;
  }

  get seq() { return this._seq; }
  get epoch() { return this._epoch; }

  /** One change: the sequence moves on. */
  advance() {
    this._seq += 1;
    return this._seq;
  }

  /** A new lifetime: a new epoch. The seq is kept. */
  newEpoch() { this._epoch = crypto.randomUUID(); }
}

module.exports = { SyncLog };
