'use strict';

// The flight store (STATE-MODEL-PLAN-S2 Task 9; docs/wip/DES-STATE-MODEL.md §5.9, §7; S4-S7, P5, P6; questions.md
// Q27, Q33-Q35, Q39): the one holder of the flight world and the one path every source's input takes to the engine.
//   apply(input)      controller, world and pilot inputs alike: ctx `{ now: clock.now() (mission time, ADR 0079),
//                     nextId (ids.js, never given back), lookups: lookupsFor(world), world }`. An ok result replaces the
//                     world, keeps the item (retention.js), queues the plan statuses it raises in the outbox
//                     (status-moves.js), reconciles the beacon codes (codes.js), persists flight-world.json in one write
//                     (persist.js; skipped when unchanged; end review R3a M2), then appends the item to
//                     flight-history.jsonl (a kill between the two loses an audit line, never an id: mid-review R2 I1),
//                     advances the sync log and calls onChange once. A refusal changes nothing but the id counter.
//   undo(hat, sessionHats, subjectId)  the item undo-pick.js picks (S7) among those that count toward the subject's
//                     undo (retention.js undoCounts, mid-review R2 M5), NOT_UNDOABLE when none is left
//   recheck(subjectIds?)              the engine's steps 7-9 (every ACTIVE flight by default), item or null
//   bind / view       bindings (S5) and Facility view marks (views.js), written without an item, persisted; views()
//                     answers the marks `{ [facilityId]: { [flightId]: marks } }` (read only)
//   staffingChanged() the H189 revert under the H190 grace (release-revert.js); the sign-on path (Task 14) and the
//                     1 Hz tick (Task 10) call it, so it is idempotent and cheap
//   resetForMission(missionId)  S6: the world persisted, the session closed (archive.js: its archive, its history
//                     file moved beside it, mid-review R2 M10), then a world of initial places, items, floors and
//                     views cleared, the plan links cleared but those an unsent outbox entry names (Q39), `missionId`
//                     set, persisted, one sync epoch
//   outbox, planLinks the plan loop's tables (tables.js; P6, Q39)
// Files (state-paths.js, env overrides): CRCSYNC_FLIGHT_WORLD_PATH (state/flight-world.json), CRCSYNC_FLIGHT_HISTORY_PATH
// (state/flight-history.jsonl, the current session only), CRCSYNC_FLIGHT_ARCHIVE_DIR (state/flight-archive/: each ended
// session's archive and history file). A world file it cannot read stops
// start-up (persist.js FlightFileError). A failed write is logged with its file and the store goes on (memory is the
// truth until the next write succeeds). The id counter starts at the larger of the world file's `ids.next` and one
// above the highest id the history file names (S4; mid-review R2 I1: the world write may not have landed).

const path = require('path');
const { apply: engineApply, recheck: engineRecheck } = require('../../flight/engine/apply.js');
const { undo: engineUndo } = require('../../flight/engine/undo.js');
const { emptyWorld } = require('../../flight/engine/world.js');
const { hatProblem } = require('../../flight/authority.js');
const { refuse, isRefusal } = require('../../flight/refusal.js');
const { partyLinks } = require('../../flight/visibility.js');
const { BINDING_KEYS, bindingsProblem } = require('../../flight/record-shape.js');
const { SyncLog } = require('../../efsp/sync/sync-log.js');
const { dirs, writePath } = require('../../state-paths.js');
const { FlightFileError, readWorldFile, bodyOf, writeWorldFile } = require('./persist.js');
const { createHistoryLog } = require('./history-log.js');
const { createIds } = require('./ids.js');
const { initialPlaces } = require('./places.js');
const { marksProblem, dismissProblem, withMarks, undismissNewParties, pruneViews } = require('./views.js');
const { pickUndo } = require('./undo-pick.js');
const { subjectsOf, retain, undoCounts } = require('./retention.js');
const { graceOver, revertInputs, requiredEnds, createRevertWarnings } = require('./release-revert.js');
const { closeSession } = require('./archive.js');
const { reconcileCodes } = require('./codes.js');
const { createOutbox, createPlanLinks } = require('./tables.js');
const { statusMovesOf } = require('./status-moves.js');

const DEPS = ['env', 'clock', 'wallClock', 'directory', 'lookupsFor', 'log', 'codeAllocator'];

/** The store's three paths from `env` (read when the store is made, never at require time). */
function pathsOf(env) {
  return {
    world: writePath('flight-world.json', env.CRCSYNC_FLIGHT_WORLD_PATH, env),
    history: writePath('flight-history.jsonl', env.CRCSYNC_FLIGHT_HISTORY_PATH, env),
    archiveDir: env.CRCSYNC_FLIGHT_ARCHIVE_DIR || path.join(dirs(env).stateDir, 'flight-archive'),
  };
}

function checkDeps(deps) {
  for (const k of DEPS) if (deps[k] === undefined || deps[k] === null) throw new Error(`createFlightStore: ${k} is required`);
  if (!Number.isFinite(deps.signOnGraceMs) || deps.signOnGraceMs < 0) throw new Error('createFlightStore: signOnGraceMs is a number of ms >= 0');
  if (typeof deps.log.warn !== 'function' || typeof deps.log.error !== 'function') throw new Error('createFlightStore: log needs warn and error');
}

/** The highest counter number flight-history.jsonl names (S4; mid-review R2 I1), FlightFileError when unreadable. */
function highestLogged(history, file) {
  try { return history.highestId(); } catch (e) { throw new FlightFileError(file, `unreadable: ${e.message}`); }
}

const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);
const activeIds = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').map(f => f.id);

/**
 * @param {{ env, clock: { now() }, wallClock: { now() }, directory, lookupsFor: (world) => Lookups, log: { warn, error },
 *           signOnGraceMs: number, codeAllocator: CodeAllocator }} deps
 * @returns {object} FlightStore (STATE-MODEL-PLAN-S2 shared shapes, plus staffingChanged, onReset, outbox, planLinks)
 * @throws {FlightFileError} when flight-world.json cannot be read
 */
function createFlightStore(deps) {
  checkDeps(deps);
  const { env, clock, wallClock, directory, log, signOnGraceMs, codeAllocator } = deps;
  const lookupsOf = deps.lookupsFor;   // built per call: its members read live state (staffing, tracks)
  const paths = pathsOf(env);
  const stored = readWorldFile(paths.world, directory);
  const history = createHistoryLog(paths.history);
  const startedWall = wallClock.now();
  const revertWarnings = createRevertWarnings();
  const sync = new SyncLog({ epoch: true });
  const ids = createIds(Math.max(stored ? stored.next : 1, 1 + highestLogged(history, paths.history)));
  const listeners = new Set();
  const resetListeners = new Set();
  const s = {
    missionId: stored ? stored.missionId : null,
    world: stored ? stored.world : { ...emptyWorld(), places: initialPlaces(directory) },
    items: stored ? stored.items : [],
    floors: stored ? stored.undoFloors : {},
    views: stored ? stored.views : {},
  };
  let lastBody = null;
  const outbox = createOutbox(stored ? stored.outbox : [], { nextId: ids.next, changed: persist });
  const planLinks = createPlanLinks(stored ? stored.planLinks : {}, { changed: persist });

  function persist() {
    const body = bodyOf({ missionId: s.missionId, next: ids.peek(), world: s.world, items: s.items, views: s.views,
      undoFloors: s.floors, outbox: outbox.stored(), planLinks: planLinks.stored() });
    if (body === lastBody) return true;
    try {
      writeWorldFile(paths.world, body, wallClock.now());
      lastBody = body;
      return true;
    } catch (e) {
      log.error('flight world not persisted', { file: paths.world, err: e.message });
      return false;
    }
  }

  function reconcile() {
    for (const c of reconcileCodes(codeAllocator, s.world, wallClock.now())) {
      log.warn('two ACTIVE flights bind one beacon code', c);
    }
  }

  function emit(change) {
    for (const fn of listeners) {
      try { fn(change); } catch (e) { log.error('flight store onChange listener failed', { err: e.message }); }
    }
  }

  const ctxOf = (world) => ({ now: clock.now(), nextId: ids.next, lookups: lookupsOf(world), world });

  /** Q27: the dismissals the item cleared (a new party reason at a dismissing Facility). */
  function undismiss(before, item) {
    const parties = (world) => (id) => partyLinks(world, id, { lookups: lookupsOf(world) });
    return undismissNewParties(s.views, subjectsOf(item), parties(before), parties(s.world), directory.facilityOf);
  }

  /** An ok engine answer becomes the store's (see the head of this file). */
  function commit(out) {
    const before = s.world;
    s.world = out.world;
    const { views, cleared } = undismiss(before, out.item);
    s.views = pruneViews(views, s.world);
    ({ items: s.items, floors: s.floors } = retain([...s.items, out.item], s.world, s.floors));
    for (const e of statusMovesOf(out.item, wallClock.now())) outbox.addUnsaved(e);   // R3a M2: in the item's write
    reconcile();
    persist();
    try {
      history.append(out.item, s.missionId, wallClock.now());
    } catch (e) {
      log.error('flight history not appended', { file: paths.history, item: out.item.id, err: e.message });
    }
    sync.advance();
    emit({ items: [out.item], bindings: [], views: cleared });
    return out.item;
  }

  const answer = (out) => (isRefusal(out) ? { ok: false, refusal: out } : { ok: true, item: commit(out) });

  function apply(input) {
    return answer(engineApply(s.world, input, ctxOf(s.world)));
  }

  function undo(hat, sessionHats, subjectId) {
    const ctx = ctxOf(s.world);
    const bad = hatProblem({ hat, sessionHats }, ctx.lookups);
    if (bad) return { ok: false, refusal: bad };
    const item = pickUndo(s.items, hat, subjectId, undoCounts(s.items, s.world, s.floors, subjectId));
    if (!item) return { ok: false, refusal: refuse('NOT_UNDOABLE', { detail: `nothing of ${hat} on ${subjectId} is left to undo` }) };
    return answer(engineUndo(s.world, item, hat, ctx));
  }

  function recheck(subjectIds) {
    const list = subjectIds ?? activeIds(s.world);
    if (list.length === 0) return null;
    const out = engineRecheck(s.world, list, ctxOf(s.world));
    if (out === null) return null;
    if (isRefusal(out)) {
      log.warn('flight recheck refused', { refusal: out.refusal, detail: out.detail });
      return null;
    }
    return commit(out);
  }

  /** A change without an item (S5): persisted, one sync step, one onChange. */
  function sideChange(change) {
    persist();
    sync.advance();
    emit({ items: [], bindings: [], views: [], ...change });
  }

  function bind(flightId, bindings) {
    const fl = own(s.world.flights, flightId);
    if (!fl) return false;
    const next = { ...fl.bindings };
    for (const [k, v] of Object.entries(bindings)) {
      if (!BINDING_KEYS.includes(k)) throw new Error(`bind ${flightId}: unknown binding ${k}`);
      if (v === null) { delete next[k]; continue; }
      if (fl.life.state !== 'ACTIVE') return false;          // an ended flight is only unbound
      next[k] = v;
    }
    if (!Object.hasOwn(next, 'track')) delete next.byHand;  // a hand binding goes with its track
    const bad = bindingsProblem(next);                       // record-shape.js: ids, and byHand only beside a track
    if (bad) throw new Error(`bind ${flightId}: ${bad}`);
    if (JSON.stringify(next) === JSON.stringify(fl.bindings)) return false;
    s.world = { ...s.world, flights: { ...s.world.flights, [flightId]: { ...fl, bindings: next } } };
    sideChange({ bindings: [flightId] });
    return true;
  }

  function view(facilityId, flightId, marks) {
    if (!directory.facilityIds().includes(facilityId)) return refuse('BAD_ARGS', { detail: `unknown Facility ${facilityId}` });
    const fl = own(s.world.flights, flightId);
    if (!fl) return refuse('UNKNOWN_SUBJECT', { detail: String(flightId) });
    if (fl.life.state !== 'ACTIVE') return refuse('SUBJECT_ENDED', { detail: flightId });
    const p = marksProblem(marks);
    if (p) return refuse('BAD_ARGS', { detail: p });
    const no = dismissProblem(fl, facilityId, marks, directory.facilityOf);
    if (no) return no;
    const next = withMarks(s.views, facilityId, flightId, marks);
    if (next === s.views) return false;
    s.views = next;
    sideChange({ views: [{ facilityId, flightId }] });
    return true;
  }

  function staffingChanged() {
    if (!graceOver(wallClock.now(), startedWall, signOnGraceMs)) return [];
    const required = requiredEnds(s.world);
    revertWarnings.keepOnly(required);
    if (required.length === 0) return [];
    const done = [];
    for (const input of revertInputs(s.world, lookupsOf(s.world))) {
      const out = apply(input);
      if (out.ok) {
        done.push(out.item);
        revertWarnings.passed(input.subjectId);
      } else if (revertWarnings.first(input.subjectId, out.refusal.refusal)) {
        log.warn('release revert refused', { end: input.subjectId, refusal: out.refusal.refusal, detail: out.refusal.detail });
      }
    }
    return done;
  }

  function resetForMission(missionId) {
    if (missionId !== null && !(typeof missionId === 'string' && missionId)) throw new Error('resetForMission: a mission id is text or null');
    const saved = persist();   // the ended session's ids on disk before its history leaves (archive.js)
    const archive = closeSession({ dir: paths.archiveDir, missionId: s.missionId, world: s.world, history, rotate: saved, log });
    const pending = new Set(outbox.stored().map(e => e.planId).filter(id => typeof id === 'string'));
    planLinks.keepOnly(planId => pending.has(planId));
    s.world = { ...emptyWorld(), places: initialPlaces(directory) };
    s.items = [];
    s.floors = {};
    s.views = {};
    s.missionId = missionId;
    reconcile();
    persist();
    sync.newEpoch();
    for (const fn of resetListeners) {
      try { fn({ missionId, archive }); } catch (e) { log.error('flight store onReset listener failed', { err: e.message }); }
    }
  }

  const subscribe = (set) => (fn) => { set.add(fn); return () => set.delete(fn); };

  reconcile();
  return {
    world: () => s.world,
    get seq() { return sync.seq; },
    get epoch() { return sync.epoch; },
    get missionId() { return s.missionId; },
    items: (subjectId) => (subjectId === undefined ? [...s.items] : s.items.filter(it => subjectsOf(it).has(subjectId))),
    views: () => s.views,
    apply, undo, recheck, bind, view, staffingChanged, resetForMission,
    onChange: subscribe(listeners),
    onReset: subscribe(resetListeners),
    outbox: { list: outbox.list, add: outbox.add, remove: outbox.remove },
    planLinks: { get: planLinks.get, list: planLinks.list, set: planLinks.set, remove: planLinks.remove },
  };
}

module.exports = { createFlightStore };
