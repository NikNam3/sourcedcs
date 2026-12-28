'use strict';

// Every DCS unit crc-sync knows about, as DCS reports it, and the simulated traffic beside them (src/traffic/as-track.js):
// ground truth.
//
// None of this goes to a client as-is. What a controller is told about a
// track is decided by surveillance/presentation.js from what their sensors
// could know (docs/adr/0059); this store is what the server itself works
// from — the radar sweep, correlation, conformance and conflict alerting.

const STALE_MS = 12000; // remove tracks not updated within this window

class TrackStore {
  constructor() {
    this._tracks   = new Map(); // id → track
    this._lastSeen = new Map(); // id → Date.now()
    this._clears   = 0;         // clear() calls: the flight runtime's world feed counts no silence until a refill
  }

  // How many times the store was cleared (a gRPC connect, a mission load). The flight runtime's world feed reads it to
  // know the picture is refilling, not silent (flight-runtime/world-feed/bindings.js; end review R3a I3).
  get clears() { return this._clears; }

  // Remove tracks whose last update is older than STALE_MS.
  // Returns the number of tracks expired.
  expireStale() {
    const cutoff = Date.now() - STALE_MS;
    let count = 0;
    for (const [id, ts] of this._lastSeen) {
      if (ts < cutoff) {
        this.remove(id);
        count++;
      }
    }
    return count;
  }

  update(unitData) {
    const prev = this._tracks.get(unitData.id);
    const track = {
      id:        unitData.id,
      callsign:  unitData.callsign,
      // The DCS unit name, which is what the mission scripting API finds a
      // unit by (the datalink's lock poll).
      name:      unitData.name || null,
      coalition: unitData.coalition,
      type:      unitData.type,
      lat:       unitData.lat,
      lon:       unitData.lon,
      alt:       unitData.alt,
      // Null when DCS sent no orientation: "no heading" shows nothing, never HDG 360.
      heading:   Number.isFinite(unitData.heading) ? unitData.heading : null, // degrees, grid
      // docs/adr/0058 — null when DCS sent no velocity for this unit.
      course:        Number.isFinite(unitData.course) ? unitData.course : null,         // degrees, grid
      groundSpeed:   Number.isFinite(unitData.groundSpeed) ? unitData.groundSpeed : null, // m/s
      verticalSpeed: Number.isFinite(unitData.verticalSpeed) ? unitData.verticalSpeed : null, // m/s, + is up
      // When this track first appeared — conflict alerting ignores a track too
      // young to have a stable course.
      firstSeenAt: (prev && prev.firstSeenAt) || Date.now(),
      player:    unitData.player,
      category:  unitData.category,
      // The DCS group id and the unit's number in it, null when DCS sent none: the group's lead is its live unit with
      // the lowest number (flight-runtime/world-feed/bindings.js; end review R3a M4).
      group:         Number.isSafeInteger(unitData.group) ? unitData.group : null,
      numberInGroup: Number.isSafeInteger(unitData.numberInGroup) ? unitData.numberInGroup : null,
      // When DCS looked at it, in seconds of the mission, null when it did not say (ship/measured/frame.js).
      sampledAt:     Number.isFinite(unitData.sampledAt) ? unitData.sampledAt : null,
      // Only a simulated aircraft has these: that it is one, the code its transponder sends (null before it has one), what
      // it has flown over (flight/cleared-path.js), what its pilot is unable to do (traffic/limits.js) the field it is to land on
      // (null: none, or landed) the runway ends it is not landed on (traffic/landing-ends.js)
      // the field it taxis at on our word, where to, and the parking places it could have (traffic/taxiing.js), and where on
      // its approach it is (flight/approach-path.js Leg).
      ...(unitData.simulated === true ? { simulated: true, squawk: unitData.squawk ?? null, flown: unitData.flown ?? null, limited: unitData.limited ?? null, landsAt: unitData.landsAt ?? null, refusedEnds: unitData.refusedEnds ?? [], taxisAt: unitData.taxisAt ?? null, taxisTo: unitData.taxisTo ?? null, openStands: unitData.openStands ?? [], approachLeg: unitData.approachLeg ?? null } : {}),
    };
    this._tracks.set(unitData.id, track);
    this._lastSeen.set(unitData.id, Date.now());
  }

  remove(id) {
    this._tracks.delete(id);
    this._lastSeen.delete(id);
  }

  // Called on mission reload.
  clear() {
    this._tracks.clear();
    this._lastSeen.clear();
    this._clears += 1;
  }

  /** How long ago DCS last reported a unit, ms; null for one that is not here. */
  ageMs(id) {
    const at = this._lastSeen.get(id);
    return at === undefined ? null : Date.now() - at;
  }

  getAll() { return [...this._tracks.values()]; }

  // Tolerates either id type: DCS emits numbers, everything keyed off the
  // wire uses strings.
  get(id) {
    return this._tracks.get(id) || this._tracks.get(Number(id)) || this._tracks.get(String(id)) || null;
  }
}

module.exports = TrackStore;
