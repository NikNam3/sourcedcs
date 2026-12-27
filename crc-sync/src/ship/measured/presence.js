'use strict';

// Whether a DCS unit is gone, or only the picture of it. The one memory of what the track store showed and when.
//   note({ clears, ids, at })   once a second: the store's clear count (tracks.js), the DCS units in it, wall ms
//   isMissing(id)               it has been away for missingSec, and so long the picture was live without a break. An empty picture is a
//                               lost link: the time starts again when units come back
//   wasSeen(id)                 since the store was cleared last

const { SHIP } = require('../tuning.js');

function createPresence() {
  const seenAt = new Map();
  let clears = null;
  let liveSince = null;
  let now = null;

  function note({ clears: count, ids, at }) {
    if (count !== clears) { seenAt.clear(); liveSince = null; clears = count; }
    now = at;
    if (ids.length === 0) { liveSince = null; return; }
    liveSince ??= at;
    for (const id of ids) seenAt.set(id, at);
  }

  function isMissing(id) {
    if (liveSince === null) return false;
    return now - Math.max(liveSince, seenAt.get(id) ?? -Infinity) >= SHIP.missingSec * 1000;
  }

  return { note, isMissing, wasSeen: (id) => seenAt.has(id) };
}

module.exports = { createPresence };
