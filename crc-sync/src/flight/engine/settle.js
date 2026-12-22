'use strict';

// Steps 7 and 8 of the engine (docs/wip/DES-STATE-MODEL.md §5.2 control, §5.4; STATE-MODEL-PLAN-S1 Task 14; H199,
// H205; questions.md Q29; carry.md M2).
//   7  every touched ACTIVE flight in TRANSFER_AGREED whose trigger is met (control-triggers.js) moves control, with
//      the move's effects. A trigger is a condition re-checked on every change, so a late accept still moves (H205).
//   8  every open request whose fact (or relation) moved in this item turns VOID (voidIfMoved), and so does every open
//      request on a flight whose record ended in this item (it moved on for good); a relation whose request so closes
//      ends (M2). A stand-by's own move was re-based before this step (Q12 b), so it stays open.
// Both repeat until nothing more changes (a move voids the other offers; an ended relation may touch a flight);
// more than MAX_ROUNDS rounds is EFFECT_LOOP.

const { keyOf, put } = require('./world.js');
const { versionOf } = require('./step.js');
const { stepDerived } = require('./derive.js');
const { endUngranted } = require('./ungranted.js');
const { triggerMet } = require('../control-triggers.js');
const { isOpen, voidIfMoved, compareIds } = require('../requests.js');
const { refuse, isRefusal } = require('../refusal.js');

const MAX_ROUNDS = 8;
const TRIGGER = 'trigger (DES §5.2 control, H199)';

/** The flights the item touched (a fact, life or record change), then `extra`, each once, in order. */
function touchedFlights(draft, extra) {
  const ids = draft.changes.filter(c => ['fact', 'life', 'record'].includes(c.ref.type)).map(c => c.ref.subjectId);
  return [...new Set([...ids, ...extra])].filter(id => typeof id === 'string' && Object.hasOwn(draft.world.flights, id));
}

/** Step 7. @returns {object} the draft | Refusal */
function moveControl(draft, env, extra) {
  let d = draft;
  for (const id of touchedFlights(d, extra)) {
    const flight = d.world.flights[id];
    if (flight.life.state !== 'ACTIVE' || !triggerMet(flight, { ...env.ctx, world: d.world, subjectId: id })) continue;
    d = stepDerived(d, { row: TRIGGER, input: { source: 'effect', subjectId: id, fact: 'control', kind: 'move', args: {} } }, env, 1);
    if (isRefusal(d)) return d;
  }
  return d;
}

/** Step 8. @returns {object} the draft | Refusal */
function voidMoved(draft, env) {
  const moved = new Set(draft.changes.filter(c => c.ref.type === 'fact' || c.ref.type === 'relation').map(c => c.key));
  const ended = new Set(draft.changes.filter(c => c.ref.type === 'life' && c.to && c.to.state === 'ENDED').map(c => c.ref.subjectId));
  let d = draft;
  const open = Object.values(draft.world.requests).filter(isOpen).sort((a, b) => compareIds(a.id, b.id));
  for (const req of open) {
    const key = req.relation ? keyOf({ type: 'relation', id: req.relation.id }) : keyOf({ type: 'fact', subjectId: req.subjectId, fact: req.fact });
    // a record that ended has no version to be based on: null voids any open request on it
    const now = ended.has(req.subjectId) ? null : moved.has(key) ? versionOf(d.world, req) : req.basedOnVersion;
    const next = voidIfMoved(req, now);
    if (next === req) continue;
    d = endUngranted(put(d, { type: 'request', id: req.id }, next), next, env, 0);
    if (isRefusal(d)) return d;
  }
  return d;
}

/**
 * Steps 7 and 8 until nothing more changes.
 * @param {string[]} extra flights to check besides those the item touched (the entry's subject; recheck's list)
 * @returns {object} the draft | Refusal
 */
function settle(draft, env, extra) {
  let d = draft;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const before = d;
    d = moveControl(d, env, extra);
    if (isRefusal(d)) return d;
    d = voidMoved(d, env);
    if (isRefusal(d)) return d;
    if (d === before) return d;
  }
  return refuse('EFFECT_LOOP', { detail: `triggers and voids did not settle in ${MAX_ROUNDS} rounds` });
}

module.exports = { settle };
