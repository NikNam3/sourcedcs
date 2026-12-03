'use strict';

// Flight Data Record store — net-new state in crc-sync. WP0 reconnaissance
// this session confirmed the guide's decision D-1 ("the CRC server already
// keeps a per-aircraft flight record") is FALSE: src/tracks.js's "track" is
// pure live radar telemetry (id/callsign/coalition/type/lat/lon/alt/heading
// /player/category, plus SRS-observed squawk) with no route, altitude,
// departure, or destination anywhere. This store is the real thing,
// modelled on EFSPImplementationGuide.md §3.1-3.3, §3.8, §3.10.
//
// Flight data and Strip are deliberately separate (guide §3.1): this store owns
// only the flight — identity, filed intent, assigned clearance. Strip
// lifecycle (state, ownership, Bay/Rack placement, annotations) lives in
// the Board (board-store.js, board/) and references a flightDataId, never the reverse.

const crypto = require('crypto');
const { CodeAllocator, isValidCodeFormat } = require('./code-allocator');
// One unit and one type for every frequency inside the EFSP: MHz, as a
// number. Shared with airspace-config.js so a configured airspace frequency
// and a frequency a flight is approved onto can never validate differently.
const { isValidFrequency, MIN_FREQUENCY_MHZ, MAX_FREQUENCY_MHZ } = require('./airspace-schema');
// §9.10's canned-route table (docs/adr/0050). A data-table require rather
// than the validator-only one above, and deliberately so: createFlightData() is the
// single place a flat seed is interpreted into identity.*/filed.*, and
// expanding a short name into a route IS seed interpretation. Putting it in
// board/ops/create-strip.js's _applyCreateStrip instead would mean any second creation
// path — or a test constructing a FlightDataStore directly — silently skips it.
const { createStereoRoutes, toFlightDataFiledSeed: stereoSeedOf } = require('./stereo-routes');
const { resolveZuluHhmm, resolveTypedTime, formatZuluHhmm } = require('./zulu-time');
const { setCarrierFlightField } = require('./carrier/flight-record');
const { WALL_CLOCK } = require('../mission-clock');
const {
  parseAltitudeFt, parseAltitude, formatAltitudeBlock, isAltitudeLimit, isMisorderedBlock, altitudeKey,
} = require('./altitude-band');

const { voidAppendedEntries } = require('./undo/append-only');
const { normalizeAircraftType, normalizeWakeCategory, parseAircraftData, wakeCategoryForType, isWakeCategory } = require('./aircraft-data');
const { planRefOf } = require('./plan-ref');

const VOID_DEADLINE_MINUTES = 30; // §3.8 — derived, not stored input
const EDCT_WINDOW_MINUTES = 5;              // §4.6.2 — EDCT ± 5 min
const CALL_FOR_RELEASE_BEFORE_MINUTES = 2;  // §4.6.2 — CALL_FOR_RELEASE − 2 min
const CALL_FOR_RELEASE_AFTER_MINUTES = 1;   //           / + 1 min

// docs/adr/0174 (DES-RELEASE-2 §3.4): `assigned.departureRelease` is the DEPARTURE controller's answer only (JO 7110.65
// para 4-3-4 a-c), null until one is given: RELEASED, HOLD_FOR_RELEASE (with `expectDelayMin`) or RELEASE_TIME (with
// `releaseTimeUtc`). A void time is an attribute of RELEASED and RELEASE_TIME (para 4-3-4 h), no longer a state. CD's own
// times (EDCT, call for release, para 4-3-4 d, e) are their own fields (14B, 14C): a window is active while its time is set.
// Written only by setDepartureRelease (the release ops, release/ops/), never by a Block.
const DEPARTURE_RELEASE_STATES = new Set(['RELEASED', 'HOLD_FOR_RELEASE', 'RELEASE_TIME']);
// The paths only the release answer writes (setField refuses them).
const RELEASE_ANSWER_PATHS = new Set(['assigned.departureRelease', 'assigned.releaseTimeUtc', 'assigned.voidTimeUtc', 'assigned.expectDelayMin']);
const MAX_EXPECT_DELAY_MIN = 999;
const DEGRADATION_STATES = new Set(['NONE', 'TRANSPONDER_FAILED', 'MODE_C_FAILED']);
const DATALINK_INDICATOR_STATES = new Set(['NONE', 'ISSUED']);
// docs/adr/0126 (H149, H150 TWR-Q1 a): LC's pattern cells, Blocks 9J-ENTRY (pattern or straight-in) and 9J-OPTION
// (touch-and-go, full stop, low approach; no stop-and-go, H147 RQ7). On the flight data, so they survive the in-place
// strip-type changes of JoinPattern / LeavePattern. null is "not set"; an empty string clears.
const PATTERN_ENTRIES = new Set(['PATTERN', 'STRAIGHT_IN']);
const PATTERN_OPTIONS = new Set(['TOUCH_AND_GO', 'FULL_STOP', 'LOW_APPROACH']);
// WP4A (docs/adr/0019) — guide §4.6 rule 5's track-degradation flags, which
// force verbal coordination and disable silent cross-Facility transfer
// while present (board/coordination.js's _applyCoordinationPropose). Genuinely
// distinct from identity.degradation above (equipment failure — Mode C/
// transponder — not radar-track quality); see this module's WP4A note
// near WRITABLE_PATHS for why these are two separate fields, not a reuse.
const TRACK_DEGRADATION_FLAGS = new Set(['NONE', 'CST', 'FAIL', 'IF', 'NT', 'TRK']);
// WP4A (docs/adr/0018) — §4.6.4's airspace-ownership direction. Never a
// bare boolean (D15) — enforced structurally by routing every write
// through setAirspaceOwner() below, never the generic setField() path.
const AIRSPACE_OWNERS = new Set(['CONTROLLING_AGENCY', 'USING_AGENCY']);
// WP4A second slice (docs/adr/0025), §4.6.3 — the three-field separation
// model. Never independently derived from airspace type (defect D14) —
// enforced structurally by routing every write through setTofi() below,
// never the generic setField() path, exactly like AIRSPACE_OWNERS above.
const RADAR_SERVICE_STATES = new Set(['ACTIVE', 'TERMINATED']);
const SEPARATION_REGIMES = new Set(['ATC', 'MARSA', 'USING_AGENCY', 'DUE_REGARD', 'SEE_AND_AVOID']);
// WP6 (docs/adr/0052), guide §6.4's military extension namespace. Both are
// restricted enums routed through setMilitary() below, never the generic
// setField() path — the same structural exclusion AIRSPACE_OWNERS and
// SEPARATION_REGIMES get, and for the same reason.
const ORDNANCE_STATES = new Set(['CLEAN', 'LOADED', 'HUNG', 'EXPENDED']); // §9.5 (M14)
const ALERT_STATUSES = new Set(['NONE', 'ALERT', 'SCRAMBLE']);            // §9.6 (M16)

const CALLSIGN_RE = /^[A-Za-z0-9]{1,7}$/; // §3.2 rule 1 — MUST NOT exceed 7 alphanumeric characters

// A ceiling on controller-entered free text. The guide sets no limit, and
// none of these fields has a natural one — a route or a remark is as long as
// it needs to be. But nothing bounded them at all, and a Strip is broadcast
// whole to every connected client on every update (docs/adr/0004's immediate
// broadcast), so one pasted document would ride on every subsequent change
// and sit in the durable snapshot forever. Generous enough that no real
// entry meets it, low enough that an accident stays an accident.
const MAX_FREE_TEXT = 2000;

// Paths a controller-driven SetBlock may target generically via setField().
// Deliberately excludes identity.equipmentSuffix (derived-only, §3.3),
// identity.modeOne/modeTwo (no setter anywhere — guards defect D24 by
// construction, not validation), identity.beaconObserved (WP5 — written only
// by setBeaconObserved, whose provenance is UPSTREAM_TRACK rather than a
// controller), trackRef (permanently null, see its own comment), every path
// under military (guide §6.4's extension namespace — an object since
// docs/adr/0052, whose two written fields route through setMilitary() and
// whose rest is §12's present-and-unpopulated — EXCEPT the six military.mtr.*
// leaves (docs/adr/0062), which are plain controller free text / time /
// altitude, go through setField() and are normalised by normalizeMtrValue();
// the `mtr` object itself is not writable), and all structural/system fields
// (flightDataId, rev, provenance, createdAt/updatedAt/updatedBy). identity.
// beaconAssigned is listed here but routed through a dedicated method
// (setBeaconAssigned) rather than the generic path, since it needs
// code-allocator validation, not just a plain write.
//
// filed.stereoRouteName (§9.10, docs/adr/0050) IS here, and it is the one
// entry in this list whose write does more than write: setField() validates
// it against the route table and RE-EXPANDS the filed route from it. See
// that branch for why re-filing rather than relabelling is the only safe
// reading of "put this flight on PACK 2".
//
// It shipped unwritable, on the reasoning that the standing-release gate
// matched on it (the envelope ADR 0174 removed), so a name no table entry backs
// would have waived a hold. That threat is closed — by resolving every
// written name against the table, which is a stronger guarantee than
// unwritability was, because it also makes the name and the route agree by
// construction. What unwritability actually cost was the ability to switch
// or cancel a stereo on a live Strip: the only remedies were to hand-edit
// the route (losing the label, the altitude and the envelope match) or to
// drop and re-file (a new beacon code and CID for an aircraft already
// squawking). Found by walking the "VIPER11 request change to PACK 2" case.
const WRITABLE_PATHS = new Set([
  'identity.callsign', 'identity.flightSize', 'identity.aircraftType', 'identity.wakeCategory',
  'identity.equipmentCodes', 'identity.degradation',
  'identity.tailNumber', 'identity.unit', 'identity.homeStation',
  'filed.route', 'filed.requestedAltitude', 'filed.departureAirport', 'filed.departureRunway',
  'filed.destinationAirport', 'filed.proposedDepartureTimeUtc', 'filed.fullRouteClearance', 'filed.remarks',
  'filed.stereoRouteName',
  // ARRIVAL-type fields — present on every flight data regardless of the
  // strip type that ends up referencing it, same "present but unpopulated
  // until relevant" precedent as the DEPARTURE-only fields above (guide
  // §12). Deliberately separate names from the departure fields, not
  // repurposed ones — filed.departureAirport means something different
  // from filed.originAirport, and confusing them would be a genuine bug.
  'filed.originAirport', 'filed.arrivalFix', 'filed.estimatedArrivalTimeUtc',
  'assigned.clearedRoute', 'assigned.clearedAltitude',
  // assigned.departureRelease, releaseTimeUtc, voidTimeUtc: the release answer's (setDepartureRelease, docs/adr/0174)
  'assigned.delayInfo', 'assigned.atisCode', 'assigned.datalinkClearanceIndicator',
  'assigned.movementAreaEntryTimeUtc', 'assigned.taxiTimeUtc', 'assigned.takeoffTimeUtc',
  'assigned.landingRunway',
  // docs/adr/0126: LC's pattern cells (validated against PATTERN_ENTRIES / PATTERN_OPTIONS in setField)
  'assigned.patternEntry', 'assigned.patternOption',
  // WP4A (docs/adr/0017) — §4.6.2's release-across-the-boundary additions.
  // edctWindowStartUtc/EndUtc and callForReleaseWindowStartUtc/EndUtc are
  // DERIVED (like voidDeadlineUtc above), not independently writable.
  'assigned.edctTimeUtc', 'assigned.callForReleaseTimeUtc',
  // WP4A (docs/adr/0019) track-degradation flag — see the module comment
  // near TRACK_DEGRADATION_FLAGS for why this is distinct from
  // identity.degradation.
  'identity.trackDegradationFlag',
  // WP4A second slice (docs/adr/0026) — the minimal MISSION field set
  // (guide §9.8's "military extension namespace"), present on every flight data
  // regardless of stripType, same "present but unpopulated until relevant"
  // precedent as the ARRIVAL-only fields above. Full ATO-driven richness
  // (Mode 1/2/datalink code, MARSA, ordnance, ROZ/ACM) stays WP6/WP7 scope.
  'mission.missionNumber', 'mission.packageId', 'mission.controllingAgency',
  'mission.vulWindowStartUtc', 'mission.vulWindowEndUtc',
  // §9.4 MTR fields (docs/adr/0062), Blocks 9G-* (guide M10) and 9H-* (M11).
  // Plain flightData fields, not setMilitary(): free text, times and an altitude,
  // none an enum or a boolean. Normalised by normalizeMtrValue().
  'military.mtr.designator', 'military.mtr.entryFix', 'military.mtr.entryTimeUtc',
  'military.mtr.exitFix', 'military.mtr.exitEstimateUtc', 'military.mtr.requestedAltitudeAfterExit',
]);

/**
 * Paths surveillance writes (docs/adr/0100 §3). An undo never restores them: the aircraft's squawk is a fact, not a
 * controller's change. A later op that writes a field from a system observation lists it here.
 */
// The regime monitor's writes (docs/adr/0102, src/efsp/tofi-regime-monitor.js): an automatic AIRSPACE entry is an
// observation of where the aircraft is, so it neither blocks an open undo nor reaches a frame's footprint. Unlike
// the squawk, a controller's action (ACCEPT, MARK_ENTERED) writes the same fields, and restorePaths puts them back
// when it restores the `tofi` section.
const TOFI_MONITOR_PATHS = Object.freeze([
  'tofi.separationRegime', 'tofi.pendingSeparationRegime', 'tofi.pendingSince', 'tofi.pendingFacilityId',
  'tofi.regimeEffective', 'tofi.changedAt', 'tofi.changedBy',
]);
const OBSERVED_PATHS = Object.freeze(['identity.beaconObserved', ...TOFI_MONITOR_PATHS]);

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
function setPathCreating(obj, path, value) {
  const parts = path.split('.');
  const last = parts.pop();
  const target = parts.reduce((o, k) => (o[k] == null ? (o[k] = {}) : o[k]), obj);
  if (value === undefined) delete target[last]; else target[last] = value;
}
function setPath(obj, path, value) {
  const parts = path.split('.');
  const last = parts.pop();
  const target = parts.reduce((o, k) => o[k], obj);
  target[last] = value;
}

// [SOURCE-DEFINED, deliberately simplified] — the real FAA equipment-suffix
// cross-reference (AIM 5-1-8/Doc 8643-adjacent tables) is genuinely complex
// published doctrine this guide does not reproduce, and §3.3's actual
// requirement is the INTERLOCK (suffix is derived, never directly
// editable), not a specific mapping. This derivation is intentionally
// naive — sorted, joined equipment-code letters — and MUST NOT be
// presented as real FAA doctrine (§0.2). Replace with a real table if/when
// one is sourced; nothing else in the Block Map depends on the specific
// letters produced here.
function deriveEquipmentSuffix(equipmentCodes) {
  if (!Array.isArray(equipmentCodes) || equipmentCodes.length === 0) return '';
  return [...equipmentCodes].map(String).sort().join('');
}

/**
 * WP6 (docs/adr/0052) — guide §6.4's military extension namespace, turned on
 * ONCE so the §9.5/§9.6/§9.7/§9.4 deliverables that follow add behaviour
 * rather than schema. It was `null` with a `// WP6 hook` comment until now.
 *
 * Three groups, and the difference between them is the whole point of doing
 * this in one pass:
 *
 *  - WRITTEN, with a Block and a setter: `ordnanceState` (§9.5, guide M14,
 *    Block 3G), `hookRequired` (§9.7, guide M15, Block 3F). Both go through
 *    setMilitary(), never setField().
 *  - WRITTEN, with a Block and a setter, DEPARTURE only: `alertStatus`
 *    (§9.6, guide M16, Block 14E — docs/adr/0070 picked the parent). The
 *    setter validates it so the enum lives in exactly one place.
 *  - WRITTEN through setField(), not setMilitary(): the six leaves of the
 *    `mtr` sub-object (§9.4, guide M10/M11, Blocks 9G-* / 9H-*,
 *    docs/adr/0062). Free text, clock times and an altitude — plain flight data
 *    fields, so they share setField()'s refusal and provenance path.
 *  - PRESENT AND UNPOPULATED per §12, no setter and no Block at all, exactly
 *    like identity.modeOne/modeTwo already are: `altrvRef` (M9), `arInfo` (M12), `scl` (M13),
 *    `fuelState` (M17) and `releaseAuthority` (M19). WP6 does not deliver
 *    these; §12's rule is that a deferral leaves its fields in place rather
 *    than absent, and that is all this is.
 *
 * A function rather than a frozen literal because every flight data needs its own
 * `mtr` object — sharing one would make two flights' MTR entries the same
 * entry, which is the kind of bug that only shows up with two aircraft.
 */
function defaultMilitary() {
  return {
    ordnanceState: 'CLEAN',   // §9.5 / M14 — Block 3G
    hookRequired: false,      // §9.7 / M15 — Block 3F
    alertStatus: 'NONE',      // §9.6 / M16 — Block 14E, DEPARTURE only (docs/adr/0070)
    // §9.4 / M10 + M11 — Blocks 9G-MTR/-ENTRY/-TIME and 9H-EXIT/-TIME/-ALT
    // (docs/adr/0062). Written leaf by leaf through setField(), never
    // setMilitary(); normalizeMtrValue() says what each leaf accepts.
    mtr: {
      designator: null,
      entryFix: null,
      entryTimeUtc: null,
      exitFix: null,
      exitEstimateUtc: null,
      requestedAltitudeAfterExit: null,
    },
    altrvRef: null,         // M9  — ALTRV, WP7/ATO territory
    arInfo: null,           // M12 — air-refuelling info; the MARSA RELATION is
                            //       docs/adr/0051's own store, this is the ATO
                            //       track/anchor data that would describe it
    scl: null,              // M13 — standard conventional load, ATO-owned
    fuelState: null,        // M17
    releaseAuthority: null, // M19
  };
}

// The subset of flightData.military setMilitary() will write. Everything else in
// defaultMilitary() is §12's present-and-unpopulated and is refused, by name,
// rather than merged — see setMilitary()'s own comment.
const MILITARY_WRITABLE_FIELDS = new Set(['ordnanceState', 'hookRequired', 'alertStatus']);

/**
 * Returns this flight data's military namespace, seeding it first if the record
 * predates it.
 *
 * Flight data are durable (docs/adr/0002) and restore() reinstates whole objects off
 * disk, so every board that has ever run carries flight data whose `military` is the
 * literal `null` this field was until docs/adr/0052. §12's "present and
 * unpopulated rather than absent" is a promise about the SHAPE a reader sees,
 * and a restored snapshot is a reader — without this, a §9.5 advisory reading
 * `flightData.military.ordnanceState` throws on exactly the flights that were already
 * airborne when the service restarted, which is the worst possible set.
 *
 * Seeds in place and returns the object, so callers can treat it as present.
 */
function ensureMilitary(flightData) {
  if (!flightData.military) flightData.military = defaultMilitary();
  return flightData.military;
}

// ── The clearance as issued: assigned altitude and heading (docs/adr/0058) ──
//
// One of each per FLIGHT, not per Strip. They replace the per-Strip notes that
// used to hold them (DEPARTURE's INIT ALT and HDG, ARRIVAL's ALT and VECTOR,
// OVERFLIGHT's ASGN ALT and VECTOR), which never crossed a Facility boundary,
// so CTR's copy of a departure started with neither.
//
// Each is a history cell shaped exactly like a Strip annotation cell
// (`{ entries: [{ value, status, at, by }] }`, statuses ACTIVE / SUPERSEDED /
// STRUCK), because §3.7 applies unchanged: an amendment supersedes, never
// overwrites, and a vacated altitude is struck only by an explicit confirm.
// `parsed` on each entry is the value as a number (feet, degrees) for the
// conformance monitor; `value` is what the controller wrote.
// `speed` (docs/adr/0099 §3, H100 DR-11 b) is a RECORDED assignment only: no conformance check, no monitor, no alert,
// no control axis. It exists because a formation split can be by speed.
const CLEARANCE_FIELDS = new Set(['altitude', 'heading', 'speed']);

function defaultClearance() {
  return { altitude: { entries: [] }, heading: { entries: [] }, speed: { entries: [] } };
}

function ensureClearance(flightData) {
  if (!flightData.clearance) flightData.clearance = defaultClearance();
  if (!flightData.clearance.altitude) flightData.clearance.altitude = { entries: [] };
  if (!flightData.clearance.heading) flightData.clearance.heading = { entries: [] };
  if (!flightData.clearance.speed) flightData.clearance.speed = { entries: [] }; // docs/adr/0099
  return flightData.clearance;
}

// Typed time Blocks (docs/adr/0062's rule, extended by supervisor fix F4).
//
// Every …TimeUtc path a controller writes is epoch ms, like every other …Utc
// field that readers do arithmetic on: nla.js's HELD gates, the void deadline
// and the EDCT/call-for-release windows derived below, and the obligation
// monitor. A controller types a four-digit Zulu time ("1432", "14:32Z"), so a
// string is resolved by zulu-time.js's resolveZuluHhmm against the MISSION
// clock's now (H11) — the one rule, nearest occurrence within ±12 h (S-L2b).
// Before F4 the typed string was stored as-is: "1432" + 30 min became the
// string "14321800000", and `now < "1432"` was always false, so a typed void
// time never expired and a typed release time never held (questioner Q43,
// R2-17).
//
// A finite number is taken as epoch ms already (an import, a scenario).
// Empty clears to null. Anything else is refused, never stored.
//
// The vul window (mission.vulWindowStartUtc/EndUtc, M6/M7) joined in
// docs/adr/0073 (S-F4). Its START is an ordinary typed time. Its END is
// resolved to the first occurrence AFTER the start (WINDOW_END_OF below), not
// the nearest to now, because a window may run longer than 12 h and an end is
// only ever after its start. The ATO already writes both as epoch ms (L3/L14),
// which pass through untouched.
const TYPED_TIME_LABELS = {
  'filed.proposedDepartureTimeUtc': 'proposed departure time',
  'filed.estimatedArrivalTimeUtc': 'estimated arrival time',
  'assigned.releaseTimeUtc': 'release time',
  'assigned.voidTimeUtc': 'void time',
  'assigned.edctTimeUtc': 'EDCT',
  'assigned.callForReleaseTimeUtc': 'call-for-release time',
  'assigned.movementAreaEntryTimeUtc': 'movement area entry time',
  'assigned.taxiTimeUtc': 'taxi time',
  'assigned.takeoffTimeUtc': 'takeoff time',
  'military.mtr.entryTimeUtc': 'MTR entry time',
  'military.mtr.exitEstimateUtc': 'MTR exit estimate',
  'mission.vulWindowStartUtc': 'vul window start',
  'mission.vulWindowEndUtc': 'vul window end',
};

// A typed time that ends a window: the path of the start it follows.
const WINDOW_END_OF = { 'mission.vulWindowEndUtc': 'mission.vulWindowStartUtc' };

/**
 * Normalise a value written to a typed time path (TYPED_TIME_LABELS).
 * `nowMs` is the mission clock's now(), used only to date a typed time.
 * `startMs` is the window start, for a WINDOW_END_OF path only: when it is a
 * number the end resolves to the first occurrence after it; with no start the
 * end falls back to the nearest occurrence like any typed time.
 * Returns { ok: true, value } (epoch ms or null) or { ok: false, detail }.
 */
function normalizeTypedTime(path, value, nowMs, startMs = null) {
  const r = resolveTypedTime(value, nowMs, WINDOW_END_OF[path] ? startMs : null);
  if (!r.ok) return { ok: false, detail: `${TYPED_TIME_LABELS[path]} must be a UTC time as HHMM, e.g. 1432` };
  return r;
}

// §9.4 MTR fields (docs/adr/0062). What each military.mtr.* path accepts.
//
// The two times are typed time paths (normalizeTypedTime above).
//
// Designator and fixes take no format rule: there is no MTR route table in
// this repo (H23: free text until the squadron's list arrives), so any grammar
// would be invented (defect D11). Upper-casing is the strip convention, not
// validation.

/**
 * Normalise a value written to one of the six military.mtr.* paths.
 * `nowMs` is the mission clock's now(), used only to date a typed time;
 * `transitionAltFt` is the theater's, used only to write a block's text.
 * Returns { ok: true, value } or { ok: false, detail }. Empty clears to null.
 */
function normalizeMtrValue(path, value, nowMs, transitionAltFt = null) {
  if (TYPED_TIME_LABELS[path]) return normalizeTypedTime(path, value, nowMs);
  const text = value == null ? '' : String(value).trim().toUpperCase();
  if (text === '') return { ok: true, value: null };
  if (path === 'military.mtr.requestedAltitudeAfterExit') {
    const band = parseAltitude(text);
    if (band == null) {
      return { ok: false, detail: 'requested altitude after exit must be an altitude or a block, e.g. FL210, 080 or FL210-FL230' };
    }
    const t = text.replace(/\s+/g, '');
    return { ok: true, value: band.lowFt === band.highFt ? t : formatAltitudeBlock(band, transitionAltFt, t.slice(1)) };
  }
  return { ok: true, value: text };
}

/** A heading in degrees, 1–360 ("000" is north, stored as 360). Null when it is not a heading. */
function parseHeadingDeg(text) {
  const t = String(text == null ? '' : text).trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  if (n > 360) return null;
  return n === 0 ? 360 : n;
}

/**
 * A speed assignment (docs/adr/0099 §3): knots ("250", 2 or 3 digits) or Mach ("M.85", "M0.85"). Format only.
 * @returns {{shown:string, parsed:number, unit:'KT'|'MACH'}|null}
 */
function parseSpeed(text) {
  const t = String(text == null ? '' : text).trim().toUpperCase();
  let m = /^(\d{2,3})(?:KT|KTS)?$/.exec(t);
  if (m) { const n = Number(m[1]); return n >= 50 ? { shown: String(n), parsed: n, unit: 'KT' } : null; }
  m = /^M0?\.(\d{1,2})$/.exec(t);
  if (m) {
    const mach = Number(`0.${m[1]}`);
    return mach >= 0.1 ? { shown: `M${m[1].length === 1 ? `.${m[1]}0` : `.${m[1]}`}`, parsed: mach, unit: 'MACH' } : null;
  }
  return null;
}

/** The value a clearance cell currently holds, or null. */
function activeClearanceEntry(flightData, field) {
  const cell = flightData && flightData.clearance && flightData.clearance[field];
  return (cell && cell.entries.find(e => e.status === 'ACTIVE')) || null;
}

function _checkRestoredRelease(f) {
  const a = f.assigned || {};
  if (a.departureRelease != null && !DEPARTURE_RELEASE_STATES.has(a.departureRelease)) {
    throw new Error(`[efsp] the flight data snapshot holds ${f.flightDataId} with departureRelease "${a.departureRelease}", which docs/adr/0174 retired: delete state/efsp-board.json to start clean`);
  }
  for (const key of ['expectDelayMin', 'releaseAnsweredBy', 'releaseAnsweredAt']) if (a[key] === undefined && f.assigned) f.assigned[key] = null;
}

class FlightDataStore {
  /**
   * @param {CodeAllocator} [codeAllocator]
   * @param {{clock?:{now:()=>number}, transitionAltFt?:()=>(number|null)}} [deps] the mission clock (docs/adr/0079)
   *   — every timestamp on the flight data is a time a controller reads — and the
   *   theater's transition altitude, which decides how a block's text writes
   *   an end (FL or feet). Omitted, or null, none is known: every end is plain feet (D10).
   * @param {(flightDataId:string, paths:string[]) => void} [deps.onWrite] the undo history's hook (docs/adr/0100): called after every
   *   controller or system write but an observed one. Omitted, nothing is observed.
   */
  constructor(codeAllocator, { clock = WALL_CLOCK, transitionAltFt = () => null, stereoRoutes = createStereoRoutes(), onWrite = null } = {}) {
    this._clock = clock;
    this._stereoRoutes = stereoRoutes; // the table of canned routes, read at start by the composition root
    this._transitionAltFt = transitionAltFt;
    this._codeAllocator = codeAllocator || new CodeAllocator();
    this._flightDataList = new Map(); // flightDataId -> FlightDataRecord
    this._writeObserver = onWrite;    // (flightDataId, paths) after every controller or system write (docs/adr/0100)
  }

  _wrote(flightDataId, paths) {
    if (!this._writeObserver) return;
    const reported = paths.filter(p => !OBSERVED_PATHS.includes(p));
    if (paths.length && !reported.length) return; // an observed write only: no change to attribute
    this._writeObserver(flightDataId, reported);
  }

  /**
   * Puts `paths` of a flight data back as `image` had them (docs/adr/0100 §3), for an undo. Never an observed path
   * (OBSERVED_PATHS keep their live value even when an ancestor path is restored); a clearance cell is never
   * truncated: entries added since are VOIDED (H100 Q-U4 a). A restored beacon code is re-claimed from the
   * allocator only when nobody else holds it (D23: warn, never steal). Not a write the hook reports: the undo's
   * own frame is not a later change.
   * @returns {{ok:true, flightData, changed:boolean, warning?:string}|{ok:false, reason:'NOT_FOUND'}}
   */
  restorePaths(flightDataId, image, paths, { voidedBy = null, by = null } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData || !image) return { ok: false, reason: 'NOT_FOUND' };
    const codeBefore = flightData.identity.beaconAssigned;
    let changed = false;
    for (const path of [...new Set(paths)]) {
      if (OBSERVED_PATHS.includes(path)) continue;
      if (path.startsWith('clearance.')) {
        const field = path.slice('clearance.'.length);
        const cell = ensureClearance(flightData)[field];
        if (voidAppendedEntries(image.clearance && image.clearance[field], cell, voidedBy)) changed = true;
        continue;
      }
      const kept = OBSERVED_PATHS.filter(o => o.startsWith(`${path}.`) && !TOFI_MONITOR_PATHS.includes(o)).map(o => [o, getPath(flightData, o)]);
      const want = getPath(image, path);
      if (JSON.stringify(getPath(flightData, path)) === JSON.stringify(want)) continue;
      setPathCreating(flightData, path, want === undefined ? undefined : JSON.parse(JSON.stringify(want)));
      for (const [o, v] of kept) setPathCreating(flightData, o, v);
      for (const key of Object.keys({ ...flightData.provenance, ...image.provenance })) {
        if (key !== path && !key.startsWith(`${path}.`)) continue;
        if (OBSERVED_PATHS.includes(key)) continue;
        if (image.provenance && image.provenance[key] !== undefined) flightData.provenance[key] = image.provenance[key];
        else delete flightData.provenance[key];
      }
      changed = true;
    }
    let warning;
    const code = flightData.identity.beaconAssigned;
    if (code !== codeBefore) {
      const holder = code ? this._codeAllocator.holderOf(code) : null;
      if (holder && holder !== flightDataId) warning = 'DUPLICATE_IGNORED_WARNING';
      else if (code) this._codeAllocator.reassign(flightDataId, code, codeBefore);
      else if (codeBefore) this._codeAllocator.release(codeBefore);
    }
    if (changed) {
      flightData.rev += 1;
      flightData.updatedBy = by || null;
    }
    return { ok: true, flightData, changed, ...(warning ? { warning } : {}) };
  }

  get codeAllocator() { return this._codeAllocator; }

  getFlightData(flightDataId) { return this._flightDataList.get(flightDataId) || null; }
  getAll() { return [...this._flightDataList.values()]; }

  /**
   * Creates a new flight data from filed intent (§3.1, §3.2). Mints a beacon code
   * internally via the code allocator — this is NOT a client-facing RPC
   * (guide §3.10.1's split: crc-sync mints, EFSP only displays/overrides).
   *
   * `seed.stereoRouteName` files by §9.10 short name: the route table is
   * resolved HERE, server-side, and its expansion fills whatever the seed
   * left blank. WP6's acceptance criterion — "a stereo route filed by short
   * name produces a complete flight data" — is this function's postcondition.
   *
   * Returns { ok:true, flightData } or { ok:false, reason }.
   */
  createFlightData(seed, { by, callsignOptional = false, system = false, planRef = null } = {}) {
    const callsign = String(seed?.callsign || '').toUpperCase();
    // docs/adr/0156: a carrier Strip is made by its side number; the callsign comes later, if ever.
    if (!(callsignOptional && callsign === '') && !CALLSIGN_RE.test(callsign)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'callsign must be 1-7 alphanumeric characters' };
    }

    // §9.10 / docs/adr/0050 — resolve the short name BEFORE allocate() below,
    // or a refused CreateStrip leaks a beacon code out of the pool. Same
    // "a denied CreateStrip has no side effects" discipline the Board's
    // canCreateStripType check (board/ops/create-strip.js) already documents.
    //
    // An unknown name is REFUSED, not silently blanked — deliberately unlike
    // flight-plan-lookup.js's never-block contract, and the difference is
    // principled: that lookup fronts a remote service that can legitimately
    // be down, so degrading to a blank Strip is the right failure. This table
    // is local config. "Not in the table" is not a transient failure, it is a
    // wrong answer, and a Strip that claims a stereo it isn't flying is worse
    // than no Strip — it would also show departure's release card a name that
    // no configured route backs.
    // F4: the two filed times take the same typed-time rule as setField(),
    // checked before allocate() for the same no-side-effects reason as the
    // stereo name below.
    const seedTimes = {};
    for (const key of ['proposedDepartureTimeUtc', 'estimatedArrivalTimeUtc']) {
      const time = normalizeTypedTime(`filed.${key}`, seed[key], this._clock.now());
      if (!time.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: time.detail };
      seedTimes[key] = time.value;
    }
    // docs/adr/0073 (S-F4): the vul window, the start first so a typed end
    // can follow it. The ATO's epoch ms pass through untouched.
    const vulStart = normalizeTypedTime('mission.vulWindowStartUtc', seed.vulWindowStartUtc, this._clock.now());
    if (!vulStart.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: vulStart.detail };
    const vulEnd = normalizeTypedTime('mission.vulWindowEndUtc', seed.vulWindowEndUtc, this._clock.now(), vulStart.value);
    if (!vulEnd.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: vulEnd.detail };
    // docs/adr/0073: the filed DD-1801's departure time, one source of §10.5's
    // P-time chain. Best-effort like the lookup that supplies it: a value that
    // is not a time is dropped, never a refusal.
    // DES-V26 §3.3: a posted plan's Strip comes with the departure already in mission time; only the system path
    // (`system`, BoardStore#postPlan) may give it, a client seed's is never read.
    const flightPlanDepartureUtc = system && Number.isFinite(seed.flightPlanDepartureUtc)
      ? seed.flightPlanDepartureUtc
      : resolveZuluHhmm(seed.flightPlanDepartureTimeHhmm, this._clock.now());

    let stereoSeed = {};
    let stereoName = '';
    const requestedStereo = seed.stereoRouteName;
    if (requestedStereo != null && String(requestedStereo).trim() !== '') {
      const route = this._stereoRoutes.resolveStereoRoute(requestedStereo);
      if (!route) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: `${requestedStereo} is not a configured stereo route` };
      }
      // Retired rather than mistyped, so it gets its own message. Note this
      // refuses only NEW filings: a flight already airborne on a route the
      // squadron has since deactivated keeps its name and its route, because
      // deactivation is not retroactive.
      if (route.active === false) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: `${route.name} is not an active stereo route` };
      }
      stereoSeed = stereoSeedOf(route);
      stereoName = route.name; // the CANONICAL spelling, not whatever was typed
    }
    // The stereo is a template ("file me the usual"); an explicitly supplied
    // value is an amendment and wins. Same layering efsp-panel.js already
    // applies to the DD1801 seed. In practice they rarely collide — picking a
    // stereo client-side skips the flight-plan lookup entirely.
    const filedFrom = (key) => seed[key] || stereoSeed[key] || '';

    const flightDataId = crypto.randomUUID();
    const now = this._clock.now();
    const equipmentCodes = Array.isArray(seed.equipmentCodes) ? [...seed.equipmentCodes] : [];

    // docs/adr/0146 (H175 VR-Q4): a VFR tagged on its track gets no code unless the controller asks for one (`noCode`):
    // a primary target needs none, and the binding follows the track (docs/adr/0142).
    const minted = seed.noCode ? null : this._codeAllocator.allocate(flightDataId);
    if (!seed.noCode && minted === null) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'beacon code pool exhausted' };

    const provenance = {
      'identity.beaconAssigned': 'COMPUTER_GENERATED',
      'identity.equipmentSuffix': 'SYSTEM_DERIVED',
    };
    // H134 LT-RQ1 c: the wake is the ICAO category (L/M/H/J). A plan's own (the DD-1801's WTC) is kept; anything else
    // is replaced by the one the type's table row gives (aircraft-data.js), or none.
    const plannedWake = String(seed.wakeCategory || '').trim().toUpperCase();
    const seedWake = isWakeCategory(plannedWake) ? plannedWake : wakeCategoryForType(seed.aircraftType);
    if (seedWake && seedWake !== plannedWake) provenance['identity.wakeCategory'] = 'COMPUTER_GENERATED';
    // Guide §10.5's provenance fallback chains — a field the table filled was
    // not typed by the controller. Block 9's declared pre-edit default is
    // already COMPUTER_GENERATED (block-map.js), and setField() flips any of
    // these to CONTROLLER_ENTERED the moment one is actually edited.
    if (stereoName) {
      for (const key of ['route', 'requestedAltitude', 'departureAirport', 'destinationAirport']) {
        if (!seed[key] && stereoSeed[key]) provenance[`filed.${key}`] = 'COMPUTER_GENERATED';
      }
      provenance['filed.stereoRouteName'] = 'COMPUTER_GENERATED';
    }

    const flightData = {
      flightDataId,
      rev: 1,
      identity: {
        callsign,
        flightSize: Number.isInteger(seed.flightSize) && seed.flightSize > 0 ? seed.flightSize : 1,
        aircraftType: seed.aircraftType || '',
        wakeCategory: seedWake,
        equipmentCodes,
        equipmentSuffix: deriveEquipmentSuffix(equipmentCodes),
        degradation: 'NONE',
        beaconAssigned: minted,
        // What the aircraft is actually squawking, from the correlated contact
        // (docs/adr/0045). Null means "assigned but nothing received", which
        // §3.10.2 rule 1 makes one of three renderable states rather than an
        // absence. Written only by setBeaconObserved().
        beaconObserved: null,
        modeOne: null,        // ATO-owned, WP7 hook — no setter exists anywhere
        modeTwo: null,        // ATO-owned, WP7 hook — no setter exists anywhere
        tailNumber: seed.tailNumber || null,
        unit: seed.unit || null,
        homeStation: seed.homeStation || null,
        trackDegradationFlag: 'NONE', // WP4A, §4.6 rule 5
      },
      filed: {
        route: filedFrom('route'),
        requestedAltitude: filedFrom('requestedAltitude'),
        departureAirport: filedFrom('departureAirport'),
        departureRunway: seed.departureRunway || null,
        destinationAirport: filedFrom('destinationAirport'),
        // §9.10 (docs/adr/0050) — the short name this flight was filed under.
        // Its expansion is filed.route beside it; this is the label, and what
        // a standing-release envelope matches on. Not in WRITABLE_PATHS — see
        // that list's own comment for why.
        stereoRouteName: stereoName,
        proposedDepartureTimeUtc: seedTimes.proposedDepartureTimeUtc,
        fullRouteClearance: !!seed.fullRouteClearance,
        remarks: seed.remarks || '', // a stereo route sets no remarks (H138 U4)
        originAirport: seed.originAirport || '',                       // ARRIVAL-type field
        arrivalFix: seed.arrivalFix || null,                            // ARRIVAL-type field
        estimatedArrivalTimeUtc: seedTimes.estimatedArrivalTimeUtc,  // ARRIVAL-type field
      },
      clearance: defaultClearance(), // docs/adr/0058 — assigned altitude and heading
      assigned: {
        clearedRoute: null,
        clearedAltitude: null,
        departureRelease: null,          // docs/adr/0174: departure's answer, none yet
        releaseTimeUtc: null,
        voidTimeUtc: null,
        voidDeadlineUtc: null,           // derived: voidTimeUtc + 30min on RELEASED / RELEASE_TIME
        expectDelayMin: null,            // HOLD_FOR_RELEASE's "expect N min" (para 4-3-4 b)
        releaseAnsweredBy: null,         // { facilityId, positionId } of the answer
        releaseAnsweredAt: null,
        edctTimeUtc: null,               // WP4A, §4.6.2
        edctWindowStartUtc: null,        // derived: edctTimeUtc - 5min
        edctWindowEndUtc: null,          // derived: edctTimeUtc + 5min
        callForReleaseTimeUtc: null,     // WP4A, §4.6.2
        callForReleaseWindowStartUtc: null, // derived: callForReleaseTimeUtc - 2min
        callForReleaseWindowEndUtc: null,   // derived: callForReleaseTimeUtc + 1min
        delayInfo: null,
        atisCode: null,
        datalinkClearanceIndicator: 'NONE',
        movementAreaEntryTimeUtc: null, // Block 16 — present, unpopulated; metering deferred, guide §12
        taxiTimeUtc: null,              // Block 17 — present, unpopulated
        takeoffTimeUtc: null,
        landingRunway: null,            // ARRIVAL-type field
        patternEntry: null,             // docs/adr/0126 Block 9J-ENTRY
        patternOption: null,            // docs/adr/0126 Block 9J-OPTION
      },
      // WP6 (docs/adr/0052), guide §6.4 — the military extension namespace.
      // `ordnanceState`/`hookRequired` are written via setMilitary() only,
      // never the generic setField() path; everything else here is §12's
      // present-and-unpopulated. See defaultMilitary() for the three groups.
      military: defaultMilitary(),
      // Permanently null, and kept present per §12's rule that a deferral
      // leaves its fields in place. Guide §3.1 types it `TrackRef?`, but §6.6
      // rule 2 then forbids the only thing it could usefully hold: "do not
      // store a raw track ID on the flight data". Anything else it could carry is
      // either a staleable duplicate of the correlation record's state — which
      // is the defect, not the fix — or the flightDataId, i.e. the record's own key.
      // The correlation lives in correlation-store.js, keyed by flightDataId
      // (docs/adr/0045). Nothing reads or writes this.
      trackRef: null,
      // WP4A (docs/adr/0018), §4.6.4 — a DIRECTION, never a bare boolean
      // (D15). Only ever written via setAirspaceOwner() below, never the
      // generic setField() path — see that method for why.
      airspace: { owner: null, changedAt: null, changedBy: null, transitions: [] },
      // The frequency this flight has been approved onto — guide Block 22,
      // which the spec lists with an entirely empty notes column. Written
      // only via setWorkingFrequency() below, never the generic setField()
      // path, on the exact template setAirspaceOwner established
      // (docs/adr/0018) and setTofi followed.
      //
      // [SOURCE-DEFINED]: the concept of a "working frequency" for an
      // airspace, and of approving a flight onto one, appears nowhere in any
      // FAA or DoD source the guide reached. It is this squadron's operating
      // practice and must never be presented as doctrine (defect D11).
      comms: { workingFrequencyMhz: null, airspaceId: null, changedAt: null, changedBy: null, transitions: [] },
      // WP4A second slice (docs/adr/0026) — the minimal MISSION field set
      // (guide §9.8), present but null/empty on every flight data regardless of
      // role. Written through the generic setField() path (WRITABLE_PATHS
      // above) — these are plain controller-entered values, unlike the
      // separation-model fields below.
      // docs/adr/0073 — stored INPUTS of §10.5's time chains (time-chains.js
      // computes the answer at read). Present and null when unknown (§12).
      timeInputs: { flightPlanDepartureUtc, takeoffStampedUtc: null }, // docs/adr/0076: stamped by the DEPARTED state change
      mission: {
        missionNumber: seed.missionNumber || null,
        packageId: seed.packageId || null,
        controllingAgency: seed.controllingAgency || null,
        vulWindowStartUtc: vulStart.value,
        vulWindowEndUtc: vulEnd.value,
      },
      // WP4A second slice (docs/adr/0025), §4.6.3 — the three-field
      // separation model. Only ever written via setTofi() below, never the
      // generic setField() path — see that method for why (mirrors
      // airspace.owner's exact template, per docs/adr/0018/0020's own
      // directive).
      // docs/adr/0102: the regime picked at TOFI ENTRY accept waits in `pendingSeparationRegime` while
      // `separationRegime` (what every reader uses) stays ATC, until the flight is inside an airspace active for
      // the accepting MRU Facility or the MRU marks it entered; `regimeEffective` stamps how it became effective.
      tofi: { ifrActive: false, radarService: null, separationRegime: null,
        pendingSeparationRegime: null, pendingSince: null, pendingFacilityId: null, regimeEffective: null,
        changedAt: null, changedBy: null },
      provenance,
      createdAt: now,
      updatedAt: now,
      updatedBy: by || null,
    };

    // DES-V26 §3.3: the plan a posted Strip came from, set only on the system path.
    if (system && planRef) flightData.planRef = planRefOf(planRef);

    this._flightDataList.set(flightDataId, flightData);
    return { ok: true, flightData };
  }

  /**
   * Merges `patch` into a posted flight's `planRef` (DES-V26 §3.3; never creates one: a hand-made flight has none). Not
   * a write the undo history sees: the plan link is bookkeeping, the fields it guards are written by setField.
   * @returns {{ok:true, flightData, changed:boolean}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?:string}}
   */
  setPlanRef(flightDataId, patch, { by = 'system' } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!flightData.planRef) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'this flight was not posted from a plan' };
    const next = planRefOf({ ...flightData.planRef, ...patch });
    if (JSON.stringify(next) === JSON.stringify(flightData.planRef)) return { ok: true, flightData, changed: false };
    flightData.planRef = next;
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    return { ok: true, flightData, changed: true };
  }

  /**
   * The plan's departure moved (DES-V26 §3.3, BoardStore#reshiftPlan): `timeInputs.flightPlanDepartureUtc`, in mission
   * ms. A derived write: the undo history does not see it.
   * @returns {{ok:true, flightData, changed:boolean}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?:string}}
   */
  setPlanDeparture(flightDataId, missionMs, { by = 'system' } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!Number.isFinite(missionMs)) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'a plan departure is mission ms' };
    if (!flightData.timeInputs) flightData.timeInputs = { flightPlanDepartureUtc: null, takeoffStampedUtc: null };
    if (flightData.timeInputs.flightPlanDepartureUtc === missionMs) return { ok: true, flightData, changed: false };
    flightData.timeInputs.flightPlanDepartureUtc = missionMs;
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    return { ok: true, flightData, changed: true };
  }

  /**
   * Generic controller-driven field write for any path in WRITABLE_PATHS.
   * Handles the equipment-suffix recompute-on-equipmentCodes-change
   * interlock (§3.3) and the void-deadline derivation on release-state/
   * void-time changes (§3.8). identity.beaconAssigned is NOT handled here
   * — use setBeaconAssigned(), which needs code-allocator validation.
   */
  /** UI-A: why writing `value` to a vul-window path would leave the window ending before it starts, or null. */
  _vulWindowRefusal(flightData, path, value) {
    if (path !== 'mission.vulWindowStartUtc' && path !== 'mission.vulWindowEndUtc') return null;
    if (!Number.isFinite(value)) return null;
    const start = path === 'mission.vulWindowStartUtc' ? value : getPath(flightData, 'mission.vulWindowStartUtc');
    const end = path === 'mission.vulWindowEndUtc' ? value : getPath(flightData, 'mission.vulWindowEndUtc');
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < end) return null;
    return path === 'mission.vulWindowStartUtc'
      ? `the vul window would start at ${formatZuluHhmm(start)}Z, not before its end ${formatZuluHhmm(end)}Z: move the end first`
      : `the vul window end ${formatZuluHhmm(end)}Z must be after its start ${formatZuluHhmm(start)}Z`;
  }

  setField(flightDataId, path, value, { by, provenance = 'CONTROLLER_ENTERED' } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (path === 'identity.beaconAssigned') {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'use setBeaconAssigned' };
    }
    if (path === 'identity.equipmentSuffix') {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'equipmentSuffix is derived — set identity.equipmentCodes instead' };
    }
    if (RELEASE_ANSWER_PATHS.has(path)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${path} is written by the departure release answer (docs/adr/0174)` };
    }
    if (!WRITABLE_PATHS.has(path)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${path} is not writable` };
    }
    if (typeof value === 'string' && value.length > MAX_FREE_TEXT) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${path} is limited to ${MAX_FREE_TEXT} characters` };
    }
    if (path === 'identity.degradation' && !DEGRADATION_STATES.has(value)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'invalid degradation state' };
    }
    if (path === 'assigned.datalinkClearanceIndicator' && !DATALINK_INDICATOR_STATES.has(value)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'invalid datalink clearance indicator' };
    }
    if (path === 'assigned.patternEntry' || path === 'assigned.patternOption') {
      if (value === '' || value === undefined) value = null;
      const allowed = path === 'assigned.patternEntry' ? PATTERN_ENTRIES : PATTERN_OPTIONS;
      if (value !== null && !allowed.has(value)) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: `${path === 'assigned.patternEntry' ? 'PAT/STR' : 'T&G/FS/LA'} must be one of ${[...allowed].join(', ')}` };
      }
    }
    if (path === 'identity.trackDegradationFlag' && !TRACK_DEGRADATION_FLAGS.has(value)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'invalid track degradation flag' };
    }
    // T7 (H134): a typed type is a designator shape and a typed wake an ICAO category, both stored upper case.
    if (path === 'identity.aircraftType' || path === 'identity.wakeCategory') {
      const r = path === 'identity.aircraftType' ? normalizeAircraftType(value) : normalizeWakeCategory(value);
      if (!r.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: r.detail };
      value = r.value;
    }

    if (TYPED_TIME_LABELS[path] && !path.startsWith('military.mtr.')) { // F4: typed HHMM → epoch ms
      const time = normalizeTypedTime(path, value, this._clock.now(), WINDOW_END_OF[path] ? getPath(flightData, WINDOW_END_OF[path]) : null);
      if (!time.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: time.detail };
      value = time.value;
      // UI-A (S-L16): a vul window never ends before it starts. Moving the start past the end, or
      // typing an end that is not after the start, is refused and names the way out, instead of
      // leaving a window that is already over (the end does not move with the start).
      const vulMsg = this._vulWindowRefusal(flightData, path, value);
      if (vulMsg) return { ok: false, reason: 'VALIDATION_ERROR', detail: vulMsg };
    }

    if (path.startsWith('military.mtr.')) { // §9.4, docs/adr/0062
      const mtr = normalizeMtrValue(path, value, this._clock.now(), this._transitionAltFt());
      if (!mtr.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: mtr.detail };
      value = mtr.value;
      ensureMilitary(flightData);
    }

    // §9.10 re-filing (docs/adr/0050). Resolved against the table BEFORE any
    // write, so a bad name leaves the flight data byte-identical and does not bump
    // rev — the no-partial-write property every other inline validator here
    // has, and it matters more for this one because a half-applied re-file
    // would leave the label and the route disagreeing, which is the exact
    // state the whole design exists to prevent.
    let stereoExpansion = null;
    if (path === 'filed.stereoRouteName') {
      const requested = value == null ? '' : String(value).trim();
      if (requested === '') {
        // Clearing the LABEL only. The route stays: un-filing a stereo must
        // never blank a taxiing flight's route out from under it, and a
        // controller who wants the route gone edits Block 9.
        value = '';
      } else {
        const route = this._stereoRoutes.resolveStereoRoute(requested);
        if (!route) {
          return { ok: false, reason: 'VALIDATION_ERROR', detail: `${requested} is not a configured stereo route` };
        }
        if (route.active === false) {
          return { ok: false, reason: 'VALIDATION_ERROR', detail: `${route.name} is not an active stereo route` };
        }
        value = route.name; // the table's spelling, not what was typed
        stereoExpansion = route;
      }
    }

    setPath(flightData, path, value);

    // A re-file REWRITES the filed route from the table rather than merely
    // relabelling the Strip. Relabelling was the alternative and it is
    // unsafe: it would let "PACK 2" sit on a Strip still carrying PACK 1's
    // route and altitude — a lie on the board, and on departure's release
    // card. Naming a different route IS the amendment; the derive-on-write
    // shape is identity.equipmentCodes -> equipmentSuffix above.
    //
    // Unlike createFlightData()'s expansion, this overwrites unconditionally. There
    // the seed is a controller's explicit entry and wins; here the explicit
    // entry IS the new route name, so leaving PACK 1's 250 on a flight now
    // filed PACK 2 would be the stale value, not a preserved one.
    //
    // Two fields are deliberately NOT touched:
    //   filed.remarks        — controller free text that has nothing to do
    //                          with the route; clobbering it is the
    //                          annotation-erasure mistake docs/adr/0040 had
    //                          to fix once already.
    //   assigned.clearedRoute — a re-file amends FILED intent (§3.1). The
    //                          clearance already issued is a separate field
    //                          and a separate conversation with the pilot.
    if (stereoExpansion) {
      const seed = stereoSeedOf(stereoExpansion);
      for (const key of ['route', 'requestedAltitude', 'departureAirport', 'destinationAirport']) {
        flightData.filed[key] = seed[key];
        flightData.provenance[`filed.${key}`] = 'COMPUTER_GENERATED';
      }
    }

    if (path === 'identity.equipmentCodes') {
      flightData.identity.equipmentSuffix = deriveEquipmentSuffix(value);
      flightData.provenance['identity.equipmentSuffix'] = 'SYSTEM_DERIVED';
    }

    // T7 (H134): a new type brings its own wake (the table's, or none); the old one belonged to the old type.
    if (path === 'identity.aircraftType') this._deriveWake(flightData);

    // §9.10 (docs/adr/0050) — an amended route is no longer the canned one,
    // so the stereo label goes with it. Same derive-on-write shape as
    // equipmentSuffix above and voidDeadlineUtc below, and it is what stops
    // filed.stereoRouteName becoming a lie that nla.js's standing-release
    // gate then believes: without this, amending PACK 1's route to anything
    // at all would keep the PACK 1 envelope waiving the flight's hold.
    // Clearing the name never touches the route — un-labelling a flight must
    // not blank its route mid-taxi.
    if (path === 'filed.route') flightData.filed.stereoRouteName = '';

    // WP4A (docs/adr/0017) — the EDCT/CALL_FOR_RELEASE windows derive from CD's time alone since docs/adr/0174 (no
    // release state names them): recomputed on every write of the time, never independently settable.
    if (path === 'assigned.edctTimeUtc') {
      const active = flightData.assigned.edctTimeUtc;
      flightData.assigned.edctWindowStartUtc = active ? flightData.assigned.edctTimeUtc - EDCT_WINDOW_MINUTES * 60 * 1000 : null;
      flightData.assigned.edctWindowEndUtc   = active ? flightData.assigned.edctTimeUtc + EDCT_WINDOW_MINUTES * 60 * 1000 : null;
    }
    if (path === 'assigned.callForReleaseTimeUtc') {
      const active = flightData.assigned.callForReleaseTimeUtc;
      flightData.assigned.callForReleaseWindowStartUtc = active ? flightData.assigned.callForReleaseTimeUtc - CALL_FOR_RELEASE_BEFORE_MINUTES * 60 * 1000 : null;
      flightData.assigned.callForReleaseWindowEndUtc   = active ? flightData.assigned.callForReleaseTimeUtc + CALL_FOR_RELEASE_AFTER_MINUTES * 60 * 1000 : null;
    }

    flightData.provenance[path] = provenance; // a plan amendment (BoardStore#amendPlan) is COMPUTER_GENERATED, not a controller's entry
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    // The derived fields ride with the path they derive from (docs/adr/0100: an undo restores both).
    this._wrote(flightDataId, path.startsWith('assigned.') ? [path, 'assigned']
      : path === 'identity.equipmentCodes' ? [path, 'identity.equipmentSuffix']
        : path === 'identity.aircraftType' ? [path, 'identity.wakeCategory'] : [path]);
    return { ok: true, flightData };
  }

  /** The wake the type's table row gives (aircraft-data.js), or none; marked derived. */
  _deriveWake(flightData) {
    flightData.identity.wakeCategory = wakeCategoryForType(flightData.identity.aircraftType);
    flightData.provenance['identity.wakeCategory'] = 'COMPUTER_GENERATED';
  }

  /**
   * Block 3 typed as one field (T7, H134 LT-RQ2 b): `[count/]TYPE[/WAKE]`, ICAO order, the wake also accepted first.
   * Writes the number of aircraft, the type and the wake together; with no wake typed the type's table row gives it
   * (aircraft-data.js), and a typed one is the controller's override. The equipment suffix is never typed here.
   */
  setAircraftData(flightDataId, text, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const parsed = parseAircraftData(text);
    if (!parsed.ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: parsed.detail };
    const id = flightData.identity;
    id.flightSize = parsed.count;
    id.aircraftType = parsed.type;
    flightData.provenance['identity.flightSize'] = 'CONTROLLER_ENTERED';
    flightData.provenance['identity.aircraftType'] = 'CONTROLLER_ENTERED';
    if (parsed.wake) {
      id.wakeCategory = parsed.wake;
      flightData.provenance['identity.wakeCategory'] = 'CONTROLLER_ENTERED';
    } else {
      this._deriveWake(flightData);
    }
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['identity.flightSize', 'identity.aircraftType', 'identity.wakeCategory']);
    return { ok: true, flightData };
  }

  /**
   * Controller override of Block 5 (§3.10.2 rule 2) — routed through the
   * code allocator rather than setField's generic path, since it needs
   * reserved/duplicate validation and must release the flight data's previous code.
   * Returns { ok:false, reason:'VALIDATION_ERROR' } for reserved/malformed
   * codes, { ok:false, reason:'CODE_IN_USE', detail:<callsign> } for a code
   * another flight holds (V26-PLAN-1 Task 2b), or { ok:true, flightData, warning? }
   * — warning is set (never blocking) for a shared code (us-special-codes.js isSharedCode).
   * Every caller is a controller's entry (Block 5, a carrier Strip's squawk).
   */
  setBeaconAssigned(flightDataId, code, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };

    // A controller's entry: an AI aircraft's synthetic code is accepted (docs/adr/0142), a held one is refused.
    const callsignOf = (id) => { const f = this._flightDataList.get(id); return (f && f.identity.callsign) || id; };
    const check = this._codeAllocator.validateAssignment(code, flightDataId, { controllerEntered: true, callsignOf });
    if (!check.ok) return { ok: false, reason: check.reason, detail: check.detail };

    const previous = flightData.identity.beaconAssigned;
    this._codeAllocator.reassign(flightDataId, code, previous);
    this._stampBeacon(flightData, code, 'CONTROLLER_ENTERED', by);
    return { ok: true, flightData, warning: check.warning };
  }

  /**
   * docs/adr/0146 (H175 VR-Q4): gives a flight that has no code a computer-assigned discrete one (JO 7110.65BB para
   * 5-2-7 a), from the allocator, as createFlightData would have. Refused when it already has one (type a new code into
   * Block 5 to change it) or the pool is empty.
   * @returns {{ok:true, flightData, code:string}|{ok:false, reason:string, detail?:string}}
   */
  assignDiscreteCode(flightDataId, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (flightData.identity.beaconAssigned) return { ok: false, reason: 'VALIDATION_ERROR', detail: `it already has code ${flightData.identity.beaconAssigned}` };
    const minted = this._codeAllocator.allocate(flightDataId);
    if (minted === null) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'no discrete beacon code is free' };
    this._stampBeacon(flightData, minted, 'COMPUTER_GENERATED', by);
    return { ok: true, flightData, code: minted };
  }

  /**
   * NewCode (V26-PLAN-1 Task 2b): the flight's code is replaced by a random one from the allocator. The new code is drawn
   * while the old one is still held, so it is never the old one, and only then is the old one released (it waits 60 min).
   * Refused, with nothing changed, when no code is free.
   * @returns {{ok:true, flightData, code:string, releasedCode:string|null}|{ok:false, reason:string, detail?:string}}
   */
  drawNewCode(flightDataId, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const previous = flightData.identity.beaconAssigned || null;
    const minted = this._codeAllocator.allocate(flightDataId);
    if (minted === null) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'no discrete beacon code is free' };
    if (previous && this._codeAllocator.holderOf(previous) === flightDataId) this._codeAllocator.release(previous);
    this._stampBeacon(flightData, minted, 'COMPUTER_GENERATED', by);
    return { ok: true, flightData, code: minted, releasedCode: previous };
  }

  /** Writes Block 5's code back onto the flight data: the code, its provenance, the rev, the write stamp, the change hook. */
  _stampBeacon(flightData, code, provenance, by) {
    flightData.identity.beaconAssigned = code;
    flightData.provenance['identity.beaconAssigned'] = provenance;
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightData.flightDataId, ['identity.beaconAssigned']);
  }

  /**
   * CancelFlightFollowing (docs/adr/0146): the flight's code is released and Block 5 is empty again, as after a VFR tag
   * with no code. Refused when it has none.
   * @returns {{ok:true, flightData, code:string}|{ok:false, reason:string, detail?:string}}
   */
  releaseAssignedCode(flightDataId, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const code = flightData.identity.beaconAssigned;
    if (!code) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'it has no code' };
    if (this._codeAllocator.holderOf(code) === flightDataId) this._codeAllocator.release(code);
    this._stampBeacon(flightData, null, 'CONTROLLER_ENTERED', by);
    return { ok: true, flightData, code };
  }

  /**
   * WP5 (docs/adr/0045) — the code the aircraft is actually squawking, as
   * reported by the correlated surveillance contact.
   *
   * This is the missing half of §3.10.2 rule 1: "Assigned and observed are two
   * separate fields. Never one. The panel derives a mismatch state by
   * comparing them, and renders three cases: matching, mismatched, and
   * assigned but nothing received." `beaconAssigned` was written from the start;
   * nothing ever wrote this, so the three-case render had no data
   * behind it and the D22 defect it guards against was untestable.
   *
   * A dedicated setter, structurally excluded from WRITABLE_PATHS, on the
   * setAirspaceOwner/setTofi/setWorkingFrequency template — but for a
   * different reason than theirs. Those are excluded because they need
   * validation beyond an allow-list check. This one is excluded because its
   * provenance is UPSTREAM_TRACK: it is not a controller-entered value at all,
   * and a generic-path route to setting it would be a route for a client to
   * claim an aircraft is squawking something it is not.
   *
   * Writes ONLY on change, and does not bump `rev` otherwise. The reconciler
   * calls this once a second per correlated flight; an unconditional write
   * would churn every flight data's rev and provenance at reconcile cadence, and an
   * Flight data is broadcast whole on every update.
   *
   * @param {string|null} code — a 4-digit octal string, or null for "nothing
   *   received" (which is a distinct, renderable state, not an absence).
   * @returns {{ok:true, flightData, changed:boolean}|{ok:false, reason, detail?}}
   */
  setBeaconObserved(flightDataId, code, { source = 'UPSTREAM_TRACK' } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (code !== null && !isValidCodeFormat(code)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `observed code must be 4 octal digits or null, not ${JSON.stringify(code)}` };
    }
    if (flightData.identity.beaconObserved === code) return { ok: true, flightData, changed: false };

    flightData.identity.beaconObserved = code;
    flightData.provenance['identity.beaconObserved'] = source;
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    // No updatedBy: surveillance is not a controller, and stamping a
    // controllerId here would attribute a machine observation to a person.
    return { ok: true, flightData, changed: true };
  }

  /**
   * WP4A (docs/adr/0018), §4.6.4 — sets airspace ownership as a DIRECTION,
   * never a bare boolean (defect D15: "released" means active in one
   * direction and available in the other — the word alone is ambiguous).
   * Routed through a dedicated setter, structurally excluded from the
   * generic setField() path, for the same reason setBeaconAssigned() is:
   * this needs validation beyond "is this key in the allow-list," and
   * critically, `identity.trackDegradationFlag`'s WRITABLE_PATHS entry
   * still can't be reused here — 'assigned.airspace.owner'/'airspace.owner'
   * was deliberately never added to WRITABLE_PATHS at all, so there is no
   * generic-path route to setting it as a boolean, or as anything else,
   * even by accident. This is the template docs/adr/0018 flags for the
   * deferred `separation_regime` field when TOFI eventually lands.
   *
   * LT-AIRSPACE-FIX T13: '' or null clears it back to undecided (null, what a
   * new flight starts with), an ordinary amendment: the clear is appended to
   * `transitions` like any other value and lands in the Mutation log, so the
   * record of the earlier direction is kept. Still never a boolean (D15).
   * @returns {{ok:true, flightData}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?}}
   */
  setAirspaceOwner(flightDataId, value, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const owner = value === '' ? null : value;
    if (owner !== null && !AIRSPACE_OWNERS.has(owner)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `airspace ownership must be a direction (${[...AIRSPACE_OWNERS].join(' or ')}) or cleared, not ${JSON.stringify(value)}` };
    }
    // Append-only transition history alongside the current value. The flat
    // overwrite this replaces lost the record of every prior handoff: a MOA
    // given to the using agency and later taken back read afterwards as if
    // it had only ever been taken back. Every other controller-entered
    // doctrinal fact is append-only for exactly this reason (§3.7, and JO
    // 7110.65 ¶2-3-1's "do not erase or overwrite any item"); `owner` stays
    // the current-value field so every existing reader is unaffected.
    const now = this._clock.now();
    flightData.airspace = {
      owner,
      changedAt: now,
      changedBy: by || null,
      transitions: [...(flightData.airspace.transitions || []), { owner, at: now, by: by || null }],
    };
    flightData.provenance['airspace.owner'] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['airspace']);
    return { ok: true, flightData };
  }

  /**
   * WP4A second slice (docs/adr/0025), §4.6.3 — sets the three-field
   * separation model (`ifr_active`/`radar_service`/`separation_regime`),
   * none of which is derivable from any of the others or from airspace
   * type (defect D14). Routed through a dedicated setter, structurally
   * excluded from the generic setField() path, exactly like
   * setAirspaceOwner() above — this IS the template that method's own
   * comment named for this field when TOFI eventually landed.
   *
   * One setter accepting a partial patch, not three independent ones: a
   * controller fills in each field incrementally via separate Block edits,
   * and a single write path keeps provenance/rev bookkeeping in one place.
   * Rule 5 ("DUE_REGARD and MARSA are mutually exclusive") is resolved BY
   * CONSTRUCTION — separation_regime is one 5-value enum field, not two
   * independent booleans — so no cross-field validation is needed here.
   * @param {{ifrActive?:boolean, radarService?:string|null, separationRegime?:string|null, pendingSeparationRegime?:string|null, pendingSince?:number|null, pendingFacilityId?:string|null, regimeEffective?:object|null}} patch
   * @returns {{ok:true, flightData}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?}}
   */
  setTofi(flightDataId, patch, { by, system = false } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    // Both fields START as null and null is a real, renderable state — "no
    // radar service", "the regime has not been stated" — so clearing one is a
    // meaningful controller action, not an erasure. An enum picker's "—"
    // option sends the empty string, which is the same intent spelled the way
    // a <select> spells it; normalized here so there is one answer server-side
    // rather than two spellings of "cleared" (docs/ui-findings/lane2.md F-206).
    patch = { ...patch };
    if (patch.radarService === '') patch.radarService = null;
    if (patch.separationRegime === '') patch.separationRegime = null;
    if (patch.radarService !== undefined && patch.radarService !== null && !RADAR_SERVICE_STATES.has(patch.radarService)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `invalid radar_service: ${JSON.stringify(patch.radarService)}` };
    }
    if (patch.separationRegime !== undefined && patch.separationRegime !== null && !SEPARATION_REGIMES.has(patch.separationRegime)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `invalid separation_regime: ${JSON.stringify(patch.separationRegime)}` };
    }
    if (patch.pendingSeparationRegime === '') patch.pendingSeparationRegime = null;
    if (patch.pendingSeparationRegime !== undefined && patch.pendingSeparationRegime !== null
        && (patch.pendingSeparationRegime === 'ATC' || !SEPARATION_REGIMES.has(patch.pendingSeparationRegime))) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `invalid pending separation_regime: ${JSON.stringify(patch.pendingSeparationRegime)}` };
    }
    if (patch.pendingSince !== undefined && patch.pendingSince !== null && !Number.isFinite(patch.pendingSince)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'pendingSince must be a time or null' };
    }
    if (patch.pendingFacilityId !== undefined && patch.pendingFacilityId !== null && typeof patch.pendingFacilityId !== 'string') {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'pendingFacilityId must be a Facility id or null' };
    }
    if (patch.regimeEffective !== undefined && patch.regimeEffective !== null) {
      const e = patch.regimeEffective;
      if (typeof e !== 'object' || !Number.isFinite(e.at) || (e.trigger !== 'AIRSPACE' && e.trigger !== 'MANUAL')) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: 'regimeEffective must be { at, trigger: AIRSPACE|MANUAL, airspaceId, facilityId, by } or null' };
      }
    }
    flightData.tofi = { ...flightData.tofi, ...patch, changedAt: this._clock.now(), changedBy: by || null };
    flightData.provenance['tofi'] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    // The regime monitor (`system`) reports the fields it wrote, all observed paths (TOFI_MONITOR_PATHS); a
    // controller's write reports the section, which an undo restores.
    this._wrote(flightDataId, system ? Object.keys(patch).map(k => `tofi.${k}`).concat(['tofi.changedAt', 'tofi.changedBy']) : ['tofi']);
    return { ok: true, flightData };
  }

  /**
   * WP6 (docs/adr/0052), guide §6.4 — writes the military extension
   * namespace's two controller-settable fields, `ordnanceState` (§9.5, M14)
   * and `hookRequired` (§9.7, M15), plus `alertStatus` (§9.6, M16) once §9.6
   * gives it a Block.
   *
   * One setter accepting a partial patch, not three, and structurally
   * excluded from WRITABLE_PATHS — setTofi()'s exact shape and for its exact
   * reasons. Both enums here are restricted value sets, and `hookRequired` is
   * a bare boolean, which is the defect-D15 shape the generic path must never
   * be able to reach: "hook" alone does not say whether it means the aircraft
   * HAS one or REQUIRES one, and the answer decides whether an arrival is
   * gated on a runway's gear being rigged (§9.7 rule 4). Routing it through a
   * named method makes the reading structural rather than a convention in a
   * comment.
   *
   * An unknown key is REFUSED rather than merged. `patch` arrives from a
   * Block Map `field` on the wire, so a typo'd or invented field name would
   * otherwise silently grow flightData.military a member nothing reads — and §12's
   * deferred fields (mtr, altrvRef, arInfo, scl, fuelState, releaseAuthority)
   * sit right beside these, so "not writable yet" has to fail loudly rather
   * than become writable by accident.
   *
   * @param {{ordnanceState?:string, hookRequired?:boolean, alertStatus?:string}} patch
   * @returns {{ok:true, flightData}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?}}
   */
  setMilitary(flightDataId, patch, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };

    for (const key of Object.keys(patch || {})) {
      if (!MILITARY_WRITABLE_FIELDS.has(key)) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: `military.${key} is not writable` };
      }
    }
    if (patch.ordnanceState !== undefined && !ORDNANCE_STATES.has(patch.ordnanceState)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `invalid ordnance state: ${JSON.stringify(patch.ordnanceState)}` };
    }
    if (patch.alertStatus !== undefined && !ALERT_STATUSES.has(patch.alertStatus)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `invalid alert status: ${JSON.stringify(patch.alertStatus)}` };
    }
    if (patch.hookRequired !== undefined && typeof patch.hookRequired !== 'boolean') {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `hookRequired must be true or false, not ${JSON.stringify(patch.hookRequired)}` };
    }

    flightData.military = { ...ensureMilitary(flightData), ...patch };
    // One provenance key for the whole sub-object, as `tofi` already does —
    // these are filled in incrementally from separate Block edits and every
    // one of them is controller-entered.
    flightData.provenance['military'] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['military']);
    return { ok: true, flightData };
  }

  /**
   * docs/adr/0074 (ADR 0064) — one carrier field of this flight
   * (`flightData.military.carrier`: EEAT, approach type, approach button, bingo field
   * and fuel, low state). On the flight data because the flight data outlives every Strip: the
   * launch Strip is dropped at launch and the recovery Strip is a new one on the
   * same flight, so an EEAT held on a Strip would die exactly when it is needed
   * (§9.12 rule 7). Validated by carrier/flight-record.js, which refuses a
   * frequency where a button belongs (rule 6). `null` clears.
   */
  /** docs/adr/0156: a carrier flight takes the ATO mission its callsign was tasked on (a copy; the tasking stays its own). */
  attachAto(flightDataId, ato, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!ato || typeof ato !== 'object') return { ok: false, reason: 'VALIDATION_ERROR', detail: 'no ATO line' };
    flightData.ato = JSON.parse(JSON.stringify(ato));
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['ato']);
    return { ok: true, flightData };
  }

  setCarrier(flightDataId, field, value, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const military = ensureMilitary(flightData);
    // EEAT is typed as Zulu HHMM like every other time on a Strip, resolved
    // against the mission clock (ADR 0079); the model holds epoch ms.
    if (field === 'eeatUtc' && typeof value === 'string') {
      const at = resolveZuluHhmm(value, this._clock.now());
      if (at == null) return { ok: false, reason: 'VALIDATION_ERROR', detail: `EEAT must be a Zulu time, HHMM (not ${JSON.stringify(value)})` };
      value = at;
    }
    // A cell types text: a fuel state is pounds, so "1800" is read as the number it is.
    // The approach button is NOT coerced here: the model reads "251.000" as a frequency and refuses it (§9.12 rule 6).
    if ((field === 'bingoFuelLb' || field === 'lowStateLb') && typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) value = Number(value);
    if (typeof value === 'string' && value.trim() === '') value = null; // an emptied cell clears
    const r = setCarrierFlightField(military.carrier, field, value);
    if (!r.ok) return r;
    flightData.military = { ...military, carrier: r.flight };
    flightData.provenance['military'] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['military']);
    return { ok: true, flightData };
  }

  /**
   * WP7 (docs/adr/0071), guide §9.8/§9.9 — writes what an imported ATO says
   * about this flight. The ONLY writer of `identity.modeOne`/`modeTwo`,
   * `military.scl`, `military.arInfo` and `flightData.ato`, called only from the ATO
   * import (wire/families/ato.js's handleAtoMutation via ato/ato-board.js). Structurally
   * outside WRITABLE_PATHS and MILITARY_WRITABLE_FIELDS on the setTofi /
   * setBeaconObserved template: Mode 1/2 are "displayed, not edited" by ATC
   * (§3.10.3 rule 1), so no Block, no setField() path and no setMilitary() key
   * may ever reach them (defect D24, by construction).
   *
   * `tasking.mode` says how the flight met the ATO:
   *  - CREATE: the import just made this flight data from the line's seed. Every seed
   *    path is marked provenance 'ATO'; the ATO's Mode 3 is ADOPTED as the
   *    assigned code when the allocator accepts it (decision H64, answering
   *    docs/adr/0054's inherited question), releasing the code createFlightData just
   *    minted — else the minted code stays; an ATO alert status of ALERT is
   *    written (the ATO never says SCRAMBLE).
   *  - BIND: a flight already filed. The ATC code is authoritative (§3.10.3
   *    rule 3) and is never touched; the ATO's code sits in `ato.iff.modeThree`.
   *    A seed path is filled only where the flight has nothing yet.
   *  - UPDATE: a re-import. A seed path is replaced only while its provenance
   *    is still 'ATO' — a value a controller typed is kept and reported
   *    (§10.2 rule 3). Everything else the ATO owns is replaced.
   *
   * Refuses unknown keys, validates everything before writing anything, and
   * bumps `rev` once.
   *
   * @returns {{ok:true, flightData, kept:object[], beacon:object|null}|{ok:false, reason, detail?}}
   */
  applyAtoTasking(flightDataId, tasking, { by } = {}) {
    const TASKING_KEYS = new Set(['mode', 'identity', 'modeThree', 'military', 'seed', 'ato']);
    const MODES = new Set(['CREATE', 'BIND', 'UPDATE']);
    const SEED_PATHS = new Set(['mission.missionNumber', 'mission.packageId', 'mission.controllingAgency',
      'mission.vulWindowStartUtc', 'mission.vulWindowEndUtc', 'identity.flightSize', 'identity.aircraftType',
      'identity.unit', 'identity.homeStation']);
    const refuse = (detail) => ({ ok: false, reason: 'VALIDATION_ERROR', detail });

    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!tasking || typeof tasking !== 'object') return refuse('an ATO tasking is an object');
    for (const key of Object.keys(tasking)) if (!TASKING_KEYS.has(key)) return refuse(`${key} is not part of an ATO tasking`);
    const mode = tasking.mode;
    if (!MODES.has(mode)) return refuse(`unknown ATO tasking mode ${JSON.stringify(mode)}`);
    const identity = tasking.identity || {};
    for (const key of Object.keys(identity)) if (key !== 'modeOne' && key !== 'modeTwo') return refuse(`identity.${key} is not ATO-owned`);
    if (identity.modeOne != null && !/^[0-7]{2}$/.test(identity.modeOne)) return refuse(`Mode 1 must be two octal digits, not ${JSON.stringify(identity.modeOne)}`);
    if (identity.modeTwo != null && !/^[0-7]{4}$/.test(identity.modeTwo)) return refuse(`Mode 2 must be four octal digits, not ${JSON.stringify(identity.modeTwo)}`);
    if (tasking.modeThree != null && !isValidCodeFormat(tasking.modeThree)) return refuse(`Mode 3 must be four octal digits, not ${JSON.stringify(tasking.modeThree)}`);
    const military = tasking.military || {};
    for (const key of Object.keys(military)) if (!['scl', 'arInfo', 'alertStatus'].includes(key)) return refuse(`military.${key} is not ATO-owned`);
    if (military.alertStatus !== undefined && military.alertStatus !== 'NONE' && military.alertStatus !== 'ALERT') {
      return refuse(`an ATO alert status is NONE or ALERT, not ${JSON.stringify(military.alertStatus)}`);
    }
    const seed = tasking.seed || {};
    for (const path of Object.keys(seed)) if (!SEED_PATHS.has(path)) return refuse(`${path} is not seeded by an ATO`);
    if (!tasking.ato || typeof tasking.ato !== 'object') return refuse('an ATO tasking carries its ato record');

    // ── validated; write ──
    const kept = [];
    const blank = (v) => v == null || v === '';
    for (const [path, raw] of Object.entries(seed)) {
      let value = raw;
      if (path === 'identity.flightSize' && !(Number.isInteger(value) && value > 0)) continue;
      if (path === 'identity.aircraftType' && typeof value !== 'string') continue;
      const current = getPath(flightData, path);
      const prov = flightData.provenance[path];
      const owned = mode === 'CREATE' || prov === 'ATO' || (prov === undefined && blank(current));
      if (!owned) {
        if ((current == null ? null : current) !== (value == null ? null : value)) {
          kept.push({ path, value: current, atoValue: value, ownedBy: prov === 'CONTROLLER_ENTERED' ? 'CONTROLLER' : 'FLIGHT' });
        }
        continue;
      }
      setPath(flightData, path, value === undefined ? null : value);
      flightData.provenance[path] = 'ATO';
    }
    if (mode === 'CREATE') flightData.provenance['identity.callsign'] = 'ATO';
    // T7 (H134): an ATO type brings the table's wake when the wake is empty or was the table's already.
    if (flightData.provenance['identity.aircraftType'] === 'ATO' && seed['identity.aircraftType'] !== undefined
      && (!flightData.identity.wakeCategory || flightData.provenance['identity.wakeCategory'] === 'COMPUTER_GENERATED')) {
      this._deriveWake(flightData);
    }

    flightData.identity.modeOne = identity.modeOne == null ? null : identity.modeOne;
    flightData.identity.modeTwo = identity.modeTwo == null ? null : identity.modeTwo;
    flightData.provenance['identity.modeOne'] = 'ATO';
    flightData.provenance['identity.modeTwo'] = 'ATO';

    const mil = ensureMilitary(flightData);
    mil.scl = military.scl == null ? null : military.scl;
    mil.arInfo = military.arInfo == null ? null : military.arInfo;
    if (mode === 'CREATE' && military.alertStatus === 'ALERT') mil.alertStatus = 'ALERT';
    flightData.provenance['military.scl'] = 'ATO';
    flightData.provenance['military.arInfo'] = 'ATO';

    flightData.ato = { ...tasking.ato };
    flightData.provenance['ato'] = 'ATO';

    let beacon = null;
    if (mode === 'CREATE' && tasking.modeThree) {
      const check = this._codeAllocator.validateAssignment(tasking.modeThree, flightDataId);
      if (check.ok) {
        const previous = flightData.identity.beaconAssigned;
        this._codeAllocator.reassign(flightDataId, tasking.modeThree, previous);
        flightData.identity.beaconAssigned = tasking.modeThree;
        flightData.provenance['identity.beaconAssigned'] = 'ATO';
        beacon = { adopted: true, code: tasking.modeThree, released: previous !== tasking.modeThree ? previous : null, warning: check.warning };
      } else {
        beacon = { adopted: false, code: flightData.identity.beaconAssigned, atoCode: tasking.modeThree, detail: check.detail || 'reserved or malformed' };
      }
    }

    flightData.rev += 1;
    flightData.updatedAt = this._clock.now();
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['identity.modeOne', 'identity.modeTwo', 'identity.beaconAssigned', 'identity.flightSize',
      'identity.aircraftType', 'identity.wakeCategory', 'identity.unit', 'identity.homeStation', 'military', 'ato', 'mission', 'filed', 'assigned']);
    return { ok: true, flightData, kept, beacon };
  }

  /**
   * Approves this flight onto a frequency, optionally tied to the airspace it
   * is working in (guide Block 22). Append-only, like airspace ownership: a
   * sortie that changes frequency three times has to be able to show all
   * three afterwards, not just the last.
   *
   * Crucially this does NOT move jurisdiction. Guide §4.7 and defect D17 are
   * explicit that modelling "ownership transfer = frequency change" inverts
   * what Single Frequency Approach actually does — "the frequency is an
   * attribute of the Strip; the controller is what moves". The owning
   * controller keeps the Strip across this call; only the flight's radio
   * moves.
   *
   * @param {number|null} frequencyMhz — MHz as a number, or null to clear
   * @returns {{ok:true, flightData}|{ok:false, reason, detail?}}
   */
  setWorkingFrequency(flightDataId, frequencyMhz, { airspaceId = null, by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (frequencyMhz !== null && !isValidFrequency(frequencyMhz)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `frequency must be a number between ${MIN_FREQUENCY_MHZ} and ${MAX_FREQUENCY_MHZ} MHz, not ${JSON.stringify(frequencyMhz)}` };
    }
    const now = this._clock.now();
    flightData.comms = {
      workingFrequencyMhz: frequencyMhz,
      airspaceId,
      changedAt: now,
      changedBy: by || null,
      transitions: [...(flightData.comms.transitions || []), { workingFrequencyMhz: frequencyMhz, airspaceId, at: now, by: by || null }],
    };
    flightData.provenance['comms.workingFrequencyMhz'] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedAt = now;
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['comms']);
    return { ok: true, flightData };
  }

  /**
   * Releases the flight data's beacon code — called when its LAST live Strip is
   * DROPPED. Callers must not invoke this while another Strip still
   * references the flight data (TOFI binds two Strips to one flightDataId, docs/adr/0025);
   * board/strip-ops.js's _releaseFlightDataIfLastStrip is the guard that enforces it.
   */
  releaseFlightData(flightDataId) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return;
    this._codeAllocator.release(flightData.identity.beaconAssigned);
  }

  /**
   * Stamps (or clears) the takeoff time the state change gives
   * (docs/adr/0076, Q-L16-3): the mission-clock time a DEPARTURE Strip entered
   * DEPARTED. An INPUT of §10.5's takeoff chain, never the controller's own
   * `assigned.takeoffTimeUtc`, so a typed time still wins and an Undo knows
   * what to take back. Bumps `rev` so every client redraws, and leaves
   * `updatedAt` alone: this is not a flight-plan amendment (the same reason
   * setClearance leaves it). Writes only on change.
   * @returns {{ok:true, flightData, changed:boolean}|{ok:false, reason:'NOT_FOUND'}}
   */
  setTakeoffStamp(flightDataId, utc) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const value = Number.isFinite(utc) ? utc : null;
    if (!flightData.timeInputs) flightData.timeInputs = { flightPlanDepartureUtc: null, takeoffStampedUtc: null };
    if (flightData.timeInputs.takeoffStampedUtc === value) return { ok: true, flightData, changed: false };
    flightData.timeInputs.takeoffStampedUtc = value;
    flightData.rev += 1;
    this._wrote(flightDataId, ['timeInputs.takeoffStampedUtc']);
    return { ok: true, flightData, changed: true };
  }

  /**
   * Re-claims a code released by releaseFlightData, for Undo of a terminal NLA Drop
   * within its 30s window (§3.5 rule 5). No-op when the code has already gone
   * to a different flight data in the meantime — that flight is now squawking it, and
   * minting a knowing duplicate here would be worse than leaving this flight data's
   * own recorded code un-reserved (defect D23: duplicates warn, never block).
   * @returns {{ok:true, warning?:'DUPLICATE_IGNORED_WARNING'}|{ok:false, reason:'NOT_FOUND'}}
   */
  reacquireFlightData(flightDataId) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const code = flightData.identity.beaconAssigned;
    if (!code) return { ok: true };
    const holder = this._codeAllocator.holderOf(code);
    if (holder && holder !== flightDataId) return { ok: true, warning: 'DUPLICATE_IGNORED_WARNING' };
    this._codeAllocator.reassign(flightDataId, code, null);
    return { ok: true };
  }

  /**
   * The departure controller's answer to a release request (docs/adr/0174, JO 7110.65 para 4-3-4 a-c, h), written whole:
   * `departureRelease` RELEASED, HOLD_FOR_RELEASE or RELEASE_TIME, or null to clear it (a mission line's reset); a
   * `releaseTimeUtc` (RELEASE_TIME only, required there), a `voidTimeUtc` (RELEASED and RELEASE_TIME only) and an
   * `expectDelayMin` (HOLD_FOR_RELEASE only), each epoch ms / typed HHMM / whole minutes. The void deadline (void + 30
   * min, para 4-3-4 h) is derived here. `answeredBy` is `{ facilityId, positionId }`. Bumps rev; not a flight-plan
   * amendment, so `updatedAt` stays (setClearance's reason).
   * @returns {{ok:true, flightData}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?:string}}
   */
  setDepartureRelease(flightDataId, { departureRelease, releaseTimeUtc = null, voidTimeUtc = null, expectDelayMin = null, answeredBy = null } = {}, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    const bad = (detail) => ({ ok: false, reason: 'VALIDATION_ERROR', detail });
    if (departureRelease !== null && !DEPARTURE_RELEASE_STATES.has(departureRelease)) {
      return bad(`a departure release is one of ${[...DEPARTURE_RELEASE_STATES].join(', ')}`);
    }
    const now = this._clock.now();
    const time = (path, value) => (value == null || value === '' ? { ok: true, value: null } : normalizeTypedTime(path, value, now));
    const rel = time('assigned.releaseTimeUtc', releaseTimeUtc);
    if (!rel.ok) return bad(rel.detail);
    const vd = time('assigned.voidTimeUtc', voidTimeUtc);
    if (!vd.ok) return bad(vd.detail);
    if (departureRelease === 'RELEASE_TIME' && rel.value == null) return bad('a release time needs the time');
    if (departureRelease !== 'RELEASE_TIME' && rel.value != null) return bad('a release time goes only with RELEASE_TIME');
    if (vd.value != null && departureRelease !== 'RELEASED' && departureRelease !== 'RELEASE_TIME') return bad('a void time goes only with a release');
    let delay = null;
    if (expectDelayMin != null && expectDelayMin !== '') {
      if (departureRelease !== 'HOLD_FOR_RELEASE') return bad('an expected delay goes only with a hold for release');
      delay = Number(expectDelayMin);
      if (!Number.isInteger(delay) || delay < 0 || delay > MAX_EXPECT_DELAY_MIN) return bad(`the expected delay is whole minutes, 0 to ${MAX_EXPECT_DELAY_MIN}`);
    }
    const a = flightData.assigned;
    a.departureRelease = departureRelease;
    a.releaseTimeUtc = rel.value;
    a.voidTimeUtc = vd.value;
    a.voidDeadlineUtc = vd.value != null ? vd.value + VOID_DEADLINE_MINUTES * 60 * 1000 : null;
    a.expectDelayMin = delay;
    a.releaseAnsweredBy = departureRelease && answeredBy ? { facilityId: answeredBy.facilityId || null, positionId: answeredBy.positionId || null } : null;
    a.releaseAnsweredAt = departureRelease ? now : null;
    for (const k of ['departureRelease', 'releaseTimeUtc', 'voidTimeUtc', 'expectDelayMin']) flightData.provenance[`assigned.${k}`] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['assigned']);
    return { ok: true, flightData };
  }

  /**
   * Assigns (or clears) the flight's altitude or heading, or confirms an
   * altitude vacated (docs/adr/0058, guide §3.7).
   *
   * Bumps `rev` so every client redraws, but stamps `clearanceUpdatedAt`
   * rather than `updatedAt`: the AMENDMENT_INSIDE_30MIN obligation reads
   * `updatedAt` as "the flight plan was just amended", and issuing a
   * clearance altitude is not a flight-plan amendment — it would otherwise
   * fire on every clearance CD issues inside 30 minutes of departure.
   *
   * An empty value is allowed and means "no assignment" (resume own
   * navigation, for a heading); it is recorded like any other amendment.
   * @returns {{ok:true, flightData}|{ok:false, reason:'NOT_FOUND'|'VALIDATION_ERROR', detail?}}
   */
  setClearance(flightDataId, field, { value, confirmVacated = false } = {}, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!CLEARANCE_FIELDS.has(field)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `unknown clearance field ${field}` };
    const cell = ensureClearance(flightData)[field];
    const active = cell.entries.find(e => e.status === 'ACTIVE');
    const now = this._clock.now();

    if (confirmVacated) {
      if (field !== 'altitude') return { ok: false, reason: 'VALIDATION_ERROR', detail: 'only an altitude is vacated' };
      if (!active) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'no assigned altitude to confirm vacated' };
      active.status = 'STRUCK';
    } else {
      const text = String(value == null ? '' : value).trim().toUpperCase();
      if (text.length > MAX_FREE_TEXT) return { ok: false, reason: 'VALIDATION_ERROR', detail: `limited to ${MAX_FREE_TEXT} characters` };
      let parsed = null;
      let block = null;
      let unit = null;
      let shown = text;
      if (text !== '') {
        if (field === 'altitude') {
          const band = parseAltitude(text);
          if (band === null) {
            return {
              ok: false, reason: 'VALIDATION_ERROR',
              detail: isMisorderedBlock(text)
                ? `${JSON.stringify(text)} is not a block — write the lower altitude first, e.g. FL220-FL240`
                : `${JSON.stringify(text)} is not an altitude — write it like 5000, 050, A050, FL180, a block, FL220-FL240, or a limit, <080 or >FL240`,
            };
          }
          // A limit (docs/adr/0163) keeps `parsed` null: it is a band with one open end, never a level to reach.
          if (band.lowFt === band.highFt) parsed = band.lowFt;
          else { block = band; shown = formatAltitudeBlock(band, this._transitionAltFt(), altitudeKey(text).slice(1)); }
        } else if (field === 'speed') {
          const sp = parseSpeed(text);
          if (sp === null) {
            return { ok: false, reason: 'VALIDATION_ERROR', detail: `${JSON.stringify(text)} is not a speed — write knots like 250 or Mach like M.85` };
          }
          parsed = sp.parsed; shown = sp.shown; unit = sp.unit;
        } else {
          parsed = parseHeadingDeg(text);
          if (parsed === null) {
            return { ok: false, reason: 'VALIDATION_ERROR', detail: `${JSON.stringify(text)} is not a heading — write it as 1 to 360, e.g. 050` };
          }
        }
      }
      if (active) active.status = 'SUPERSEDED';
      const entry = { value: shown, parsed, status: 'ACTIVE', at: now, by: by || null };
      if (field === 'altitude') entry.block = block;
      if (field === 'speed') entry.unit = unit;
      cell.entries.push(entry);
    }

    flightData.provenance[`clearance.${field}`] = 'CONTROLLER_ENTERED';
    flightData.rev += 1;
    flightData.clearanceUpdatedAt = now;
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, [`clearance.${field}`]);
    return { ok: true, flightData };
  }

  // ── Formation split and join (docs/adr/0099) ────────────────────────────

  /**
   * The flight data of the part that leaves a formation (docs/adr/0099 §1 step 2). The lead's plan, mission, military
   * namespace, assignments and identity (type, wake, equipment, unit, home station) are COPIED; the callsign is the typed
   * one, `flightSize` is `size`, a NEW beacon code is allocated (last among the checks, before any write: a refusal leaks
   * nothing), `beaconObserved`/`tailNumber`/modes/degradation are reset, and `identity.splitFrom` records the lineage. The
   * lead's ACTIVE altitude, heading and speed entries are copied as fresh ACTIVE entries; `assignment` (a heading, speed
   * or altitude) is then written as an ordinary clearance entry. The lead's size is NOT changed here (setFormationSize).
   * `onGround`: the part has not taken off, so no takeoff stamp is copied.
   * @param {string} leadId
   * @param {{callsign:string, size:number, assignment:{kind:'HEADING'|'SPEED'|'ALTITUDE', value:string}|null,
   *          onGround?:boolean, by?:string}} args
   * @returns {{ok:true, flightData}|{ok:false, reason, detail?}}
   */
  createSplitFlightData(leadId, { callsign, size, assignment = null, onGround = false, by = null } = {}) {
    const lead = this._flightDataList.get(leadId);
    if (!lead) return { ok: false, reason: 'NOT_FOUND', detail: 'the formation\'s flight data is not found' };
    const typed = String(callsign || '').trim().toUpperCase();
    if (!CALLSIGN_RE.test(typed)) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'callsign must be 1-7 alphanumeric characters' };
    if (typed === String(lead.identity.callsign || '').toUpperCase()) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${typed} is the formation's own callsign — type the departing part's own` };
    }
    let field = null;
    if (assignment) {
      field = { HEADING: 'heading', SPEED: 'speed', ALTITUDE: 'altitude' }[assignment.kind];
      if (!field) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'the assignment is a HEADING, SPEED or ALTITUDE' };
      const text = String(assignment.value == null ? '' : assignment.value).trim().toUpperCase();
      const ok = text !== '' && (field === 'heading' ? parseHeadingDeg(text) !== null : field === 'speed' ? parseSpeed(text) !== null : parseAltitude(text) !== null);
      if (!ok) return { ok: false, reason: 'VALIDATION_ERROR', detail: `${JSON.stringify(assignment.value)} is not a valid ${field} assignment` };
    }
    const flightDataId = crypto.randomUUID();
    const minted = this._codeAllocator.allocate(flightDataId); // the last check, the first write
    if (minted === null) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'beacon code pool exhausted' };

    const now = this._clock.now();
    const copy = (o) => JSON.parse(JSON.stringify(o));
    const provenance = { 'identity.beaconAssigned': 'COMPUTER_GENERATED', 'identity.equipmentSuffix': 'SYSTEM_DERIVED' };
    const identity = {
      ...copy(lead.identity),
      callsign: typed,
      flightSize: size,
      degradation: 'NONE',
      trackDegradationFlag: 'NONE',
      beaconAssigned: minted,
      beaconObserved: null,
      modeOne: null, modeTwo: null,
      tailNumber: null,
      splitFrom: leadId,
    };
    const filed = copy(lead.filed);
    for (const k of Object.keys(filed)) if (filed[k] !== '' && filed[k] != null && filed[k] !== false) provenance[`filed.${k}`] = 'COPIED_ON_SPLIT';
    for (const k of ['aircraftType', 'wakeCategory', 'unit', 'homeStation']) if (identity[k]) provenance[`identity.${k}`] = 'COPIED_ON_SPLIT';
    const mission = copy(lead.mission);
    for (const k of Object.keys(mission)) if (mission[k] != null) provenance[`mission.${k}`] = 'COPIED_ON_SPLIT';
    const military = ensureMilitary(copy({ ...lead, military: lead.military || defaultMilitary() }));
    military.arInfo = null; // the ATO's tasking link belongs to the lead's flight
    const tofi = copy(lead.tofi || { ifrActive: false, radarService: null, separationRegime: null, changedAt: null, changedBy: null });
    if (tofi.separationRegime === 'MARSA') tofi.separationRegime = 'ATC'; // the part is in no MARSA relation
    const clearance = defaultClearance();
    for (const f of CLEARANCE_FIELDS) {
      const a = activeClearanceEntry(lead, f);
      if (a) clearance[f].entries.push({ ...copy(a), status: 'ACTIVE', at: now, by: by || null });
    }
    const timeInputs = { flightPlanDepartureUtc: (lead.timeInputs || {}).flightPlanDepartureUtc ?? null, takeoffStampedUtc: onGround ? null : ((lead.timeInputs || {}).takeoffStampedUtc ?? null) };
    const flightData = {
      flightDataId, rev: 1, identity, filed, clearance,
      assigned: copy(lead.assigned),
      military, trackRef: null,
      airspace: { ...copy(lead.airspace || { owner: null, changedAt: null, changedBy: null }), transitions: [] },
      comms: { ...copy(lead.comms || { workingFrequencyMhz: null, airspaceId: null, changedAt: null, changedBy: null }), transitions: [] },
      timeInputs, mission, tofi, provenance,
      createdAt: now, updatedAt: now, updatedBy: by || null,
    };
    this._flightDataList.set(flightDataId, flightData);
    if (field) {
      const w = this.setClearance(flightDataId, field, { value: assignment.value }, { by });
      if (!w.ok) { // pre-validated above; never expected. Leave nothing behind.
        this._flightDataList.delete(flightDataId);
        this._codeAllocator.release(minted);
        return w;
      }
    }
    return { ok: true, flightData };
  }

  /**
   * Sets how many aircraft a formation's flight data stands for (a split shrinks the lead, a join grows it). Not a
   * flight-plan amendment, so `updatedAt` stays (the AMENDMENT_INSIDE_30MIN obligation reads it). Bumps `rev`.
   */
  setFormationSize(flightDataId, size, { by } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    if (!Number.isInteger(size) || size < 1) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'a formation has at least one aircraft' };
    flightData.identity.flightSize = size;
    flightData.rev += 1;
    flightData.updatedBy = by || null;
    this._wrote(flightDataId, ['identity.flightSize']); // an undone split or join puts the size back (docs/adr/0100)
    return { ok: true, flightData };
  }

  /**
   * Marks the flight data of a joiner void (docs/adr/0099 §2): a field, never a deletion; the archiver removes it with its
   * last Strip. `into` is the lead's flight data id.
   */
  voidFlightData(flightDataId, { reason = 'JOINED', into = null, by = null } = {}) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return { ok: false, reason: 'NOT_FOUND' };
    flightData.voided = { reason, into, at: this._clock.now(), by: by || null };
    flightData.rev += 1;
    this._wrote(flightDataId, ['voided']); // an undone join removes it: the before-image has none (docs/adr/0100)
    return { ok: true, flightData };
  }

  /**
   * Archives a finished flight's flight data (docs/adr/0082, H36): it leaves memory
   * and the snapshot. Only archiver.js calls this, and only in the sweep that
   * archived the flight data's last Strip — the flight data that never had a Strip is never
   * passed here. The code should already be free (_releaseFlightDataIfLastStrip);
   * it is released again only if this flight data still holds it, never when another
   * flight has taken it since. Idempotent.
   * @returns {boolean} whether there was flight data to archive
   */
  archiveFlightData(flightDataId) {
    const flightData = this._flightDataList.get(flightDataId);
    if (!flightData) return false;
    const code = flightData.identity && flightData.identity.beaconAssigned;
    if (code && this._codeAllocator.holderOf(code) === flightDataId) this._codeAllocator.release(code);
    this._flightDataList.delete(flightDataId);
    return true;
  }

  // ── Persistence (durable per ADR 0002) ──────────────────────────────────
  // docs/adr/0174: departureRelease holds only departure's answer. A snapshot written before it (EDCT, CALL_FOR_RELEASE,
  // CLEARANCE_VOID_TIME there) stops start-up with the flight named: no migration, state/ is strict (docs/adr/0095).
  snapshot() {
    return { flightDataList: this.getAll(), codes: this._codeAllocator.snapshot(), recentlyReleased: this._codeAllocator.recentlyReleased };
  }
  restore(data) {
    this._flightDataList = new Map((data?.flightDataList || []).map((f) => {
      // Every flight data written before docs/adr/0052 has `military: null` on disk.
      // Seeding on the way in (rather than on every read) means one place
      // knows about the old shape and nothing downstream has to — see
      // ensureMilitary() for why a null here is worse than it looks.
      ensureMilitary(f);
      ensureClearance(f); // docs/adr/0058 — flight data saved before the clearance cells existed
      if (!f.timeInputs) f.timeInputs = { flightPlanDepartureUtc: null, takeoffStampedUtc: null };
      if (f.timeInputs.takeoffStampedUtc === undefined) f.timeInputs.takeoffStampedUtc = null; // docs/adr/0076 // docs/adr/0073 — flight data saved before the time chains
      _checkRestoredRelease(f);
      return [f.flightDataId, f];
    }));
    this._codeAllocator.restore(data?.codes);
    // The codes released in the last hour survive a restart. An older snapshot's `codeCursor` (docs/adr/0081's rotating
    // cursor) is accepted and ignored; the next save drops it.
    this._codeAllocator.restoreRecentlyReleased(data?.recentlyReleased);
  }
}

module.exports = {
  FlightDataStore, deriveEquipmentSuffix, WRITABLE_PATHS, VOID_DEADLINE_MINUTES, DEPARTURE_RELEASE_STATES,
  EDCT_WINDOW_MINUTES, CALL_FOR_RELEASE_BEFORE_MINUTES, CALL_FOR_RELEASE_AFTER_MINUTES,
  TRACK_DEGRADATION_FLAGS, AIRSPACE_OWNERS, RADAR_SERVICE_STATES, SEPARATION_REGIMES, MAX_FREE_TEXT,
  ORDNANCE_STATES, ALERT_STATUSES, MILITARY_WRITABLE_FIELDS, defaultMilitary,
  ensureClearance, parseAltitudeFt, parseAltitude, parseSpeed, formatAltitudeBlock, isAltitudeLimit, parseHeadingDeg, activeClearanceEntry,
  normalizeMtrValue, OBSERVED_PATHS, TOFI_MONITOR_PATHS, 
};
