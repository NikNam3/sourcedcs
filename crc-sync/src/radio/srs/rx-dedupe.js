'use strict';
// One copy of each packet gets through (docs/adr/0160, 0195). The first to arrive counts; a later one with the same key
// within KEEP_MS is dropped. Two owners, two keys:
//  - crc-desktop's session: `originalGuid` and packet number (the default). A controller gets a pilot's packet, the
//    relay's copy of it on another frequency of the network, and either of them once per SRS connection tuned to it;
//  - crc-sync's relay: the sender's `guid` and packet number, since it only has to see through its own connections.
// Times come from the caller's wall clock (housekeeping, lane rule 5).

const KEEP_MS = 2_000;

const byOriginal = (p) => `${p.originalGuid}|${p.packetNumber}`;

/** @param {{keepMs?:number, keyOf?:(packet:object) => string}} [o] */
function createRxDedupe(o = {}) {
  const keepMs = o.keepMs ?? KEEP_MS;
  const keyOf = o.keyOf || byOriginal;
  const seen = new Map(); // key -> at

  return {
    /** @returns {boolean} true for the first copy */
    first(packet, now) {
      const key = keyOf(packet);
      const at = seen.get(key);
      if (at !== undefined && now - at <= keepMs) return false;
      seen.set(key, now);
      if (seen.size > 512) for (const [k, v] of seen) if (now - v > keepMs) seen.delete(k);
      return true;
    },
    size: () => seen.size,
  };
}

module.exports = { createRxDedupe, KEEP_MS };
