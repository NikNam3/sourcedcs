'use strict';

// A typed line entered (docs/wip/STRIP-LINE.md, H290): all its actions or none, as one history item, so one undo takes
// the line back (H95 as for any item). Pure, the engine's answer shape.
//   enterLine(world, line, ctx) -> { world, item } | Refusal     (line and the refusal's extra keys: fold.js)
// The item of one action is the engine's own. A line's has every changed thing once, from before the line to after it,
// the first action's Position, and the cause `{ subjectId, line: [cause, …] }`, one per action.

const { keyOf, readRef } = require('../engine/world.js');
const { sameValues } = require('../facts/values-check.js');
const { foldLine } = require('./fold.js');

/** The changes of `items` as one list: a fact or life on a record the line made belongs to that record's change. */
function mergedChanges(items, world) {
  const first = new Map();
  for (const { ref, from } of items.flatMap(i => i.changes)) {
    const inRecord = ['fact', 'life', 'link', 'callsign', 'squawk'].includes(ref.type) && first.has(keyOf({ type: 'record', subjectId: ref.subjectId }));
    if (!inRecord && !first.has(keyOf(ref))) first.set(keyOf(ref), { ref, from });
  }
  return [...first.values()].map(({ ref, from }) => ({ ref, from, to: readRef(world, ref) })).filter(c => !sameValues(c.from, c.to));
}

/** See the head of this file. */
function enterLine(world, line, ctx) {
  const { steps, refusal } = foldLine(world, line, ctx);
  if (refusal) return refusal;
  const items = steps.flatMap(s => s.items);
  const last = { world: steps.at(-1).world, item: items.at(-1) };
  if (items.length === 1) return last;
  const causes = steps.map(s => s.items[0].cause);
  return { world: last.world, item: { ...last.item, hat: items[0].hat, changes: mergedChanges(items, last.world),
    cause: { subjectId: line.subjectId, line: causes } } };
}

module.exports = { enterLine };
