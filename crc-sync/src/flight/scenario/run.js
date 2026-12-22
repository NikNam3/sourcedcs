'use strict';

// runScenario: one walk across facts and flights in the shared scenario format, the same file the unit tests, the
// freeze goldens and the soak replay (docs/wip/DES-STATE-MODEL.md §5.9, §7; H211; STATE-MODEL-PLAN-S1 Task 16;
// questions.md Q29, Q30). Pure: the engine is driven with one ctx `{ now, nextId, lookups }`, the clock moves only by
// the steps' `at`, and the track is the scenario's own table (setup.js).
//
// Scenario  { name, cites: [...], facility, date?, now, fixture?, runwayEnds?, flights: [...], track?, steps: [...],
//           note? }
//           `facility` and `fixture` are the caller's: it builds `lookups` from them (the tests: fixtureLookups and the
//           data overrides of Q30). `runwayEnds` { [end]: 'AUTO'|'REQUIRED' } are the world's runway-end places with
//           their release switch (the store makes one per end, store/places.js; world-reads.js reads it, R2 M6). `now`
//           and every `at` are Zulu times of day on `date` (clock.js).
// Step      `cite` (required; one of the scenario's cites), `note?`, `label?`, `pending?: reason`, then in this order:
//   at                 the clock moves to it (never back)
//   track              { [flightId]: {...} | null } merged into the fake track
//                      after either, recheck(every ACTIVE flight) runs (Q29: triggers and voids with no entry)
//   one action, at most:
//     enter            typed text by the session `as` (the first is the hat) on flight `on`: parseEntry, then apply
//                      with basedOnVersion = the parsed fact's (or relation's) current version, or the step's own
//                      `basedOnVersion` (Q30, a stale client)
//     answer           grant | grantWithRestrictions | standBy | unable | withdraw by `as` to `request`: "last" is the
//                      newest open request addressed to the hat (on flight `on` when given); `args` optional (Q12 d)
//     event            { on, fact, kind, args? }: a world event through apply (radar lost, 7600, airborne, voidPassed)
//     undo             "last" (the hat's newest own entry, on `on` when given) or a step's `label`
//   refuse             the action's expected refusal (expect.js); without it the action must apply
//   expect             checked after everything above (expect.js)
// Result    { ok, steps: [{ i, ok, refusal?, mismatches, pending?, label? }] }: `ok` is every step ok or pending; a
//           pending step still runs (the world goes on as the engine answers) but does not fail the walk.
// A malformed scenario throws (a file error, not a walk result).

const { apply, recheck } = require('../engine/apply.js');
const { undo } = require('../engine/undo.js');
const { parseEntry } = require('../grammar/index.js');
const { isRefusal, refuse } = require('../refusal.js');
const { isOpen, compareIds } = require('../requests.js');
const { dayStart, instant } = require('./clock.js');
const { worldOf, mergeTrack, lookupsWith } = require('./setup.js');
const { matchExpect, matchRefusal } = require('./expect.js');

const TOP_KEYS = ['name', 'cites', 'facility', 'date', 'now', 'fixture', 'runwayEnds', 'flights', 'track', 'steps', 'note'];
const STEP_KEYS = ['cite', 'note', 'label', 'pending', 'at', 'track', 'as', 'on', 'enter', 'basedOnVersion', 'answer',
  'request', 'args', 'event', 'undo', 'refuse', 'expect'];
const ACTIONS = ['enter', 'answer', 'event', 'undo'];
const FIRST_ID = 100;

const fail = (msg) => { throw new Error(`scenario: ${msg}`); };

function checkKeys(where, obj, allowed) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) fail(`${where} is not an object`);
  const bad = Object.keys(obj).filter(k => !allowed.includes(k));
  if (bad.length) fail(`${where}: unknown key ${bad.join(', ')}`);
}

function checkStep(step, i, cites) {
  const where = `step ${i}`;
  checkKeys(where, step, STEP_KEYS);
  if (typeof step.cite !== 'string' || !cites.includes(step.cite)) fail(`${where}: cite ${JSON.stringify(step.cite)} is not one of the scenario's cites`);
  const actions = ACTIONS.filter(a => step[a] !== undefined);
  if (actions.length > 1) fail(`${where}: one action, not ${actions.join(' + ')}`);
  if (step.refuse !== undefined && actions.length === 0) fail(`${where}: refuse without an action`);
  if (['enter', 'answer', 'undo'].includes(actions[0]) && (!Array.isArray(step.as) || typeof step.as[0] !== 'string')) {
    fail(`${where}: ${actions[0]} needs as: [hat, ...]`);
  }
  if (actions[0] === 'enter' && typeof step.on !== 'string') fail(`${where}: enter needs on`);
  if (step.pending !== undefined && (typeof step.pending !== 'string' || !step.pending)) fail(`${where}: pending is a reason`);
  return actions[0] ?? null;
}

/** The version a controller's entry is based on: the parsed fact's on `on`, a named relation's, else none. */
function currentVersion(world, on, parsed) {
  if (parsed.relation !== undefined) {
    return parsed.relationId !== undefined && Object.hasOwn(world.relations, parsed.relationId) ? world.relations[parsed.relationId].version : undefined;
  }
  const record = world.flights[on] ?? world.places[on];
  return record && record.facts[parsed.fact] ? record.facts[parsed.fact].version : undefined;
}

function enterStep(s, step, ctx) {
  const [hat] = step.as;
  const session = { source: 'controller', hat, sessionHats: [...step.as] };
  const parsed = parseEntry(step.enter, { ...ctx, world: s.world, subjectId: step.on, hat, source: 'controller' });
  if (isRefusal(parsed)) return parsed;
  if (parsed.answer !== undefined) return apply(s.world, { ...session, answer: parsed.answer, requestId: parsed.requestId }, ctx);
  const input = { ...session, subjectId: step.on, ...parsed };
  const version = step.basedOnVersion ?? currentVersion(s.world, step.on, parsed);
  if (version !== undefined) input.basedOnVersion = version;
  return apply(s.world, input, ctx);
}

function answerStep(s, step, ctx) {
  const [hat] = step.as;
  if (step.request !== 'last') fail('answer: request is "last"');
  const open = Object.values(s.world.requests)
    .filter(r => isOpen(r) && r.to === hat && (step.on === undefined || r.subjectId === step.on))
    .sort((a, b) => compareIds(a.id, b.id));
  if (open.length === 0) return refuse('REQUEST_CLOSED', { detail: `no open request to ${hat}` });
  // "last" names the one open request; with two, a walk could pass on the wrong one (final review 3 #8)
  if (open.length > 1) fail(`answer: ${open.length} open requests to ${hat} (${open.map(r => r.id).join(', ')}); name the flight with "on"`);
  return apply(s.world, { source: 'controller', hat, sessionHats: [...step.as], answer: step.answer,
    requestId: open[0].id, args: structuredClone(step.args ?? {}) }, ctx);
}

function eventStep(s, step, ctx) {
  const e = step.event;
  checkKeys('event', e, ['on', 'fact', 'kind', 'args']);
  return apply(s.world, { source: 'world', subjectId: e.on, fact: e.fact, kind: e.kind, args: structuredClone(e.args ?? {}) }, ctx);
}

function undoStep(s, step, ctx) {
  const [hat] = step.as;
  let item;
  if (step.undo === 'last') {
    item = [...s.items].reverse().find(it => it.source === 'controller' && it.hat === hat && it.cause.undo === undefined
      && (step.on === undefined || it.cause.subjectId === step.on));
  } else {
    if (!Object.hasOwn(s.labels, step.undo)) fail(`undo: no step labelled ${step.undo}`);
    item = s.labels[step.undo];
  }
  if (!item) return refuse('NOT_UNDOABLE', { detail: `no entry of ${hat} to undo` });
  return undo(s.world, item, hat, ctx);
}

const RUN = { enter: enterStep, answer: answerStep, event: eventStep, undo: undoStep };

const activeIds = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').map(f => f.id);

/**
 * @param {object} scenario see the head of this file
 * @param {object} lookups the Lookups of the scenario's facility (its `track` is replaced by the scenario's)
 * @returns {{ ok: boolean, steps: { i: number, ok: boolean, refusal?: object, mismatches: string[], pending?: string,
 *            label?: string }[] }}
 */
function runScenario(scenario, lookups) {
  checkKeys('scenario', scenario, TOP_KEYS);
  if (!Array.isArray(scenario.cites) || scenario.cites.length === 0) fail('cites is a non-empty list');
  if (!Array.isArray(scenario.steps)) fail('steps is a list');
  const start = dayStart(scenario.date);
  const world0 = worldOf(scenario.flights, scenario.runwayEnds);
  let n = FIRST_ID;
  const s = { world: world0, tracks: {}, now: instant(scenario.now, start), items: [], labels: {} };
  s.tracks = mergeTrack(s.tracks, scenario.track ?? {}, s.world);
  const nextId = (prefix) => `${prefix}${++n}`;
  const steps = scenario.steps.map((step, i) => {
    const action = checkStep(step, i, scenario.cites);
    const mismatches = [];
    let moved = false;
    if (step.at !== undefined) {
      const t = instant(step.at, start);
      if (t < s.now) fail(`step ${i}: at ${step.at} is before the clock`);
      moved = t > s.now;
      s.now = t;
    }
    if (step.track !== undefined) s.tracks = mergeTrack(s.tracks, step.track, s.world);
    const ctx = { now: s.now, nextId, lookups: lookupsWith(lookups, s.tracks) };
    if (moved || step.track !== undefined) {
      const re = recheck(s.world, activeIds(s.world), ctx);
      if (re && isRefusal(re)) mismatches.push(`recheck refused ${re.refusal} (${re.detail ?? ''})`);
      else if (re) [s.world, s.items] = [re.world, [...s.items, re.item]];
    }
    let refusal = null;
    if (action) {
      const out = RUN[action](s, step, ctx);
      if (isRefusal(out)) refusal = out;
      else {
        [s.world, s.items] = [out.world, [...s.items, out.item]];
        if (step.label !== undefined) s.labels = { ...s.labels, [step.label]: out.item };
      }
      mismatches.push(...matchRefusal(refusal, step.refuse));
    }
    mismatches.push(...matchExpect(s.world, step.expect, ctx.lookups));
    return { i, ok: mismatches.length === 0, ...(refusal ? { refusal } : {}), mismatches,
      ...(step.pending !== undefined ? { pending: step.pending } : {}), ...(step.label !== undefined ? { label: step.label } : {}) };
  });
  return { ok: steps.every(r => r.ok || r.pending !== undefined), steps };
}

module.exports = { runScenario };
