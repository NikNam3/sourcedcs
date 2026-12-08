'use strict';

// Which item an undo undoes (STATE-MODEL-PLAN-S2 S7; docs/wip/DES-STATE-MODEL.md §7): the hat's newest item on that
// subject (`cause.subjectId`, questions.md Q12) whose source is `controller`, which is not itself an undo
// (`cause.undo`) and which no later item undid. Nothing else is skipped: whether that item can still be undone is the
// engine's (UNDO_SUPERSEDED, H95), so a superseded newest item is refused rather than an older one undone in its place.
// The item must also count toward the subject's undo (retention.js undoCounts; mid-review R2 M5): when the newest
// candidate has left the subject's own window (kept in the file only through another subject), nothing is undone,
// never an older item in its place.

/**
 * @param {object[]} items the store's items, oldest first
 * @param {string} hat
 * @param {string} subjectId
 * @param {(item) => boolean} counts retention.js undoCounts for the subject
 * @returns {object|null} the item to undo, or null when nothing is left (NOT_UNDOABLE)
 */
function pickUndo(items, hat, subjectId, counts) {
  const undone = new Set();
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.cause.undo !== undefined) { undone.add(it.cause.undo); continue; }
    if (undone.has(it.id)) continue;
    if (it.source === 'controller' && it.hat === hat && it.cause.subjectId === subjectId) return counts(it) ? it : null;
  }
  return null;
}

module.exports = { pickUndo };
