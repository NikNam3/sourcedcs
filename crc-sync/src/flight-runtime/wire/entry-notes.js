'use strict';

// What an entry that went through did not do, said back on its ack (H212): an `FC X` / `MON X` to a Position with no
// route to it (or before Center has a radar target) changes the frequency alone, and nothing on the strip says that no
// handoff was made. Pure, over the world after the entry and the entry's item.
// Nor does it say that due regard was recorded where nobody knows how far the coast is.
//   noteOf(world, item) -> 'frequency only, no handoff to X' | 'distance to the coast unknown' | null

const { isOpen } = require('../../flight/requests.js');

/** Whether control of `subjectId` is with `position`, moving to it, or offered to it. */
function controlGoesTo(world, subjectId, position) {
  const control = world.flights[subjectId]?.facts?.control;
  if (!control) return false;
  if (control.values?.holder === position || control.values?.receiving?.position === position) return true;
  return Object.values(world.requests).some(r => r.subjectId === subjectId && r.fact === 'control' && isOpen(r) && r.to === position);
}

/**
 * @param {object} world the world after the entry
 * @param {{ changes: object[] }} item the entry's item
 * @returns {string|null}
 */
function noteOf(world, item) {
  for (const c of item?.changes ?? []) {
    if (c.ref.type === 'fact' && c.ref.fact === 'dueRegard' && c.to?.values?.isCoastKnown === false) return 'distance to the coast unknown';
    if (c.ref.type !== 'fact' || c.ref.fact !== 'frequency') continue;
    const position = c.to?.values?.position;
    const sent = ['SENT', 'ON_FREQUENCY'].includes(c.to?.state) && c.to.values.mode !== 'STAYS';
    if (sent && typeof position === 'string' && position !== c.from?.values?.position && !controlGoesTo(world, c.ref.subjectId, position)) {
      return `frequency only, no handoff to ${position}`;
    }
  }
  return null;
}

module.exports = { noteOf };
