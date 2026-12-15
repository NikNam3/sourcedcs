'use strict';

// A typed line folded over the engine (docs/wip/STRIP-LINE.md, H290): its actions from left to right, each split off by the
// grammar (split.js) and applied to the world the ones before it left. Pure; index.js makes one item of it.
//   line   { hat, sessionHats, subjectId, text, basedOn, anyHat }
//     basedOn  { facts: { name: version }, relations: { id: version } } as the controller read them, or null: as they are
//              now (a dry run). What an earlier action of the line wrote is read by nobody yet: it is taken as it is.
//     anyHat   an action another Position of the session may make is made as that one; else only as `hat`
//   foldLine(world, line, ctx) -> { steps, rest, refusal? }
//     steps    the applied actions: { words, parsed, hat, before, world, items }, `items` the engine's, more than one when an
//              instruction was said again (stands.js)
//     rest     the words not applied, the refused action first
//     refusal  why, with the refused action's `action` (its words) when it is not the whole line; a CHOOSE with the text
//              `before` it and the `rest`, CW group included
// A trailing CW group is every action's.

const { splitAttest, wordsOf } = require('../grammar/index.js');
const { apply } = require('../engine/apply.js');
const { isBased, routedTo, baseOf, inputOf } = require('../entry-input.js');
const { refuse, isRefusal } = require('../refusal.js');
const { nextAction } = require('./split.js');
const { statedBy, stands, lossOf } = require('./stands.js');

/**
 * The version `parsed` is based on. The controller read the world the line started from: what they read of it must still
 * have stood there; what the line itself changed since is taken as it is.
 */
function versionOf(parsed, start, world, line) {
  const now = baseOf(parsed, world, line.subjectId);
  if (line.basedOn === null || !isBased(parsed)) return now;
  const ofFact = parsed.fact !== undefined;
  if (!ofFact && !Object.hasOwn(start.relations, parsed.relationId)) return now;   // the line made it
  const read = ofFact ? line.basedOn.facts[parsed.fact] : line.basedOn.relations[parsed.relationId];
  if (read === undefined) return refuse(ofFact ? 'BAD_ARGS' : 'STALE_FACT', { detail: `basedOn names no version of ${routedTo(parsed, world)}` });
  return read === baseOf(parsed, start, line.subjectId) ? now : read;
}

/** The next action applied as `hat`: `{ words, parsed, hat, before, world, items }`, or `{ refusal, words? }`. */
function actAs(hat, start, world, words, attest, line, ctx) {
  const here = { ...ctx, world, subjectId: line.subjectId, hat, source: 'controller' };
  const next = nextAction(words, attest, here);
  if (isRefusal(next)) return { refusal: next };
  const said = words.slice(0, next.length);
  if (next.slip) return { refusal: next.slip, words: said };
  const base = versionOf(next.parsed, start, world, line);
  if (isRefusal(base)) return { refusal: base, words: said };
  const who = { hat, sessionHats: line.sessionHats, subjectId: line.subjectId };
  const out = apply(world, inputOf(next.parsed, who, base), here);
  if (isRefusal(out)) return { refusal: out, words: said };
  return { words: said, parsed: next.parsed, hat, before: world, world: out.world, items: [out.item] };
}

/** actAs the line's hat, or the session's own other hat the engine names as the one that may. */
function act(start, world, words, attest, line, ctx) {
  const got = actAs(line.hat, start, world, words, attest, line, ctx);
  const by = got.refusal?.refusal === 'NOT_WRITER' ? got.refusal.by : undefined;
  return line.anyHat && by !== line.hat && line.sessionHats.includes(by) ? actAs(by, start, world, words, attest, line, ctx) : got;
}

const text = (words) => words.join(' ');

/** An earlier action's crossing or speed, said once more behind `step`. */
function sayAgain(step, earlier, line, ctx) {
  const who = { hat: step.hat, sessionHats: line.sessionHats, subjectId: line.subjectId };
  const out = apply(step.world, inputOf(earlier.parsed, who, baseOf(earlier.parsed, step.world, line.subjectId)), ctx);
  return isRefusal(out) ? out : { ...step, world: out.world, items: [...step.items, out.item] };
}

/** What to call words that are no action: their first, unless the refusal names it already. */
const headOf = (refusal, rest) => (refusal.refusal === 'UNKNOWN_TOKEN' ? [] : rest.slice(0, 1));

/** `step` with everything earlier still standing, `standing` losing what only led to it; or a refusal. */
function settle(step, standing, line, ctx) {
  let now = step;
  for (const s of [...standing]) {
    if (stands(s, now.world, line.subjectId)) continue;
    const loss = lossOf(s.step, step, s);
    if (loss === 'dropped') standing.splice(standing.indexOf(s), 1);
    if (loss === 'again') now = sayAgain(now, s.step, line, ctx);
    if (loss === 'refused') return refuse('REPLACES_EARLIER', { detail: text(s.step.words) });
    if (isRefusal(now)) return now;
  }
  return now;
}

/** See the head of this file. */
function foldLine(world, line, ctx) {
  const { words, attest } = splitAttest(wordsOf(line.text), ctx);
  if (words.length === 0) return { steps: [], rest: [], refusal: refuse('BAD_ARGS', { detail: 'nothing typed' }) };
  const steps = [];
  const standing = [];
  let rest = words;
  const end = (refusal, said = []) => {
    const named = said.length > 0 && said.length < words.length ? { ...refusal, action: text(said) } : refusal;
    const choice = refusal.refusal === 'CHOOSE' ? { before: text(words.slice(0, words.length - rest.length)),
      rest: text(attest ? [...rest, 'CW', ...attest] : rest) } : {};
    return { steps, rest, refusal: { ...named, ...choice } };
  };
  while (rest.length > 0) {
    const now = steps.at(-1)?.world ?? world;
    const got = act(world, now, rest, attest, line, ctx);
    if (got.refusal) return end(got.refusal, got.words ?? headOf(got.refusal, rest));
    const step = settle(got, standing, line, ctx);
    if (isRefusal(step)) return end(step, got.words);
    steps.push(step);
    for (const said of statedBy(step, line.subjectId)) {
      if (!standing.some(s => s.fact === said.fact && s.key === said.key && s.value === said.value)) standing.push({ ...said, step });
    }
    rest = rest.slice(step.words.length);
  }
  return { steps, rest };
}

module.exports = { foldLine };
