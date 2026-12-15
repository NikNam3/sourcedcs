'use strict';

// The words that are valid now for a strip (STATE-MODEL-PLAN-S3 Task 3; docs/wip/STATE-MODEL-S3-HANDOFF.md §7;
// docs/wip/DES-STATE-MODEL.md §5.7; H197: the client holds no rule, so the server says what may be typed). Pure.
//   suggestFor(world, subjectId, hat, sessionHats, ctx) -> [{ text, open, fact }]
//        text   what the controller types; `open` true: it ends where the controller types on (`DCT `, `FH`)
//        fact   the fact (or relation kind) it writes
//   dryRun(world, subjectId, hat, sessionHats, text, ctx) -> { fact, changes } | a refusal
//        the entry through the grammar and the engine on `world`, its result thrown away; `changes` false when it would
//        set what already stands
// Every candidate (candidates.js) is dry-run and kept when the engine takes it and it changes something. An open word is
// tried with a sample; with none (no fix or callsign is known to try) it is kept when the hat may write its fact.

const { parseEntry } = require('../grammar/index.js');
const { apply } = require('../engine/apply.js');
const { recordOf } = require('../engine/world.js');
const { sameValues } = require('../facts/values-check.js');
const { optionsFor } = require('../options.js');
const { isRefusal } = require('../refusal.js');
const { routedTo, baseOf, inputOf } = require('../entry-input.js');
const { candidatesFor } = require('./candidates.js');

const DRY_IDS = 9_000_000;   // ids of a thrown-away world: above any real one

const unversioned = (x) => (x && typeof x === 'object' ? { ...x, version: 0 } : x);
const changed = ({ from, to }) => !sameValues(unversioned(from), unversioned(to));

/** See the head of this file. */
function dryRun(world, subjectId, hat, sessionHats, text, ctx) {
  let n = DRY_IDS;
  const dry = { ...ctx, world, nextId: (prefix) => `${prefix}${++n}`, subjectId, hat, source: 'controller' };
  const parsed = parseEntry(text, dry);
  if (isRefusal(parsed)) return parsed;
  const out = apply(world, inputOf(parsed, { hat, sessionHats, subjectId }, baseOf(parsed, world, subjectId)), dry);
  return isRefusal(out) ? out : { fact: routedTo(parsed, world), changes: out.item.changes.some(changed) };
}

/** The candidate as a word to offer, or null. */
function judge(candidate, run, options) {
  const { text, sample, fact, by } = candidate;
  const open = candidate.open === true;
  if (open && sample === undefined) return options[by]?.writable ? { text, open, fact } : null;
  const got = run(sample ?? text);
  return got.refusal || !got.changes ? null : { text, open, fact: got.fact };
}

/** See the head of this file. */
function suggestFor(world, subjectId, hat, sessionHats, ctx) {
  const subject = recordOf(world, subjectId);
  if (!subject || (subject.kind === 'flight' && subject.life.state !== 'ACTIVE')) return [];
  const options = optionsFor(world, subjectId, hat, sessionHats, ctx);
  const run = (text) => dryRun(world, subjectId, hat, sessionHats, text, ctx);
  const out = [];
  for (const c of candidatesFor(world, subject, hat, options, ctx)) {
    const word = judge(c, run, options) ?? (c.whole ? judge({ ...c, text: c.whole }, run, options) : null);
    if (word && !out.some(w => w.text === word.text)) out.push(word);
  }
  return out;
}

module.exports = { suggestFor, dryRun };
