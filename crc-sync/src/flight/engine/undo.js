'use strict';

// Undo (docs/wip/DES-STATE-MODEL.md §5.3, §7; H95, H211; STATE-MODEL-PLAN-S1 Task 14): the inverse of a controller's own
// item, with all its effects, as one new item. All or nothing:
//   NOT_UNDOABLE     the item was not a controller's (a world event, a pilot's, a trigger has no inverse), or another
//                    hat's
//   UNDO_SUPERSEDED  anything the item changed is no longer as the item left it (a later entry of anyone, H95): every
//                    change's current value must equal its `to`, the whole snapshot (a fact's version included), and
//                    nothing is restored, not even the untouched part
// Otherwise every change's `from` comes back: a fact or life as it was (a JOINED member reopens), a relation, request
// or record the item made is removed. The new item's cause is `{ undo: item.id }`; its changes are the inverse ones.

const { refuse } = require('../refusal.js');
const { sameValues } = require('../facts/values-check.js');
const { readRef, writeRef } = require('./world.js');

const name = (ref) => [ref.type, ref.subjectId ?? ref.id, ref.fact].filter(Boolean).join(' ');

/**
 * @param {object} world
 * @param {object} item a history item apply() answered
 * @param {string} hat the Position asking
 * @param {{ now: number, nextId: (prefix: string) => string }} ctx
 * @returns {{ world, item } | { refusal }}
 */
function undo(world, item, hat, ctx) {
  if (!item || item.source !== 'controller' || typeof hat !== 'string' || item.hat !== hat) {
    return refuse('NOT_UNDOABLE', { detail: item && item.source !== 'controller' ? `a ${item.source} item` : `not ${hat}'s` });
  }
  const moved = item.changes.find(c => !sameValues(readRef(world, c.ref), c.to));
  if (moved) return refuse('UNDO_SUPERSEDED', { detail: `${name(moved.ref)} changed since ${item.id}` });
  let next = world;
  for (const c of [...item.changes].reverse()) next = writeRef(next, c.ref, c.from);
  const changes = item.changes.map(({ ref, from, to }) => ({ ref, from: to, to: from }));
  return { world: next, item: { id: ctx.nextId('h'), at: ctx.now, source: 'controller', hat, cause: { undo: item.id }, changes } };
}

module.exports = { undo };
