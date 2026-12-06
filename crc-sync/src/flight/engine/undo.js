'use strict';

// Undo (docs/wip/DES-STATE-MODEL.md §5.3, §7; H95, H211; STATE-MODEL-PLAN-S1 Task 14): the inverse of a controller's own
// item, with all its effects, as one new item. All or nothing:
//   NOT_UNDOABLE     the item was not a controller's (a world event, a pilot's, a trigger has no inverse), or another
//                    hat's
//   UNDO_SUPERSEDED  anything the item changed is no longer as the item left it (a later entry of anyone, H95): every
//                    change's current value must equal its `to`, the whole snapshot (a fact's version included), and
//                    nothing is restored, not even the untouched part
// Otherwise every change's `from` comes back: a fact or life as it was (a JOINED member reopens), a relation, request
// or record the item made is removed. The new item's cause is `{ undo: item.id }`; its changes go from the item's `to`
// to what undo wrote.
// Versions only grow (ruling M16): a fact or relation comes back with its `from` state and values at the current
// version + 1, so a version number always names one content and an entry based on the undone version is STALE_FACT.
// An open request the undo brings back is re-based on the new version of the fact or relation it restored, since that
// version holds the content the request was based on.

const { refuse } = require('../refusal.js');
const { sameValues } = require('../facts/values-check.js');
const { readRef, writeRef, keyOf } = require('./world.js');
const { versionOf } = require('./step.js');
const { isOpen, rebase } = require('../requests.js');

const VERSIONED = ['fact', 'relation'];

/** What undo writes for change `c` (M16: a fact or relation at a new version). */
const restored = (c) => (c.from !== null && VERSIONED.includes(c.ref.type) ? { ...c.from, version: c.to.version + 1 } : c.from);

/** The key of what a request is based on. */
const basisOf = (req) => (req.relation ? keyOf({ type: 'relation', id: req.relation.id }) : keyOf({ type: 'fact', subjectId: req.subjectId, fact: req.fact }));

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
  const written = item.changes.map(c => ({ ...c, value: restored(c) }));
  let next = world;
  for (const c of [...written].reverse()) next = writeRef(next, c.ref, c.value);
  const bumped = new Set(written.filter(c => c.value !== null && VERSIONED.includes(c.ref.type)).map(c => keyOf(c.ref)));
  for (const c of written) {
    if (c.ref.type !== 'request' || c.value === null || !isOpen(c.value) || !bumped.has(basisOf(c.value))) continue;
    c.value = rebase(c.value, versionOf(next, c.value));
    next = writeRef(next, c.ref, c.value);
  }
  const changes = written.map(({ ref, to, value }) => ({ ref, from: to, to: value }));
  return { world: next, item: { id: ctx.nextId('h'), at: ctx.now, source: 'controller', hat, cause: { undo: item.id }, changes } };
}

module.exports = { undo };
