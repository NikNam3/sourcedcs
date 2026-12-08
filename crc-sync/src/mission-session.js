'use strict';

// Which DCS mission are we in? (docs/adr/0086, 0108, 0167)
//
// Three decisions hang on "a new mission": the active runway is derived from
// the mission wind once per mission (H22), a metrics session is one mission to
// the next (H32), and finished flights are archived at mission change (H36).
// This module is the one answer all three read.
//
// The SOT decides it now (its `sim.mission`, docs/wip/DES-SSOT.md): the rules
// of ADR 0086 (MISSION_START, MISSION_CHANGED, CLOCK_STEP_BACK) and of the
// mission reset (ADR 0108: when a roll is sure enough to clear the Board) run
// there. crc-sync only follows the answers (sim/mission-follower.js calls
// apply()) and keeps its own session number, so the Board, the metrics and the
// archive keep the numbers they already carry.
//
// apply(known):
//   - an old answer, NONE or null: nothing. The SOT being away is no mission change.
//   - the mission id it already follows: nothing, unless the value now says
//     reset YES and this session's reset has not run (PENDING, then YES).
//   - no id followed yet (first boot, or a version-1 file), or FIRST with the
//     same fingerprint (the SOT lost its database mid-mission): adopt the id,
//     no roll, no reset.
//   - any other id: a new session (seq + 1), then the reset if the value says YES.
// Every fresh OK answer then calls onSettled (the collab overlay's restore gate).
//
// Persisted under state/ (docs/adr/0048), so a restart knows what it was in and
// whether that mission's reset already ran.

const fs = require('fs');
const { statePaths, ensureDirFor } = require('./state-paths');
const { WALL_CLOCK } = require('./mission-clock');
const log = require('./log').logger('mission-session');

const FILE_NAME = 'mission-session.json';
const VERSION = 2;
const REASONS = Object.freeze(['FIRST', 'MISSION_START', 'MISSION_CHANGED', 'CLOCK_STEP_BACK']);

/**
 * A fingerprint of the loaded mission (hoisted from L1's missionKeyOf): FNV-1a
 * over the theater and the waypoint and drawing names. The airspace editor's
 * drawing references carry it (crc-desktop keeps a parity copy).
 */
function missionFingerprint(missionData) {
  if (!missionData) return null;
  const names = (list) => (list || []).map(x => (x && (x.name || x.id)) || '').join('|');
  const text = `${missionData.theatre || ''}#${names(missionData.waypoints)}#${names(missionData.drawings)}`;
  // FNV-1a, 32 bit — small, dependency-free, and only ever compared for equality.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${missionData.theatre || '?'}:${h.toString(16)}`;
}

const str = (v) => (typeof v === 'string' ? v : null);
const num = (v) => (Number.isFinite(v) ? v : null);

class MissionSession {
  /**
   * @param {object} [deps]
   * @param {string|null} [deps.path] the state file; null keeps it in memory only
   *   (unit tests, the soak). Default: state/mission-session.json, or CRCSYNC_MISSION_SESSION_PATH.
   * @param {object} [deps.env]
   * @param {() => number} [deps.wallNow] when a session started, on the wall clock
   */
  constructor({ path: filePath, env = process.env, wallNow = WALL_CLOCK.now } = {}) {
    this._paths = filePath === null ? null : statePaths(FILE_NAME, filePath || env.CRCSYNC_MISSION_SESSION_PATH, env);
    this._wallNow = wallNow;
    this._listeners = new Set();
    this._resetListeners = new Set();
    this._settledListeners = new Set();
    this._loaded = false;
    this._state = this._load() || {
      seq: 1, sotMissionId: null, resetApplied: true, reason: 'FIRST', theatre: null, fingerprint: null,
      startedAt: null, startedWallAt: this._wallNow(),
    };
    if (!this._loaded) this._persist();
  }

  // ── reading ──

  /** The current session: { seq, fingerprint, theatre, reason, startedAt, startedWallAt }. */
  current() {
    const s = this._state;
    return { seq: s.seq, fingerprint: s.fingerprint, theatre: s.theatre, reason: s.reason, startedAt: s.startedAt, startedWallAt: s.startedWallAt };
  }

  currentSeq() { return this._state.seq; }

  /** `fn(session, previous)` after every new session (H36's archiver, the collab overlay). Returns an unsubscribe. */
  onNewSession(fn) { return add(this._listeners, fn); }

  /** `fn(session, previous)` when the SOT says the mission's reset is due (ADR 0108). After onNewSession's listeners. */
  onMissionReset(fn) { return add(this._resetListeners, fn); }

  /** The SOT's id of the mission this session is in (sim.mission's `id`), null before the SOT named one. */
  missionId() { return this._state.sotMissionId; }

  /** `fn(session)` after every fresh OK answer, rolled or not. */
  onSettled(fn) { return add(this._settledListeners, fn); }

  // ── the one input ──

  /** One `sim.mission` answer from the SOT (Known<SimMission>, or null without a SOT). */
  apply(known) {
    if (!known || known.old || known.state !== 'OK' || !known.value || typeof known.value.id !== 'string') return;
    const v = known.value;
    const s = this._state;
    if (v.id === s.sotMissionId) {
      if (this._takeValue(v)) this._persist();
      if (v.reset === 'YES' && !s.resetApplied) {
        s.resetApplied = true;
        this._persist();
        this._fireReset(this.current(), { ...this.current(), seq: s.seq - 1 });
      }
    } else if (s.sotMissionId === null || (v.reason === 'FIRST' && v.fingerprint !== null && v.fingerprint === s.fingerprint)) {
      // The id this session is already in, newly named: nothing rolls and nothing is cleared.
      s.sotMissionId = v.id;
      s.resetApplied = true;
      this._takeValue(v);
      this._persist();
      log.info('session adopts the SOT mission', { seq: s.seq, mission: v.id, reason: v.reason });
    } else {
      this._roll(v);
    }
    this._fire(this._settledListeners, 'onSettled', this.current());
  }

  // ── internals ──

  /** The value's reason, theater, fingerprint and start time into the session. Returns true when any changed. */
  _takeValue(v) {
    const s = this._state;
    const next = {
      reason: REASONS.includes(v.reason) ? v.reason : s.reason,
      theatre: str(v.theater), fingerprint: str(v.fingerprint), startedAt: num(v.startedZuluMs),
    };
    const changed = Object.keys(next).some(k => next[k] !== s[k]);
    Object.assign(s, next);
    return changed;
  }

  _roll(v) {
    const previous = this.current();
    this._state = { ...this._state, seq: previous.seq + 1, sotMissionId: v.id, resetApplied: v.reset === 'YES', startedWallAt: this._wallNow() };
    this._takeValue(v);
    this._persist();
    const session = this.current();
    log.info('session', { seq: session.seq, reason: session.reason, theater: session.theatre || 'unknown', mission: v.id, reset: v.reset });
    this._fire(this._listeners, 'onNewSession', session, previous);
    if (v.reset === 'YES') this._fireReset(session, previous);
  }

  _fireReset(session, previous) {
    log.info('mission reset', { seq: session.seq, reason: session.reason });
    this._fire(this._resetListeners, 'onMissionReset', session, previous);
  }

  _fire(listeners, name, ...args) {
    for (const fn of listeners) {
      try { fn(...args); } catch (e) { log.warn(`${name} listener failed`, { error: e.message }); }
    }
  }

  _load() {
    if (!this._paths) return null;
    let raw;
    try {
      raw = fs.readFileSync(this._paths.read, 'utf8');
    } catch {
      return null; // first run
    }
    try {
      const d = JSON.parse(raw);
      if (!d || !Number.isSafeInteger(d.seq) || d.seq < 1) throw new Error('no session number');
      this._loaded = true;
      // A version-1 file (before the SOT) has no mission id: the first answer is adopted into its seq.
      return {
        seq: d.seq,
        sotMissionId: d.version === VERSION ? str(d.sotMissionId) : null,
        resetApplied: d.version === VERSION ? d.resetApplied !== false : true,
        reason: REASONS.includes(d.reason) ? d.reason : 'FIRST',
        theatre: str(d.theatre),
        fingerprint: str(d.fingerprint),
        startedAt: num(d.startedAt),
        startedWallAt: num(d.startedWallAt),
      };
    } catch (e) {
      // Kept for inspection rather than overwritten.
      const aside = `${this._paths.read}.corrupt-${this._wallNow()}`;
      try { fs.renameSync(this._paths.read, aside); } catch { /* nothing more to do */ }
      log.warn('state file was unreadable — moved aside, starting a new session', { file: this._paths.read, error: e.message, movedTo: aside });
      return null;
    }
  }

  _persist() {
    if (!this._paths) return;
    try {
      ensureDirFor(this._paths.write);
      const tmp = `${this._paths.write}.tmp`;
      const s = this._state;
      fs.writeFileSync(tmp, JSON.stringify({
        version: VERSION, seq: s.seq, sotMissionId: s.sotMissionId, resetApplied: s.resetApplied, reason: s.reason,
        theatre: s.theatre, fingerprint: s.fingerprint, startedAt: s.startedAt, startedWallAt: s.startedWallAt,
      }));
      fs.renameSync(tmp, this._paths.write);
    } catch (e) {
      log.warn('failed to persist', { error: e.message });
    }
  }
}

function add(set, fn) {
  set.add(fn);
  return () => set.delete(fn);
}

module.exports = { MissionSession, missionFingerprint };
