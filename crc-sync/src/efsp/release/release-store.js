'use strict';

// Departure releases on request (docs/adr/0174, DES-RELEASE-2 §3.2, §3.4): the per-runway switch and the requests.
//
// One instance for the whole server, keyed by what the records are about: a switch by `<ICAO>/<end>` (`LTAG/23`), a
// request by its flight's flightDataId (a flight has one release at a time, wherever its Strips are). AUTO, the
// standing release, is the default and is not stored: only an ON_REQ end is. A request holds a snapshot of the flight
// (ACID, type, runway, stereo, altitudes) taken when it was opened, so departure's card needs no read of another
// Facility's flight data.
//
// The store keeps records; it decides nothing. Who may request, answer or set a switch, and what an answer writes, is
// release/apply.js's and release/ops/*.js's; whether a flight is released is release/release-gate.js's.
//
// Persisted (the Board snapshot's `releases`) and cleared at a mission reset (docs/adr/0108): the switches go back to
// AUTO with the mission.

const { WALL_CLOCK } = require('../../mission-clock');
const { SyncedStore } = require('../synced-store');
const { MODES } = require('./release-gate');
const log = require('../../log').logger('efsp:release-store');

const REQUEST_STATES = Object.freeze(['OPEN', 'HOLD', 'RELEASED', 'RELEASE_TIME']);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const modeKey = (icao, end) => `${icao}/${end}`;

class ReleaseStore extends SyncedStore {
  /** @param {{clock?:{now:()=>number}, mutationLog?:object|null, flightDataExists?:(id:string)=>boolean}} [deps] */
  constructor({ clock = WALL_CLOCK, mutationLog = null, flightDataExists = () => true } = {}) {
    super({ clock, mutationLog });
    this._flightDataExists = flightDataExists;
    this._modes = new Map();    // '<ICAO>/<end>' -> 'ON_REQ' (AUTO is absent)
    this._requests = new Map(); // flightDataId -> request record
    this._closedRevs = new Map(); // flightDataId -> the rev a closed request had (open() goes on from it)
    this._changed = new Set();  // flightDataIds changed since the last drain
    this._modesMoved = false;
  }

  // ── the switch (§3.2) ──────────────────────────────────────────────────

  /** @returns {'AUTO'|'ON_REQ'} */
  modeOf(icao, end) { return this._modes.get(modeKey(icao, end)) || 'AUTO'; }

  /** @returns {Record<string, 'AUTO'|'ON_REQ'>} every end of `ends`, in their order */
  modesOf(icao, ends) { return Object.fromEntries((ends || []).map(end => [end, this.modeOf(icao, end)])); }

  /** @returns {boolean} whether the switch moved */
  setMode(icao, end, mode) {
    if (!MODES.includes(mode)) throw new Error(`release-store: unknown mode ${JSON.stringify(mode)}`);
    if (this.modeOf(icao, end) === mode) return false;
    if (mode === 'AUTO') this._modes.delete(modeKey(icao, end));
    else this._modes.set(modeKey(icao, end), mode);
    this._modesMoved = true;
    this._sync.advance();
    return true;
  }

  // ── the requests (§3.4) ────────────────────────────────────────────────

  get(flightDataId) { return clone(this._requests.get(flightDataId)) || null; }

  /** Every request, oldest first. */
  getAll() { return [...this._requests.values()].sort((a, b) => a.requestedAt - b.requestedAt || (a.flightDataId < b.flightDataId ? -1 : 1)).map(clone); }

  /**
   * Opens a request, or re-opens the flight's one (a new ask after a void or a withdrawn release): OPEN, no answer.
   * @param {{flightDataId, stripId, facilityId, requestedBy, auto, airportIcao, runwayEnd, releasePositions, flight}} rec
   * @returns {object} the record
   */
  open(rec) {
    const old = this._requests.get(rec.flightDataId);
    const record = {
      flightDataId: rec.flightDataId, rev: old ? old.rev : (this._closedRevs.get(rec.flightDataId) || 0), stripId: rec.stripId, facilityId: rec.facilityId,
      requestedBy: clone(rec.requestedBy), requestedAt: this._clock.now(), auto: !!rec.auto,
      airportIcao: rec.airportIcao, runwayEnd: rec.runwayEnd ?? null, releasePositions: clone(rec.releasePositions),
      flight: clone(rec.flight), state: 'OPEN', answer: null, revoked: !!(old && old.revoked),
    };
    this._requests.set(rec.flightDataId, record);
    this._bump(record);
    this._changed.add(rec.flightDataId);
    return clone(record);
  }

  /**
   * The answer on a request: its state (HOLD, RELEASED, RELEASE_TIME) and what departure said.
   * @returns {object|null} the record, null when there is none
   */
  answer(flightDataId, { state, answer, revoked }) {
    const record = this._requests.get(flightDataId);
    if (!record) return null;
    if (!REQUEST_STATES.includes(state) || state === 'OPEN') throw new Error(`release-store: an answer cannot be ${JSON.stringify(state)}`);
    record.state = state;
    record.answer = clone(answer);
    if (revoked !== undefined) record.revoked = !!revoked;
    this._bump(record);
    this._changed.add(flightDataId);
    return clone(record);
  }

  /** @returns {boolean} whether the flag moved */
  markRevoked(flightDataId, revoked) {
    const record = this._requests.get(flightDataId);
    if (!record || record.revoked === !!revoked) return false;
    record.revoked = !!revoked;
    this._bump(record);
    this._changed.add(flightDataId);
    return true;
  }

  /** The request goes (the flight is airborne, dropped, or settled by §3.3 rule 1). @returns {boolean} */
  close(flightDataId) {
    const record = this._requests.get(flightDataId);
    if (!record) return false;
    // A request that opens again goes on from this rev, so an answer to the closed one is STALE_REV, never taken for the
    // new one. In memory only: a restart is a new store lifetime (a new epoch), which every client resyncs on.
    this._closedRevs.set(flightDataId, record.rev);
    this._requests.delete(flightDataId);
    this._sync.advance();
    this._changed.add(flightDataId);
    return true;
  }

  /**
   * What moved since the last drain: the records as they are now, the ids that went, and whether a switch moved.
   * @returns {{updated:object[], gone:string[], airfields:boolean}}
   */
  drainChanges() {
    const updated = [];
    const gone = [];
    for (const id of this._changed) {
      const record = this._requests.get(id);
      if (record) updated.push(clone(record)); else gone.push(id);
    }
    const airfields = this._modesMoved;
    this._changed.clear();
    this._modesMoved = false;
    return { updated, gone, airfields };
  }

  /**
   * The mission reset (docs/adr/0108): every switch back to AUTO, every request gone.
   * @returns {boolean} whether anything changed
   */
  resetForMission() {
    if (!this._modes.size && !this._requests.size) return false;
    for (const id of this._requests.keys()) this._changed.add(id);
    if (this._modes.size) this._modesMoved = true;
    this._modes.clear();
    this._requests.clear();
    this._closedRevs.clear();
    this._sync.advance();
    return true;
  }

  /**
   * One op through the store's backstop and audit line. `run()` is the op (release/apply.js), returning a result with
   * `subject` (the audit's id fields) and, on ok, what it changed.
   */
  guarded(mutation, { actingPositionId, by }, run) {
    const result = this._guarded('release op', log, run);
    const { subject = {}, ...rest } = result;
    this._writeAudit(mutation, {
      subject: { flightDataId: subject.flightDataId ?? mutation.op?.flightDataId ?? null, airportIcao: subject.airportIcao ?? null, runwayEnd: subject.runwayEnd ?? null },
      actingPositionId, by, result: rest, after: () => (subject.flightDataId ? this.get(subject.flightDataId) : null),
      // `why`: a system change's cause (release-unstaffed.js), where a refusal has its `reason`.
      extra: (result.why || result.standing) ? { ...(result.why ? { reason: result.why } : {}), ...(result.standing ? { standing: result.standing } : {}) } : undefined,
    });
    return rest;
  }

  // ── persistence (durable per docs/adr/0002) ────────────────────────────

  snapshot() {
    return { modes: Object.fromEntries([...this._modes].sort(([a], [b]) => (a < b ? -1 : 1))), requests: this.getAll() };
  }

  restore(data) {
    this._modes = new Map();
    this._requests = new Map();
    if (!data) return;
    for (const [key, mode] of Object.entries(data.modes || {})) {
      if (!MODES.includes(mode)) throw new Error(`[efsp] the Board snapshot's releases.modes["${key}"] is ${JSON.stringify(mode)}, not ${MODES.join(' or ')}: delete state/efsp-board.json to start clean`);
      if (mode !== 'AUTO') this._modes.set(key, mode);
    }
    for (const r of data.requests || []) {
      if (!REQUEST_STATES.includes(r.state)) throw new Error(`[efsp] the Board snapshot holds release request ${r.flightDataId} in state ${JSON.stringify(r.state)}: delete state/efsp-board.json to start clean`);
      this._requests.set(r.flightDataId, clone(r));
    }
  }

  /** Requests whose flight data is gone are dropped after a restore (stores.js). @returns {number} */
  evictMissing() {
    let n = 0;
    for (const id of [...this._requests.keys()]) if (!this._flightDataExists(id)) { this._requests.delete(id); n++; }
    return n;
  }
}

module.exports = { ReleaseStore, REQUEST_STATES };
