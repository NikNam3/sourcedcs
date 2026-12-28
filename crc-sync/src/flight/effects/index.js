'use strict';

// effectsOf: the one place FAA rules that cross facts live (docs/wip/DES-STATE-MODEL.md §5.3; STATE-MODEL-PLAN-S1
// Task 13). Pure: it answers what a change causes, and the engine (Task 14) applies it in the same history item.
//
//   change   { subjectId, fact | relation, kind, args, from, to, input }: one change the engine just applied. A fact
//            change's from/to are the Fact before and after; a relation change's the Relation (from null: created).
//            `input` is the Input that made it (its source and hat). `world` is the world after the change.
//   Derived  each carries `row` (the table row's id) and `cite`, and exactly one of:
//     { input }            an Input, source 'effect', on a fact or an existing relation
//     { open }             a Request to open: { subjectId, fact, transition: { kind, args }, from, to }
//     { aircraft }         { ship, type, unit, flightId }: a new ship aircraft (ADR 0220)
//     { life }             { subjectId, state: 'ENDED', reason, lead? }: end a record
//     { create }           { from: leadId, members: [identity] }: one new record per member (split-record.js)
//     { withdraw }         a request id: the open request is withdrawn by its proposer (engine/end.js endDerived)
//     { replace: { open } } the change itself is not applied; the request opens instead (H214)
//     { refuse }           the whole entry is refused with this Refusal (CHOOSE with its candidates, …)
//   A `refuse` is answered alone; else a `replace` is answered alone (the change it replaces never happened, so nothing
//   else derived from it stands). What the engine does with each: task-13-report.md, "What Task 14 must do".
//
// Each row emits only when its target transition is legal from the current state (questions.md Q28); a derived input
// that still refuses is a bug the engine reports as `effect <row>: <code>`. Rows are listed in the brief's numbering;
// row 9 is gone (M11), 21-27 are the rows added by M2, Q15, Q28, H214 and M19; 30-32 stage 2's (STATE-MODEL-PLAN-S2
// S12; questions.md Q3, Q8), 33 stage 3's (the cleared route, H195); 18 and 22 are gone, 34 and 35 the
// airspace permission's (docs/wip/DES-AIRSPACE.md), 36 the VFR to IFR adoption's (H193; ADR 0191 §7), 37 the
// climb-out's (4-8-12),
// 39 and 40 a ship's deck, 41 to 48, 56 and 57 the aircraft at her, 49 to 51 due regard, 52 to 55 the recovery tanker,
// 59 a controller's own Positions'.

const ROWS = Object.freeze([
  ...require('./rows-path.js'),
  ...require('./rows-service.js'),
  ...require('./rows-surface.js'),
  ...require('./rows-clearance.js'),
  ...require('./rows-handoff.js'),
  ...require('./rows-relations.js'),
  ...require('./rows-airspace.js'),
  ...require('./rows-ship.js'),
  ...require('./rows-ship-aircraft.js'),
  ...require('./rows-due-regard.js'),
  ...require('./rows-tanker.js'),
].sort((a, b) => Number(a.id) - Number(b.id)));

/**
 * effectsOf over another table (the tests' throwaway rows).
 * @param {readonly { id, cite, derive }[]} rows
 * @returns {(change, world, ctx) => object[]}
 */
function effectsWith(rows) {
  return (change, world, ctx) => {
    const out = [];
    for (const r of rows) for (const d of r.derive(change, world, ctx)) out.push({ row: r.id, cite: r.cite, ...d });
    const refusal = out.find(d => d.refuse);
    if (refusal) return [refusal];
    const replace = out.find(d => d.replace);
    return replace ? [replace] : out;
  };
}

/**
 * What one applied change causes.
 * @param {object} change see the head of this file
 * @param {object} world the world after the change
 * @param {object} ctx Ctx (lookups, now)
 * @returns {object[]} Derived, in row order
 */
const effectsOf = effectsWith(ROWS);

module.exports = { ROWS, effectsOf, effectsWith };
