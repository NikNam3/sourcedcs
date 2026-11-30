'use strict';
/* A booking id says which home it has (docs/wip/DES-SSOT-P04.md section 5.2):
   an airspace booking lives in the SOT and is written A<n> here; a controller
   or legacy range booking lives in bookings.json and keeps its plain number. */

function toWebId(sotId) { return 'A' + sotId; }

/* {home: 'sot' | 'local', id} for a well-formed id, else null. */
function parseWebId(s) {
  const m = /^(A?)([1-9][0-9]{0,15})$/.exec(String(s));
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id)) return null;
  return { home: m[1] ? 'sot' : 'local', id };
}

module.exports = { toWebId, parseWebId };
