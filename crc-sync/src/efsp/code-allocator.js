'use strict';

// Beacon/squawk (Mode 3/A) code allocation for the EFSP. Per the
// phase-1 design decision ("crc-sync mints, EFSP consumes"), this is new,
// server-authoritative capability: the EFSP panel only displays, lets a
// controller override, and applies the doctrine below — it never mints.
//
// Doctrine implemented here, from EFSPImplementationGuide.md §3.10.2/§3.10.4:
//   - reserved codes are hard validation errors, never assignable (rule 4)
//   - duplicates raise a warning, never a hard block — defect D23 (rule 7) —
//     except a code a controller types that another flight holds: CODE_IN_USE
//     (V26-PLAN-1 Task 2b, human 2026-12-03)
//   - 7777 is never offered as an assignment (rule 5) — a controller can
//     only ever *observe* it, never mint or override to it; it's in
//     RESERVED_CODES so both allocate() and validateAssignment() refuse it
//   - 4000 MUST be a first-class assignable (rule 6) but is never auto-minted,
//     so ordinary departures don't silently consume it — it stays available
//     for a deliberate override
//   - auto-minting draws at random from the US-assignable discrete codes only
//     (isAutoAssignable): never a US special code (us-special-codes.js, which
//     covers 4000 and every reserved code), never the synthetic block
//   - the "monitor set" (1200,1202,1203,1255,1277, and 4000 in restricted/
//     warning/VR context) is recognisable on sight (isMonitorSet), not an
//     allocation concern — display-layer doctrine, exposed here for reuse
//
// [SOURCE-DEFINED] (docs/adr/0059) — the synthetic block (config/sensor-specs.json, 6000–6777 as shipped) is crc-sync's, not
// doctrine: the codes crc-sync gives AI aircraft, which have no SRS transponder.
// Never allocated, and never taken from an ATO. A CONTROLLER may enter one
// (docs/adr/0142): there is no callsign correlation (H165), so reading an AI
// aircraft's code off the scope and typing it into the Strip is how an AI flight
// correlates. The guide has no such block.

const { WALL_CLOCK } = require('../mission-clock');
const { isUsSpecialCode, isSharedCode } = require('./us-special-codes');

const RESERVED_CODES = new Set(['0000', '7500', '7600', '7700', '7400', '7777']);
const MONITOR_SET     = new Set(['1200', '1202', '1203', '1255', '1277']);
// A released code waits this long before it is drawn again while any other code is free (V26-PLAN-1 Task 2): the
// aircraft that had it may still squawk it on the ramp or in the pattern.
const RECENT_RELEASE_MS = 60 * 60 * 1000;

// Mode 3/A codes are 4 octal digits (0-7 each).
function isValidCodeFormat(code) {
  return typeof code === 'string' && /^[0-7]{4}$/.test(code);
}

function isReserved(code) { return RESERVED_CODES.has(code); }

// 4000 counts as "monitor set" only in restricted/warning/VR-route context,
// which this module has no visibility into (that's a facility/airspace
// concern) — callers that know the context should OR this in themselves;
// this checks the unconditional part of the set only.
function isMonitorSet(code) { return MONITOR_SET.has(code); }

// The block's range is data (sensor-specs.json, DATA-3). It is loaded on first use, not at require time, so the pure
// ATO parser that imports this file still reads no config when it loads. A block that swallows a reserved code is a
// start-up error: transponder.js loads it eagerly, and the server requires that.
let _block = null;
function syntheticBlock() {
  if (_block) return _block;
  const b = require('../synthetic-block').syntheticBlock();
  for (const c of RESERVED_CODES) {
    const n = parseInt(c, 8);
    if (n >= b.SYNTHETIC_BLOCK_START && n < b.SYNTHETIC_BLOCK_START + b.SYNTHETIC_BLOCK_SIZE) {
      throw new Error(`[sensor-specs] "transponder.syntheticBlock" (${b.SYNTHETIC_BLOCK_LABEL}) contains the reserved code ${c}`);
    }
  }
  _block = b;
  return b;
}

/** A code from the block crc-sync reserves for AI transponders. */
function isSynthetic(code) {
  if (!isValidCodeFormat(code)) return false;
  const n = parseInt(code, 8);
  const { SYNTHETIC_BLOCK_START, SYNTHETIC_BLOCK_SIZE } = syntheticBlock();
  return n >= SYNTHETIC_BLOCK_START && n < SYNTHETIC_BLOCK_START + SYNTHETIC_BLOCK_SIZE;
}

/** A code the allocator may mint: a valid discrete code, no US special code, not in the synthetic block. */
function isAutoAssignable(code) {
  return isValidCodeFormat(code) && !isUsSpecialCode(code) && !isSynthetic(code);
}

// Every auto-assignable code, in order; built on first use (the synthetic block is data, read lazily).
let _assignable = null;
function assignableCodes() {
  if (!_assignable) _assignable = Array.from({ length: 0o10000 }, (_, n) => n.toString(8).padStart(4, '0')).filter(isAutoAssignable);
  return _assignable;
}

class CodeAllocator {
  /** @param {{clock?:{now:()=>number}}} [deps] the wall clock that times a release (createEfsp injects its wallClock) */
  constructor({ clock = WALL_CLOCK } = {}) {
    this._clock = clock;
    this._allocated = new Map(); // code -> flightDataId — one pool shared by every Facility (docs/adr/0013)
    // [{code, at}] oldest first: codes released in the last RECENT_RELEASE_MS (wall ms), persisted beside the
    // allocated codes (flight-data-store.js snapshot). It replaced ADR 0081's rotating cursor.
    this._recent = [];
  }

  get recentlyReleased() { return this._recent.map((e) => ({ ...e })); }
  restoreRecentlyReleased(list) {
    this._recent = (Array.isArray(list) ? list : [])
      .filter((e) => e && isValidCodeFormat(e.code) && Number.isFinite(e.at))
      .map((e) => ({ code: e.code, at: e.at }))
      .sort((x, y) => x.at - y.at);
  }

  _prune(now) {
    this._recent = this._recent.filter((e) => now - e.at < RECENT_RELEASE_MS);
  }

  /**
   * Mints a discrete code for a flight data: a uniform draw (`random`, [0, 1)) over the free auto-assignable codes
   * not released in the last 60 min; when only recently released ones are free, the one released longest ago; with
   * none free, null. Replaces ADR 0081's rotating cursor (see the note at the end of that ADR): a released code
   * still stays out of circulation while the aircraft may be squawking it, and no two flights get it at once.
   * @returns {string|null} the code, now held by `flightDataId`
   */
  allocate(flightDataId, { random = Math.random, now = this._clock.now() } = {}) {
    this._prune(now);
    const recent = new Set(this._recent.map((e) => e.code));
    const fresh = assignableCodes().filter((c) => !this._allocated.has(c) && !recent.has(c));
    let code = null;
    if (fresh.length) code = fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))];
    else code = (this._recent.find((e) => !this._allocated.has(e.code) && isAutoAssignable(e.code)) || {}).code || null;
    if (code === null) return null;
    this._allocated.set(code, flightDataId);
    this._recent = this._recent.filter((e) => e.code !== code);
    return code;
  }

  /** Frees a code; it is drawn again only after 60 min, unless no other code is free. `now` is wall ms. */
  release(code, now = this._clock.now()) {
    if (!code || !this._allocated.has(code)) return;
    this._allocated.delete(code);
    this._recent = this._recent.filter((e) => e.code !== code);
    this._recent.push({ code, at: now });
    this._prune(now);
  }

  /**
   * Validates a controller-entered override for Block 5 (§3.10.2):
   *   - malformed or reserved → hard VALIDATION_ERROR, never assignable
   *   - in the synthetic block → accepted only when a controller typed it
   *     (`controllerEntered`, docs/adr/0142): an AI aircraft's code read off
   *     the scope. Any other source (an ATO's Mode 3) is refused.
   *   - already allocated to a *different* flight data:
   *       - typed by a controller (`controllerEntered`) → CODE_IN_USE, the
   *         detail naming the flight that holds it (`callsignOf`; V26-PLAN-1
   *         Task 2b, human 2026-12-03), unless it is a shared code
   *         (us-special-codes.js isSharedCode: xx00, 1200, 1202, 1255, 1277,
   *         4000), which many aircraft squawk at once and nobody holds
   *       - any other source (the ATO's Mode 3) → accepted, but flagged as
   *         DUPLICATE_IGNORED_WARNING (defect D23: the system paths that share a
   *         code on purpose, ADR 0023 and 0099, keep sharing)
   */
  validateAssignment(code, flightDataId, { controllerEntered = false, callsignOf = (id) => id } = {}) {
    if (!isValidCodeFormat(code)) return { ok: false, reason: 'VALIDATION_ERROR' };
    if (isReserved(code))         return { ok: false, reason: 'VALIDATION_ERROR' };
    if (isSynthetic(code) && !controllerEntered) return { ok: false, reason: 'VALIDATION_ERROR', detail: `reserved for AI aircraft (crc-sync's synthetic block ${syntheticBlock().SYNTHETIC_BLOCK_LABEL})` };
    const holder = this._allocated.get(code);
    if (holder && holder !== flightDataId) {
      if (controllerEntered && !isSharedCode(code)) return { ok: false, reason: 'CODE_IN_USE', detail: callsignOf(holder) };
      return { ok: true, warning: 'DUPLICATE_IGNORED_WARNING' };
    }
    return { ok: true };
  }

  /**
   * Records a controller override as the new holder of `newCode`, after
   * validateAssignment() has already approved it. Releases the flight data's prior
   * discrete code first, if it held a different one — the flight data holds at most
   * one code at a time.
   */
  reassign(flightDataId, newCode, previousCode) {
    if (previousCode && previousCode !== newCode) this.release(previousCode);
    this._allocated.set(newCode, flightDataId);
  }

  isAllocated(code) { return this._allocated.has(code); }
  holderOf(code) { return this._allocated.get(code) || null; }

  // ── Persistence (durable per ADR 0002 — ties to flight-data-store.js's snapshot) ──
  snapshot() { return [...this._allocated.entries()]; }
  restore(entries) { this._allocated = new Map(entries || []); }
}

module.exports = {
  CodeAllocator, isReserved, isMonitorSet, isValidCodeFormat, isSynthetic, isAutoAssignable,
  RESERVED_CODES, RECENT_RELEASE_MS, syntheticBlock,
};
