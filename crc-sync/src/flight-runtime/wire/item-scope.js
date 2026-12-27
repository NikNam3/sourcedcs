'use strict';

// A history item as one session may see it (STATE-MODEL-PLAN-S2 Task 12 fix; docs/wip/DES-STATE-MODEL.md §6.1 read
// scope, §7: truth never reaches a client). An item keeps only its changes on what the session is shown:
//   fact, life, link, callsign, record   the change's subject (`ref.subjectId`) is a shown flight, place or ship aircraft
//   relation             a party of the relation (before or after the change) is a shown flight or place, or one of
//                        the session's hats (session-view.js shows the same relations)
//   request              its subject is shown, or it is to or from one of the hats
// The cause names its subject only when that subject is shown; otherwise it is null (the item was caused elsewhere).
// An item with no change left is not sent: the delta that carries the store change then only moves `flightSeq`.

const isText = (x) => typeof x === 'string' && x.length > 0;

/**
 * @param {{ subjects: Set<string>, hats: string[] }} scope what the session is shown and its hats
 * @returns {(change: object) => boolean}
 */
function changeShown(scope) {
  const shown = (id) => isText(id) && scope.subjects.has(id);
  const hat = (id) => isText(id) && scope.hats.includes(id);
  const party = (p) => shown(p.flightId) || hat(p.positionId);
  return (c) => {
    const vals = [c.from, c.to].filter(v => v && typeof v === 'object');
    switch (c.ref.type) {
      case 'relation': return vals.some(v => Array.isArray(v.parties) && v.parties.some(party));
      case 'request': return vals.some(v => shown(v.subjectId) || hat(v.to) || hat(v.from));
      default: return shown(c.ref.subjectId);
    }
  };
}

/**
 * @param {object} item a history item
 * @param {{ subjects: Set<string>, hats: string[] }} scope
 * @returns {object|null} the item with only the changes the session is shown, or null when none is left
 */
function scopedItem(item, scope) {
  const changes = item.changes.filter(changeShown(scope));
  if (changes.length === 0) return null;
  const cause = item.cause && isText(item.cause.subjectId) && !scope.subjects.has(item.cause.subjectId) ? null : item.cause;
  return changes.length === item.changes.length && cause === item.cause ? item : { ...item, cause, changes };
}

module.exports = { scopedItem };
