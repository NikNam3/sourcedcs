'use strict';

// The words that are valid now for a strip (STATE-MODEL-PLAN-S3 Task 3; docs/wip/STATE-MODEL-S3-HANDOFF.md §7;
// docs/wip/DES-STATE-MODEL.md §5.7; H197: the client holds no rule, so the server says what may be typed). Pure.
//   suggestFor(world, subjectId, hat, sessionHats, ctx) -> [{ text, open, fact, note? }]
//        text   what the controller types; `open` true: it ends where the controller types on (`VIA `, `L`)
//        fact   the fact (or relation kind) it writes
//        note   of a handoff or a frequency change, what it does now: the same word offers the flight or only sends the pilot (H212)
//   suggestLine(world, subjectId, hat, sessionHats, ctx, text) -> [{ before, words }]
//        behind `text`, the finished words of a line (H290): how its last action goes on (`before` is the text in front
//        of that action) and what may come next (`before` is the text of all its actions, '' for none)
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

/** What a handoff or a frequency change typed now does, or null for any other action. */
function transferNote({ parsed, items, before }, subjectId) {
  const mode = { CONTACT: 'contact', MONITOR: 'monitor' }[parsed.args?.mode];
  if (parsed.kind !== 'offer' && !(parsed.kind === 'send' && mode)) return null;
  const isOffer = items.some(i => i.changes.some(({ from, to }) => to?.fact === 'control' && to.state === 'OPEN' && from?.state !== 'OPEN'));
  if (isOffer) return mode ? `handoff, then ${mode}` : 'handoff, no frequency change';
  const isKept = mode && parsed.args.position !== undefined && recordOf(before, subjectId)?.facts?.control?.state === 'HELD';
  return isKept ? `${mode} only, no handoff` : null;
}

/** See the head of this file. */
function dryRun(world, subjectId, hat, sessionHats, text, ctx, { anyHat = false } = {}) {
  const { steps, refusal } = dryFold(world, subjectId, hat, sessionHats, text, ctx, anyHat);
  if (refusal) return refusal;
  const last = steps.at(-1);
  return { fact: routedTo(last.parsed, last.before), note: transferNote(last, subjectId), changes: last.items.some(i => i.changes.some(changed)), last: last.words.join(' ') };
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
  return got.refusal || got.last !== tried ? null
    : { text, open, fact: got.fact, ...(got.note ? { note: got.note } : {}), ...(got.changes ? {} : { stands: true }) };
}

const headOf = (text) => text.split(' ')[0];
const isClosed = (w) => !w.open && w.text.includes(' ');

/** The words without those that stand already, but for one whose kind has one other word left (see the head). */
function offered(words) {
  const isAlone = (head) => words.filter(w => !w.stands && isClosed(w) && headOf(w.text) === head).length === 1;
  return words.filter(w => !w.stands || (isClosed(w) && isAlone(headOf(w.text)))).map(({ stands: _stands, ...w }) => w);
}

/** The words for the subject as it is in `at`, each tried by `run`. */
function wordsAt(at, subjectId, hat, sessionHats, ctx, run) {
  const subject = recordOf(at, subjectId);
  if (!subject || (subject.life && subject.life.state !== 'ACTIVE')) return [];
  const options = optionsFor(at, subjectId, hat, sessionHats, ctx);
  const out = [];
  for (const c of candidatesFor(at, subject, hat, options, ctx)) {
    const word = judge(c, run, options) ?? (c.whole ? judge({ ...c, text: c.whole }, run, options) : null);
    if (word && !out.some(w => w.text === word.text)) out.push(word);
  }
  return offered(out);
}

/** See the head of this file. */
function suggestFor(world, subjectId, hat, sessionHats, ctx) {
  return wordsAt(world, subjectId, hat, sessionHats, ctx, (text) => dryRun(world, subjectId, hat, sessionHats, text, ctx));
}

/** See the head of this file. */
function suggestLine(world, subjectId, hat, sessionHats, ctx, text) {
  const { words, attest } = splitAttest(wordsOf(text), ctx);
  if (attest) return [];
  const { steps, rest } = dryFold(world, subjectId, hat, sessionHats, text, ctx, true);
  const part = (at, count) => {
    const before = words.slice(0, count).map(w => `${w} `).join('');
    return { before, words: wordsAt(at, subjectId, hat, sessionHats, ctx,
      (t) => dryRun(world, subjectId, hat, sessionHats, before + t, ctx, { anyHat: true })) };
  };
  const done = words.length - rest.length;
  const last = steps.at(-1);
  const next = part(last?.world ?? world, done);
  return last && rest.length === 0 ? [part(last.before, done - last.words.length), next] : [next];
}

module.exports = { suggestFor, suggestLine, dryRun };
