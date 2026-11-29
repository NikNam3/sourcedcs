'use strict';

// The one clock EFSP tells time by (docs/adr/0079): the DCS mission's own
// clock, in Zulu, as epoch milliseconds.
//
// The wall clock is the wrong answer for anything a controller reads as a time
// of day. A mission set at 0240Z and flown at 1900Z real time has every void
// deadline, release time, vul window and Strip clock five hours off if they
// are measured against Date.now() — and a controller cannot see that anything
// is wrong, because each number on its own looks plausible.
//
// crc-sync no longer reads DCS time itself. The SOT owns it (docs/wip/DES-SSOT.md
// §6): its `sim.time` answer is already Zulu, already says whether the mission
// is paused (ADR 0129), and names the theater. sim/sim-time-poll.js reads it
// every 5 s and hands each answer to apply(). Between answers a RUNNING clock
// advances on the monotonic clock from the last one; every answer resyncs, so
// time acceleration shows as a step forward.
//
// `source` says which answer `now()` is giving:
//   MISSION       a fresh OK RUNNING answer, advancing in real time
//   MISSION_HELD  a fresh OK PAUSED answer: its time, not advancing
//   WALL          no usable answer: the wall clock. `reason` says why — the
//                 SOT's NONE reason (NO_DCS, NO_SAMPLE, UNKNOWN_THEATER),
//                 NOT_CONFIGURED (crc-sync has no SOT to ask) or UNREACHABLE
//                 (the SOT has not answered for longer than staleMs)
// While the SOT cannot be reached, sot-client hands back its last OK answer
// marked `old`. Within staleMs of the last fresh answer that changes nothing:
// the clock runs on as it was. Past staleMs it is WALL.
// Callers never branch on it; it exists so a fallback is visible, on the
// topbar clock and in every Mutation-log record.

const DEFAULT_STALE_MS = 30000; // ADR 0129: six missed polls — rides out a SOT restart, not a lost one

/** For stores built outside the composition root (unit-test fixtures) — the same answer MissionClock gives before its first sample. */
const WALL_CLOCK = Object.freeze({ now: () => Date.now(), source: 'WALL' });

class MissionClock {
  /**
   * @param {object} [deps]
   * @param {() => number} [deps.monoNow] monotonic ms (injectable for tests)
   * @param {() => number} [deps.wallNow] epoch ms (injectable for tests)
   * @param {number} [deps.staleMs]       an `old` answer this long after the last fresh one means the SOT is gone
   */
  constructor({ monoNow = () => performance.now(), wallNow = () => Date.now(), staleMs = DEFAULT_STALE_MS } = {}) {
    this._monoNow = monoNow;
    this._wallNow = wallNow;
    this._staleMs = staleMs;
    this._source = 'WALL';
    this._reason = null;
    this._zuluMs = null;    // the last fresh OK answer's zuluMs
    this._appliedAt = null; // monoNow() when it was applied
    this._theater = null;   // the last OK answer's theater
  }

  /**
   * One `sot.get('sim', 'time')` answer, or null when there is no SOT to ask.
   * @param {{state:'OK', value:{zuluMs:number, theater:string, state:'RUNNING'|'PAUSED'}, old?:true}|{state:'NONE', reason:string}|null} known
   */
  apply(known) {
    if (known === null || known === undefined) return this._wall('NOT_CONFIGURED');
    if (known.state === 'NONE') return this._wall(known.reason);
    if (known.old) {
      const fresh = this._appliedAt !== null && this._monoNow() - this._appliedAt <= this._staleMs;
      if (!fresh) this._wall('UNREACHABLE');
      return undefined;
    }
    const v = known.value || {};
    if (!Number.isFinite(v.zuluMs) || (v.state !== 'RUNNING' && v.state !== 'PAUSED')) return this._wall('BAD_RESPONSE');
    this._zuluMs = v.zuluMs;
    this._appliedAt = this._monoNow();
    this._theater = typeof v.theater === 'string' ? v.theater : null;
    this._source = v.state === 'PAUSED' ? 'MISSION_HELD' : 'MISSION';
    this._reason = null;
    return undefined;
  }

  _wall(reason) {
    this._source = 'WALL';
    this._reason = reason || null;
  }

  /** 'MISSION', 'MISSION_HELD' or 'WALL' — see the module comment. */
  get source() { return this._source; }

  /** Why the clock is WALL (an UPPER_SNAKE code), or null. */
  get reason() { return this._source === 'WALL' ? this._reason : null; }

  /** The theater of the last OK answer, or null. */
  get theater() { return this._theater; }

  /** In-game Zulu, epoch ms. */
  now() {
    if (this._source === 'WALL') return this._wallNow();
    if (this._source === 'MISSION_HELD') return this._zuluMs;
    // Whole milliseconds, as Date.now() gives: the monotonic clock has fractions.
    return Math.round(this._zuluMs + (this._monoNow() - this._appliedAt));
  }
}

module.exports = { MissionClock, WALL_CLOCK, DEFAULT_STALE_MS };
