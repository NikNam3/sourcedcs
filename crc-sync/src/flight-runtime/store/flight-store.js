'use strict';

// The flight store (STATE-MODEL-PLAN-S2 Task 9; docs/wip/DES-STATE-MODEL.md §5.9, §7; S4-S7, P5, P6; questions.md
// Q27, Q33-Q35, Q39): the one holder of the flight world and the one path every source's input takes to the engine.
//   apply(input)      controller, world and pilot inputs alike: ctx `{ now: clock.now() (mission time, ADR 0079),
//                     nextId (ids.js, never given back), lookups: lookupsFor(world), world }`. An ok result replaces the
//                     world, keeps the item (retention.js), queues the plan statuses it raises in the outbox
//                     (status-moves.js), retires the ENDED records past their undo (retirement.js: to
//                     flight-ended.jsonl, never one this item touches; end review R3a I4), reconciles the beacon codes (codes.js), persists flight-world.json in one write
//                     (persist.js; skipped when unchanged; end review R3a M2), then appends the item to
//                     flight-history.jsonl (a kill between the two loses an audit line, never an id: mid-review R2 I1),
//                     advances the sync log and calls onChange once. A refusal changes nothing but the id counter.
//   undo(hat, sessionHats, subjectId)  the item undo-pick.js picks (S7) among those that count toward the subject's
//                     undo (retention.js undoCounts, mid-review R2 M5), NOT_UNDOABLE when none is left (a record retired
//                     first, R3a I4, has none)
//   recheck(subjectIds?)              the engine's steps 7-9 (every ACTIVE flight by default), item or null
//   bind / view       bindings (S5, bind-change.js) and Facility view marks (views.js), written without an item, persisted
//                     (after the same retirement as apply); views()
//                     answers the marks `{ [facilityId]: { [flightId]: marks } }` (read only)
//   staffingChanged() the H189 revert under the H190 grace (release-revert.js); the sign-on path (Task 14) and the
//                     1 Hz tick (Task 10) call it, so it is idempotent and cheap
//   resetForMission(missionId)  S6: every ACTIVE flight ended MISSION_RESET, one world item each in id order, so its
//                     open plan closes and the outbox (kept across the reset) sends it (end review R3a C1); the world
//                     persisted, the session closed (archive.js: its archive with the retired records, its history and
//                     ended files moved beside it, mid-review R2 M10), then a world of initial places, items, floors and
//                     views cleared, the plan links cleared but those an unsent outbox entry names (Q39), `missionId`
//                     set, persisted, one sync epoch
//   outbox, planLinks the plan loop's tables (tables.js; P6, Q39)
// Files (state-paths.js, env overrides): CRCSYNC_FLIGHT_WORLD_PATH (state/flight-world.json), CRCSYNC_FLIGHT_HISTORY_PATH
// (state/flight-history.jsonl, the current session only), CRCSYNC_FLIGHT_ARCHIVE_DIR (state/flight-archive/: each ended
// session's archive, history and ended file), and flight-ended.jsonl beside the world file (ended-log.js). A world file
// or an ended log it cannot read stops
// start-up (persist.js FlightFileError). A failed write is logged with its file and the store goes on (memory is the
// truth until the next write succeeds). The id counter starts at the larger of the world file's `ids.next` and one
// above the highest id the history file names (S4; mid-review R2 I1: the world write may not have landed).

const { apply: engineApply, recheck: engineRecheck } = require('../../flight/engine/apply.js');
const { undo: engineUndo } = require('../../flight/engine/undo.js');
const { emptyWorld } = require('../../flight/engine/world.js');
const { hatProblem } = require('../../flight/authority.js');
const { refuse, isRefusal } = require('../../flight/refusal.js');
const { compareIds } = require('../../flight/requests.js');
const { partyLinks } = require('../../flight/visibility.js');
const { nextBindings } = require('./bind-change.js');
const { SyncLog } = require('../../efsp/sync/sync-log.js');
const { readWorldFile, bodyOf, writeWorldFile } = require('./persist.js');
const { pathsOf, checkDeps, highestLogged } = require('./store-setup.js');
const { createHistoryLog } = require('./history-log.js');
const { createIds } = require('./ids.js');
const { initialPlaces } = require('./places.js');
const { marksProblem, dismissProblem, withMarks, undismissNewParties, pruneViews } = require('./views.js');
const { pickUndo } = require('./undo-pick.js');
const { subjectsOf, retain, undoCounts } = require('./retention.js');
const { indexBySubject } = require('./item-index.js');
const { graceOver, createReverter } = require('./release-revert.js');
const { closeSession } = require('./archive.js');
const { reconcileCodes } = require('./codes.js');
const { createOutbox, createPlanLinks } = require('./tables.js');
const { statusMovesOf } = require('./status-moves.js');
const { createEndedLog } = require('./ended-log.js');
const { createRetirement } = require('./retirement.js');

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
  const ended = createEndedLog(paths.ended);
  const retirement = createRetirement({ ended, wallClock, log, startedWall });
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
  let bySubject = indexBySubject(s.items);   // R3a M1: rebuilt by keepItems, read by items(subjectId)

  /** The kept items and floors become these (retention.js), and the subject index follows. */
  function keepItems({ items, floors }) {
    s.items = items;
    s.floors = floors;
    bySubject = indexBySubject(items);
  }

  /** The world without its records past their undo (retirement.js, R3a I4), the items and views after it. */
  function settleWorld(world) {
    s.world = world;
    keepItems(retain(s.items, s.world, s.floors));
    s.views = pruneViews(s.views, s.world);
  }

  /** R3a I4: the ENDED records whose end can no longer be undone leave for flight-ended.jsonl; true when any left. */
  function retireEnded(keep = new Set()) {
    const next = retirement.retire(s.world, (id) => bySubject.get(id) ?? [], keep, s.missionId);
    if (next) settleWorld(next);
    return next !== null;
  }
  settleWorld(retirement.restore(s.world));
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
    keepItems(retain([...s.items, out.item], s.world, s.floors));
    for (const e of statusMovesOf(out.item, wallClock.now())) outbox.addUnsaved(e);   // R3a M2: in the item's write
    retirement.noteEnds(out.item);
    retireEnded(subjectsOf(out.item));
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

  const reverter = createReverter({ apply: (input) => apply(input), log });

  const answer = (out) => (isRefusal(out) ? { ok: false, refusal: out } : { ok: true, item: commit(out) });

  function apply(input) {
    return answer(engineApply(s.world, input, ctxOf(s.world)));
  }

  function undo(hat, sessionHats, subjectId) {
    if (retireEnded()) persist();   // an end past its window is NOT_UNDOABLE (R3a I4)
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
    retireEnded();
    persist();
    sync.advance();
    emit({ items: [], bindings: [], views: [], ...change });
  }

  function bind(flightId, bindings) {
    const fl = own(s.world.flights, flightId);
    const next = fl ? nextBindings(fl, bindings) : null;
    if (!next) return false;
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
    return graceOver(wallClock.now(), startedWall, signOnGraceMs) ? reverter.run(s.world, () => lookupsOf(s.world)) : [];
  }

  /** R3a C1: every ACTIVE flight ends MISSION_RESET (engine/end.js: its open plan closes, the outbox queues it). */
  function endSession() {
    for (const subjectId of activeIds(s.world).sort(compareIds)) {
      if (s.world.flights[subjectId].life.state !== 'ACTIVE') continue;   // an earlier end's relation step ended it
      const out = apply({ source: 'world', end: { subjectId, reason: 'MISSION_RESET' } });
      if (!out.ok) log.warn('mission reset: flight not ended', { flightId: subjectId, refusal: out.refusal.refusal, detail: out.refusal.detail });
    }
  }

  function resetForMission(missionId) {
    if (missionId !== null && !(typeof missionId === 'string' && missionId)) throw new Error('resetForMission: a mission id is text or null');
    endSession();
    const saved = persist();   // the ended session's ids on disk before its history leaves (archive.js)
    const archive = closeSession({ dir: paths.archiveDir, missionId: s.missionId, world: s.world, history, ended, rotate: saved, log });
    retirement.clear();
    const pending = new Set(outbox.stored().map(e => e.planId).filter(id => typeof id === 'string'));
    planLinks.keepOnly(planId => pending.has(planId));
    s.world = { ...emptyWorld(), places: initialPlaces(directory) };
    keepItems({ items: [], floors: {} });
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
    items: (subjectId) => (subjectId === undefined ? [...s.items] : [...(bySubject.get(subjectId) ?? [])]),
    views: () => s.views,
    apply, undo, recheck, bind, view, staffingChanged, resetForMission,
    onChange: subscribe(listeners),
    onReset: subscribe(resetListeners),
    outbox: { list: outbox.list, add: outbox.add, remove: outbox.remove },
    planLinks: { get: planLinks.get, list: planLinks.list, set: planLinks.set, remove: planLinks.remove },
  };
}

module.exports = { createFlightStore };
