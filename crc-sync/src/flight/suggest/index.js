'use strict';

// The words that are valid now for a strip (STATE-MODEL-PLAN-S3 Task 3; docs/wip/STATE-MODEL-S3-HANDOFF.md §7;
// docs/wip/DES-STATE-MODEL.md §5.7; H197: the client holds no rule, so the server says what may be typed). Pure.
//   suggestFor(world, subjectId, hat, sessionHats, ctx) -> [{ text, open, fact }]
//        text   what the controller types; `open` true: it ends where the controller types on (`VIA `, `L`)
//        fact   the fact (or relation kind) it writes
//   suggestLine(world, subjectId, hat, sessionHats, ctx, text) -> [{ before, words }]
//        behind `text`, the finished words of a line (H290): how its last action goes on (`before` is the text in front
//        of that action) and what may come next (`before` is the whole text). Nothing finished: one part, `before` ''
//   dryRun(world, subjectId, hat, sessionHats, text, ctx, { anyHat }) -> { fact, changes, last } | a refusal
//        the line through the grammar and the engine on `world`, its result thrown away; of its last action the `fact`, its
//        words (`last`) and `changes`, false when it would set what already stands. `anyHat` as in line/fold.js
// Every candidate (candidates.js) is dry-run behind what is typed already and kept when the engine takes it as an action of
// its own and it changes something. An open word is tried with a sample; with none (no fix or callsign is known to try) it
// is kept when the hat may write its fact and no free text in front takes it in.

const { splitAttest, wordsOf } = require('../grammar/index.js');
const { foldLine } = require('../line/fold.js');
const { recordOf } = require('../engine/world.js');
const { sameValues } = require('../facts/values-check.js');
const { optionsFor } = require('../options.js');
const { routedTo } = require('../entry-input.js');
const { candidatesFor } = require('./candidates.js');

const DRY_IDS = 9_000_000;   // ids of a thrown-away world: above any real one

const unversioned = (x) => (x && typeof x === 'object' ? { ...x, version: 0 } : x);
const changed = ({ from, to }) => !sameValues(unversioned(from), unversioned(to));

/** foldLine on a world that is thrown away, based on everything as it is. */
function dryFold(world, subjectId, hat, sessionHats, text, ctx, anyHat) {
  let n = DRY_IDS;
  return foldLine(world, { hat, sessionHats, subjectId, text, basedOn: null, anyHat }, { ...ctx, nextId: (prefix) => `${prefix}${++n}` });
}

/** See the head of this file. */
function dryRun(world, subjectId, hat, sessionHats, text, ctx, { anyHat = false } = {}) {
  const { steps, refusal } = dryFold(world, subjectId, hat, sessionHats, text, ctx, anyHat);
  if (refusal) return refusal;
  const last = steps.at(-1);
  return { fact: routedTo(last.parsed, last.before), changes: last.items.some(i => i.changes.some(changed)), last: last.words.join(' ') };
}

/** Whether the free text of the action in front of `text` (`R …`, `CO …`) takes it in. */
function swallowed(text, run) {
  const got = run(text);
  return !got.refusal && got.last !== text;
}

/** The candidate as a word to offer, or null. */
function judge(candidate, run, options) {
  const { text, sample, fact, by } = candidate;
  const open = candidate.open === true;
  if (open && sample === undefined) return options[by]?.writable && !swallowed(`${text}?`, run) ? { text, open, fact } : null;
  const tried = sample ?? text;
  const got = run(tried);
  return got.refusal || !got.changes || got.last !== tried ? null : { text, open, fact: got.fact };
}

/** The words for the subject as it is in `at`, each tried by `run`. */
function wordsAt(at, subjectId, hat, sessionHats, ctx, run) {
  const subject = recordOf(at, subjectId);
  if (!subject || (subject.kind === 'flight' && subject.life.state !== 'ACTIVE')) return [];
  const options = optionsFor(at, subjectId, hat, sessionHats, ctx);
  const out = [];
  for (const c of candidatesFor(at, subject, hat, options, ctx)) {
    const word = judge(c, run, options) ?? (c.whole ? judge({ ...c, text: c.whole }, run, options) : null);
    if (word && !out.some(w => w.text === word.text)) out.push(word);
  }
  return out;
}

/** See the head of this file. */
function suggestFor(world, subjectId, hat, sessionHats, ctx) {
  return wordsAt(world, subjectId, hat, sessionHats, ctx, (text) => dryRun(world, subjectId, hat, sessionHats, text, ctx));
}

/** See the head of this file. */
function suggestLine(world, subjectId, hat, sessionHats, ctx, text) {
  const { words, attest } = splitAttest(wordsOf(text), ctx);
  if (words.length === 0) return [{ before: '', words: suggestFor(world, subjectId, hat, sessionHats, ctx) }];
  if (attest) return [];
  const { steps, rest } = dryFold(world, subjectId, hat, sessionHats, text, ctx, true);
  const part = (at, count) => {
    const before = `${words.slice(0, count).join(' ')} `;
    return { before, words: wordsAt(at, subjectId, hat, sessionHats, ctx,
      (t) => dryRun(world, subjectId, hat, sessionHats, before + t, ctx, { anyHat: true })) };
  };
  const done = words.length - rest.length;
  const parts = [];
  if (steps.length > 1 && rest.length === 0) parts.push(part(steps.at(-1).before, done - steps.at(-1).words.length));
  if (steps.length > 0) parts.push(part(steps.at(-1).world, done));
  return parts;
}

module.exports = { suggestFor, suggestLine, dryRun };
