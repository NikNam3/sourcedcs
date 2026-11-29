// Which DCS mission is running: the mission identity, answered as `sim.mission` (DES-SSOT §6). Ported from
// crc-sync's mission-session.js (ADR 0086, 0108). Every change is one commit of the whole SimMission.
//
// DCS-gRPC gives no mission id, and a mission load comes on every connect, so neither "a load happened" nor
// "the content is the same" is enough on its own. The first load with no stored mission commits FIRST. After
// that a new mission (a roll, with a new id and the next seq) starts when:
//
//   MISSION_START    DCS said so. The same .miz restarted has the same fingerprint, and this is how it is told
//                    apart. The roll happens at the load that follows, with that load's fingerprint and theater.
//   MISSION_CHANGED  a load whose fingerprint differs from the stored one.
//   CLOCK_STEP_BACK  the sim clock stepped back by more than 5 min: the same .miz reloaded while the SOT did not
//                    see the mission_start. A pause steps back at most the clock's 12 s hold (ADR 0129).
//
// A reconnect, or an SOT restart onto the same running mission, keeps the mission: same fingerprint, and the
// clock carried on. A load within 2 min of a CLOCK_STEP_BACK roll, with a different fingerprint, is the same
// event: it adopts the roll's id with its own fingerprint and theater. So does a load onto a mission whose
// fingerprint was not known (a failed Eval).
//
// THE RESET (ADR 0108) says whether a roll is sure enough that the Board is cleared:
//   - MISSION_CHANGED and CLOCK_STEP_BACK: YES;
//   - MISSION_START with a different fingerprint, both known: YES;
//   - any other MISSION_START: PENDING. It becomes YES when the clock is seen more than 60 s behind the old
//     mission's high-water mark, or NO when 10 min of wall time pass. Either is one more commit with the same id.
// FIRST is NO. After an SOT restart a PENDING mission no longer knows the old high-water mark, so it can only
// become NO: that errs toward not clearing.
//
// The high-water mark (the highest sim-clock reading of the mission) is saved through saveLastAt, at most once a
// sim minute, with no event. A stale stored value only makes the step-back test more lenient.
//
// current() and startedWallAt() answer only a committed mission: a failed commit leaves the tracker where it was.
// Calls run one at a time, in the order they were made. Until init() has succeeded every other call does nothing,
// so a database that was unreachable at start-up can never make a stored mission look new; the caller retries
// init().

import type { MissionReason, MissionStore, SimMission } from './mission-store.ts';

export type { SimMission } from './mission-store.ts';

// [SOURCE-DEFINED] (ADR 0086): how far the clock may step back before it is a new mission.
const CLOCK_STEP_BACK_MS = 5 * 60_000;
// Engineering bound, not policy: how often the high-water mark is saved, in sim time.
const LAST_AT_PERSIST_MS = 60_000;
// [SOURCE-DEFINED] (ADR 0086): a load this soon after a clock-step roll adopts it.
const CLOCK_ROLL_ADOPT_MS = 2 * 60_000;
// [SOURCE-DEFINED] (ADR 0108): a PENDING reset is confirmed by the clock this far behind, within this wall time.
const CONFIRM_STEP_BACK_MS = 60_000;
const CONFIRM_WINDOW_MS = 10 * 60_000;

export type MissionTrackerDeps = {
  store: Pick<MissionStore, 'load' | 'saveLastAt'>;
  /** Commits the mission as topic sim.mission (recordChange; its apply calls store.save with both arguments). */
  commit: (m: SimMission, startedWallAt: string) => Promise<void>;
  /** The sim clock's Zulu ms, or null when it has none. */
  zuluNow: () => number | null;
  /** Epoch ms. */
  wallNow: () => number;
  newId: () => string;
};

export type MissionTracker = {
  /** Loads the stored mission. Rejects when the store does; may be called again until it succeeds. */
  init(): Promise<void>;
  noteMissionStart(): void;
  noteLoad(theater: string, fingerprint: string | null): Promise<void>;
  observeClock(): Promise<void>;
  current(): SimMission | null;
  /** When the current mission started, as an ISO string, or null before the first. */
  startedWallAt(): string | null;
};

type State = { mission: SimMission; startedWallMs: number; lastAt: number | null };
// A PENDING reset: the old mission's high-water mark (null when unknown) and when the roll happened.
type PendingReset = { lastAt: number | null; wallAt: number };

export function createMissionTracker({ store, commit, zuluNow, wallNow, newId }: MissionTrackerDeps): MissionTracker {
  let initialized = false;
  let state: State | null = null;
  let persistedLastAt: number | null = null;
  let pendingStart = false;
  let pendingReset: PendingReset | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function serial(fn: () => Promise<void> | void): Promise<void> {
    const run = queue.then(fn);
    queue = run.catch(() => undefined);
    return run;
  }

  // Commits next, and only then holds it.
  async function put(next: State): Promise<void> {
    await commit(next.mission, new Date(next.startedWallMs).toISOString());
    state = next;
  }

  function fresh(seq: number, reason: MissionReason, theater: string, fingerprint: string | null): SimMission {
    const reset = reason === 'FIRST' ? 'NO' : 'YES';
    return { id: newId(), seq, reason, theater, fingerprint, startedZuluMs: zuluNow(), reset };
  }

  async function roll(
    prev: State,
    reason: MissionReason,
    theater: string,
    fingerprint: string | null,
    lastAt: number | null,
  ) {
    const mission = fresh(prev.mission.seq + 1, reason, theater, fingerprint);
    const old = prev.mission.fingerprint;
    const pending = reason === 'MISSION_START' && (old === null || fingerprint === null || fingerprint === old);
    if (pending) mission.reset = 'PENDING';
    const wallAt = wallNow();
    await put({ mission, startedWallMs: wallAt, lastAt });
    pendingReset = pending ? { lastAt: prev.lastAt, wallAt } : null;
    persistedLastAt = null;
  }

  async function load(theater: string, fingerprint: string | null): Promise<void> {
    if (state === null) {
      await put({ mission: fresh(1, 'FIRST', theater, fingerprint), startedWallMs: wallNow(), lastAt: null });
      pendingStart = false;
      return;
    }
    const s = state;
    if (pendingStart) {
      await roll(s, 'MISSION_START', theater, fingerprint, null);
      pendingStart = false;
    } else if (fingerprint === null || fingerprint === s.mission.fingerprint) {
      // A reconnect or a restart onto the same mission.
    } else if (
      s.mission.fingerprint === null ||
      (s.mission.reason === 'CLOCK_STEP_BACK' && wallNow() - s.startedWallMs <= CLOCK_ROLL_ADOPT_MS)
    ) {
      await put({ ...s, mission: { ...s.mission, theater, fingerprint }, lastAt: null });
      persistedLastAt = null;
    } else {
      await roll(s, 'MISSION_CHANGED', theater, fingerprint, null);
    }
  }

  async function observe(): Promise<void> {
    // Between a mission_start and its load the clock may still belong to the mission before.
    if (state === null || pendingStart) return;
    const s = state;
    const now = zuluNow();
    const patch: Partial<SimMission> = {};
    if (pendingReset !== null) {
      const p = pendingReset;
      if (wallNow() - p.wallAt > CONFIRM_WINDOW_MS) patch.reset = 'NO';
      else if (now !== null && p.lastAt !== null && now < p.lastAt - CONFIRM_STEP_BACK_MS) patch.reset = 'YES';
    }
    // A mission opened before the clock had a reading: this is its first, so it is when the mission started.
    if (now !== null && s.mission.startedZuluMs === null) patch.startedZuluMs = now;
    if (Object.keys(patch).length > 0) {
      await put({ ...s, mission: { ...s.mission, ...patch } });
      if (patch.reset !== undefined) pendingReset = null;
    }
    if (now === null) return;
    const cur = state;
    if (cur.lastAt !== null && now < cur.lastAt - CLOCK_STEP_BACK_MS) {
      await roll(cur, 'CLOCK_STEP_BACK', cur.mission.theater, cur.mission.fingerprint, now);
      await saveLastAt(now);
      return;
    }
    if (cur.lastAt === null || now > cur.lastAt) {
      cur.lastAt = now;
      if (persistedLastAt === null || now - persistedLastAt >= LAST_AT_PERSIST_MS) await saveLastAt(now);
    }
  }

  async function saveLastAt(ms: number): Promise<void> {
    await store.saveLastAt(ms);
    persistedLastAt = ms;
  }

  return {
    init: () =>
      serial(async () => {
        if (initialized) return;
        const stored = await store.load();
        initialized = true;
        if (stored === null) return;
        const startedWallMs = Date.parse(stored.startedWallAt);
        state = { mission: stored.mission, startedWallMs, lastAt: stored.lastAtZuluMs };
        persistedLastAt = stored.lastAtZuluMs;
        pendingReset = stored.mission.reset === 'PENDING' ? { lastAt: null, wallAt: startedWallMs } : null;
      }),
    noteMissionStart() {
      void serial(() => {
        if (initialized) pendingStart = true;
      });
    },
    noteLoad: (theater, fingerprint) => serial(() => (initialized ? load(theater, fingerprint) : undefined)),
    observeClock: () => serial(() => (initialized ? observe() : undefined)),
    current: () => (state === null ? null : { ...state.mission }),
    startedWallAt: () => (state === null ? null : new Date(state.startedWallMs).toISOString()),
  };
}
