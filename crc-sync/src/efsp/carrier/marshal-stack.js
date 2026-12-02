'use strict';

// The marshal stack (guide §9.12, docs/adr/0064).
//
// §9.12: "Case III — one integer drives four displayed fields." The stored
// record holds ONLY authoritative values: which flight (flightDataId) sits at which
// stack index, whether it has pushed, and — Case I only — the squadron-assigned
// altitude. The ramp time (Charlie), the marshal radial and the first fix are
// the SHIP's, not the stack's: carrier-state.js holds them with their sources
// (docs/adr/0113). Angels, marshal DME, push time (the EAT), the push window, the
// marshal radial actually flown and the expected final bearing are DERIVED, every
// time, by deriveEntry(); none of them can be stored (validateStack refuses
// them by name) and none of them has an op that writes it. That is WP7A
// acceptance bullet 2 as a property of the data, not a UI convention — the
// same move as block-map.js's resolveBlockTarget returning null for a
// `system` Block.
//
// Provenance:
//   §9.12 (binding)  — angels = 6 + stackIndex; marshalDme = angels + 15 (the
//                      first fix is 21 DME, overridable, ADR 0113); arrive
//                      ±10 s; minimum 6,000 ft; 1,000 ft separation; Case I
//                      altitudes from 2,000 ft, within 5 NM, not push-timed.
//   decisions H27    — the marshal radial is settable (by the Marshal or PriFly,
//                      carrier-state.js) and defaults to final bearing + 180. (The
//                      guide's text says "the 180 relative to BRC"; the human
//                      chose the final-bearing reciprocal, which differs by
//                      the angled-deck offset. docs/adr/0064 records it.)
//   decisions H28    — no automatic compression: removing an aircraft
//                      leaves a vacancy until the controller closes it up.
//   decisions H29    — one stack in v1, keyed by stackId.
//   [SOURCE-DEFINED] — maxIndex 19 (angels 25, DME 40); Case I angels 2..20;
//                      the 15° radial consistency tolerance; DEFAULT_STACK_ID;
//                      an insertion ripple stops at the first vacancy (a gap
//                      absorbs it, so no pilot above the gap is re-cleared).
//
// Every op is ONE call that returns the WHOLE new stack plus `changed`, the
// flightDataIds whose derived display changed, in stack order — how L17 turns one
// gesture into one delta. Ops never read the Case: the stack is the same
// stack in every Case, and only the derivation reads it, so a Case change
// needs no stack op at all. Nothing here mutates its input or throws on bad
// input; a refusal is { ok:false, reason:'VALIDATION_ERROR'|'NOT_FOUND', detail }.

const { normDeg, reciprocal, angularDiff } = require('./angles');
const { isSequencedCase, isCase } = require('./recovery-case');

// `pushedAtUtc` and `eatUtc` are written once, when the flight commences (MarkPushed), and cleared when it returns to the stack
// (BackToStack): the mission-clock moment it left its fix and the EAT it was working to then. They are FACTS OF A PAST EVENT,
// not derived values: a later ramp-time change or Delta moves a holding flight's EAT, never one that has pushed (docs/adr/0114).
// `deltaMs` is the stack's Delta (CV NATOPS 6.4.9): the delay added to every HOLDING flight's EAT.
// `unpassed` is the part of a HOLDING flight's clearance that changed and has not been passed to the pilot yet ('angels',
// 'eat'; docs/adr/0115): the server sets it (markClearanceChanges, BackToStack) and the Marshal clears it (PassClearance).
// It is shared by every Marshal controller and kept with the stack; a flight that commences or leaves takes it with it.
// `eatOverrideUtc` (docs/adr/0137, live test U22) is an EAT the Marshal assigned one HOLDING flight by hand: CV NATOPS has marshal
// control ASSIGN each aircraft its EAT (6.4.2 item 6, 6.4.4) and departures are a minute apart only "unless weather or operating
// circumstances dictate otherwise" (6.4.5). It wins over the slot's EAT until cleared, Delta moves it like every holding EAT, and it
// goes when the flight commences or returns to the stack. Present only while set (an entry without it is the slot's EAT).
// `angelsOverride` and `dmeOverride` (docs/adr/0156): the Marshal sets everything a flight is told. They win over the slot's
// value until cleared; a Case I flight's angels is only ever this (it has no slot arithmetic). Present only while set, cleared
// when the flight returns to the stack.
// `lane` (the human, 2026-11-09): the approach lane a Case II/III flight is told on initial contact (its approach button), fixed
// at check-in so a flight leaving below it does not change it. Present only once given. The lanes are the carrier file's
// (`receivers.<marshal>.CV_APP.alternate`, facility-directory feedOrder): validateStack and normalizeStack take them as `lanes`.
const ENTRY_KEYS = Object.freeze(['flightDataId', 'stackIndex', 'status', 'angelsOverride', 'dmeOverride', 'pushedAtUtc', 'eatUtc', 'unpassed', 'eatOverrideUtc', 'lane']);
const OVERRIDE_KEYS = Object.freeze(['eatOverrideUtc', 'angelsOverride', 'dmeOverride']);
const CLEARANCE_FIELDS = Object.freeze(['angels', 'eat']);
const STACK_KEYS = Object.freeze(['stackId', 'hullId', 'entries', 'deltaMs']);
const ENTRY_STATUSES = Object.freeze(['HOLDING', 'PUSHED']);
const STACK_DEFAULTS = Object.freeze({ maxIndex: 19 }); // [SOURCE-DEFINED] — L4 briefing Q4
const DEFAULT_STACK_ID = 'MAIN'; // [SOURCE-DEFINED] — decisions H29: the Case II/III stack
// docs/adr/0156: a flight keeps the Case it was given on its initial call. Case I flights hold in their own stack (the
// overhead one), so a flight's Case is the stack it is in, and a Case change moves nobody.
const CASE_I_STACK_ID = 'CASE_I';
const STACK_IDS = Object.freeze([DEFAULT_STACK_ID, CASE_I_STACK_ID]);
/** The stack a flight given this Case joins. */
function stackIdForCase(caseValue) { return caseValue === 'I' ? CASE_I_STACK_ID : DEFAULT_STACK_ID; }
/** The Case a stack's flights fly: I for the overhead stack; for MAIN the ship's Case when it is II or III, else III. */
function caseOfStack(stackId, shipCase) {
  if (stackId === CASE_I_STACK_ID) return 'I';
  return isSequencedCase(shipCase) ? shipCase : 'III';
}

// §9.12 numbers.
const MIN_ANGELS = 6;
const DME_PLUS = 15;
const PUSH_TOLERANCE_MS = 10_000;
// An assigned altitude: Case I holds "from 2,000 ft AGL"; the ceiling of 40 is a sanity bound, [SOURCE-DEFINED]. A DME 1..99.
const MIN_ASSIGNED_ANGELS = 2;
const MAX_ASSIGNED_ANGELS = 40;
const MAX_ASSIGNED_DME = 99;
const RADIAL_TOLERANCE_DEG = 15; // [SOURCE-DEFINED] — L4 briefing Q3

// Keys that are derived and must never ride on a stored entry. Named so the
// refusal can say which one it saw.
const DERIVED_KEYS = Object.freeze([
  'angels', 'marshalDme', 'pushTimeUtc', 'pushWindowUtc', 'marshalRadialDeg',
  'expectedFinalBearingDeg', 'finalBearingDeg', 'caseValue',
]);
const DERIVED_DETAIL = 'angels/DME/push time are derived from the stack index (§9.12) and cannot be set';

const STACK_OP_KINDS = Object.freeze([
  'InsertAt', 'Append', 'Move', 'Remove', 'CloseUp', 'MarkPushed', 'SetAngels', 'SetDme', 'Delta', 'BackToStack', 'PassClearance', 'SetEat',
]);

// CV NATOPS 6.4.9 (p. 6-17): "the number of minutes of delay (even increments but never less than four)".
const DELTA_MIN_MINUTES = 4;
const DELTA_MAX_MINUTES = 60; // [SOURCE-DEFINED] sanity bound; NATOPS sets none

function _fail(detail, reason = 'VALIDATION_ERROR') {
  return { ok: false, reason, detail };
}

function _isObj(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function _maxIndex(opts) {
  const m = _isObj(opts) ? opts.maxIndex : undefined;
  return Number.isInteger(m) && m >= 0 ? m : STACK_DEFAULTS.maxIndex;
}

function _validAngels(v) {
  return v === undefined || v === null || (Number.isInteger(v) && v >= MIN_ASSIGNED_ANGELS && v <= MAX_ASSIGNED_ANGELS);
}
function _validDme(v) {
  return v === undefined || v === null || (Number.isInteger(v) && v >= 1 && v <= MAX_ASSIGNED_DME);
}

// ── Shape ────────────────────────────────────────────────────────────────────

function emptyStack({ stackId = DEFAULT_STACK_ID, hullId } = {}) {
  return { stackId, hullId: hullId == null ? null : hullId, entries: [], deltaMs: 0 };
}

function _validTime(v) { return v === null || (Number.isFinite(v) && v >= 0); }
function _validUnpassed(v) {
  return Array.isArray(v) && v.every((f, i) => CLEARANCE_FIELDS.includes(f) && v.indexOf(f) === i);
}
/** The fields in their one order ('angels' before 'eat'), each once. */
function _sortFields(fields) { return CLEARANCE_FIELDS.filter((f) => fields.includes(f)); }
function _validDelta(v) { return Number.isFinite(v) && v >= 0 && v % 60_000 === 0; }

/**
 * Strict — for mutations. Refuses any entry key outside ENTRY_KEYS (derived
 * values by name), any stack key outside STACK_KEYS, duplicates, bad indices,
 * and entries out of stackIndex order. An entry's `lane` must be one of `opts.lanes` (the carrier file's feed order;
 * none given, no lane is valid).
 */
function validateStack(stack, opts = STACK_DEFAULTS) {
  const maxIndex = _maxIndex(opts);
  const lanes = _isObj(opts) && Array.isArray(opts.lanes) ? opts.lanes : [];
  if (!_isObj(stack)) return _fail('stack must be an object');
  for (const k of Object.keys(stack)) {
    if (!STACK_KEYS.includes(k)) return _fail(`unknown stack key '${k}'`);
  }
  if (typeof stack.stackId !== 'string' || !stack.stackId) return _fail('stackId must be a non-empty string');
  if (stack.hullId != null && typeof stack.hullId !== 'string') return _fail('hullId must be a string or null');
  if (!Array.isArray(stack.entries)) return _fail('entries must be an array');
  if (stack.deltaMs !== undefined && !_validDelta(stack.deltaMs)) return _fail('deltaMs must be a whole number of minutes in ms, 0 or more');
  const seenFlightData = new Set();
  let prev = -1;
  for (const e of stack.entries) {
    if (!_isObj(e)) return _fail('every entry must be an object');
    for (const k of Object.keys(e)) {
      if (DERIVED_KEYS.includes(k)) return _fail(`entry ${e.flightDataId}: '${k}' — ${DERIVED_DETAIL}`);
      if (!ENTRY_KEYS.includes(k)) return _fail(`entry ${e.flightDataId}: unknown key '${k}'`);
    }
    if (typeof e.flightDataId !== 'string' || !e.flightDataId) return _fail('entry flightDataId must be a non-empty string');
    if (seenFlightData.has(e.flightDataId)) return _fail(`flightDataId ${e.flightDataId} appears twice in the stack`);
    seenFlightData.add(e.flightDataId);
    if (!Number.isInteger(e.stackIndex) || e.stackIndex < 0 || e.stackIndex > maxIndex) {
      return _fail(`entry ${e.flightDataId}: stackIndex must be an integer 0..${maxIndex}`);
    }
    if (e.stackIndex <= prev) return _fail(`entries must be in ascending, unique stackIndex order (at ${e.flightDataId})`);
    prev = e.stackIndex;
    if (!ENTRY_STATUSES.includes(e.status)) return _fail(`entry ${e.flightDataId}: status must be one of ${ENTRY_STATUSES.join(', ')}`);
    if (!_validAngels(e.angelsOverride)) {
      return _fail(`entry ${e.flightDataId}: angelsOverride must be an integer ${MIN_ASSIGNED_ANGELS}..${MAX_ASSIGNED_ANGELS}`);
    }
    if (!_validDme(e.dmeOverride)) return _fail(`entry ${e.flightDataId}: dmeOverride must be an integer 1..${MAX_ASSIGNED_DME}`);
    if (e.pushedAtUtc !== undefined && !_validTime(e.pushedAtUtc)) return _fail(`entry ${e.flightDataId}: pushedAtUtc must be epoch ms or null`);
    if (e.eatUtc !== undefined && !_validTime(e.eatUtc)) return _fail(`entry ${e.flightDataId}: eatUtc must be epoch ms or null`);
    if (e.eatOverrideUtc !== undefined && !_validTime(e.eatOverrideUtc)) return _fail(`entry ${e.flightDataId}: eatOverrideUtc must be epoch ms or null`);
    if (e.status === 'PUSHED' && e.eatOverrideUtc != null) return _fail(`entry ${e.flightDataId}: a flight that has pushed has no EAT to assign`);
    if (e.status === 'HOLDING' && (e.pushedAtUtc != null || e.eatUtc != null)) {
      return _fail(`entry ${e.flightDataId}: a holding flight has no push time on record`);
    }
    if (e.lane !== undefined && !lanes.includes(e.lane)) return _fail(`entry ${e.flightDataId}: lane must be one of ${lanes.join(', ') || 'no lane (none configured)'}`);
    if (e.unpassed !== undefined && !_validUnpassed(e.unpassed)) {
      return _fail(`entry ${e.flightDataId}: unpassed must be a list of ${CLEARANCE_FIELDS.join(', ')}, each once`);
    }
    if (e.status === 'PUSHED' && e.unpassed && e.unpassed.length) {
      return _fail(`entry ${e.flightDataId}: a flight that has pushed has no clearance left to pass`);
    }
  }
  return { ok: true, stack };
}

/**
 * Lenient — for restore (trap T9). Drops derived and unknown keys, drops
 * entries that cannot be kept (bad flightDataId, duplicate flightDataId, an index clash or
 * out of range), sorts the rest, and reports what it dropped. Never refuses:
 * a restart that comes up with one stray key removed beats one that comes up
 * with an empty carrier. A `lane` outside `lanes` (the carrier file's feed order) is dropped from its entry, which stays.
 */
function normalizeStack(raw, { stackId = DEFAULT_STACK_ID, hullId = null, maxIndex, lanes = [] } = {}) {
  const max = _maxIndex({ maxIndex });
  const src = _isObj(raw) ? raw : {};
  const dropped = [];
  const stack = {
    stackId: typeof src.stackId === 'string' && src.stackId ? src.stackId : stackId,
    hullId: typeof src.hullId === 'string' ? src.hullId : hullId,
    entries: [],
    deltaMs: _validDelta(src.deltaMs) ? src.deltaMs : 0,
  };
  const rawEntries = Array.isArray(src.entries) ? src.entries.slice() : [];
  const cleaned = [];
  for (const e of rawEntries) {
    if (!_isObj(e) || typeof e.flightDataId !== 'string' || !e.flightDataId) {
      dropped.push({ flightDataId: _isObj(e) ? e.flightDataId ?? null : null, why: 'no flightDataId' });
      continue;
    }
    if (!Number.isInteger(e.stackIndex) || e.stackIndex < 0 || e.stackIndex > max) {
      dropped.push({ flightDataId: e.flightDataId, why: `stackIndex out of range 0..${max}` });
      continue;
    }
    const status = ENTRY_STATUSES.includes(e.status) ? e.status : 'HOLDING';
    const override = status === 'HOLDING' && Number.isFinite(e.eatOverrideUtc) && e.eatOverrideUtc >= 0 ? { eatOverrideUtc: e.eatOverrideUtc } : {};
    // A snapshot from before docs/adr/0156 named a Case I altitude `caseIAngels`: it is the same assigned altitude.
    const angels = e.angelsOverride != null ? e.angelsOverride : e.caseIAngels;
    if (angels != null && _validAngels(angels)) override.angelsOverride = angels;
    if (e.dmeOverride != null && _validDme(e.dmeOverride)) override.dmeOverride = e.dmeOverride;
    if (Array.isArray(lanes) && lanes.includes(e.lane)) override.lane = e.lane;
    cleaned.push({
      ...override,
      flightDataId: e.flightDataId,
      stackIndex: e.stackIndex,
      status,
      pushedAtUtc: status === 'PUSHED' && _validTime(e.pushedAtUtc) ? (e.pushedAtUtc ?? null) : null,
      eatUtc: status === 'PUSHED' && _validTime(e.eatUtc) ? (e.eatUtc ?? null) : null,
      unpassed: status === 'HOLDING' && _validUnpassed(e.unpassed) ? _sortFields(e.unpassed) : [],
    });
  }
  cleaned.sort((a, b) => a.stackIndex - b.stackIndex);
  const seenFlightData = new Set();
  const seenIdx = new Set();
  for (const e of cleaned) {
    if (seenFlightData.has(e.flightDataId)) { dropped.push({ flightDataId: e.flightDataId, why: 'duplicate flightDataId' }); continue; }
    if (seenIdx.has(e.stackIndex)) { dropped.push({ flightDataId: e.flightDataId, why: `stackIndex ${e.stackIndex} already taken` }); continue; }
    seenFlightData.add(e.flightDataId);
    seenIdx.add(e.stackIndex);
    stack.entries.push(e);
  }
  return { ok: true, stack, dropped };
}

// ── Derivation ───────────────────────────────────────────────────────────────

/**
 * The displayed fields of one entry, as a pure function of the entry and the recovery's inputs (carrier-state.js
 * `recoveryInputs`): the Case, the ramp time, the final bearing, the marshal radial in force and where it came from, the
 * first fix, and the two tuned durations. Returns a new, frozen object. The Case is a parameter: the stack's Case
 * (caseOfStack, docs/adr/0156), passed in by the store.
 *
 * Push time is the EAT (docs/adr/0113, CV NATOPS glossary: "the future time at which an aircraft is cleared to depart inbound
 * ... from a preassigned fix"). It is worked BACK from the ramp time: slot N is expected at the ramp N * pushSpacing after
 * the first aircraft (NATOPS 6.4.5, one minute apart), and leaves its fix `fixToRamp` earlier than that.
 *
 * All bearings are degrees TRUE (decisions H15); convert at display with angles.toMagnetic().
 */
function deriveEntry(entry, inputs = {}) {
  const { caseValue, rampTimeUtc = null, finalBearingDeg = null, marshalRadialDeg = null, marshalRadialSource = null,
    firstFixDme = null, fixToRampMs = 0, pushSpacingMs = 60_000, deltaMs = 0 } = _isObj(inputs) ? inputs : {};
  const e = _isObj(entry) ? entry : {};
  const fb = Number.isFinite(finalBearingDeg) ? normDeg(finalBearingDeg) : null;
  const base = {
    flightDataId: e.flightDataId ?? null,
    stackIndex: Number.isInteger(e.stackIndex) ? e.stackIndex : null,
    status: e.status ?? null,
    pushedAtUtc: Number.isFinite(e.pushedAtUtc) ? e.pushedAtUtc : null,
    // A stored fact, not derived: what of the clearance shown has not been passed yet (docs/adr/0115).
    unpassed: e.status === 'HOLDING' && _validUnpassed(e.unpassed) ? Object.freeze(_sortFields(e.unpassed)) : Object.freeze([]),
    caseValue: isCase(caseValue) ? caseValue : null,
    expectedFinalBearingDeg: fb, // computed in carrier-state.js, never here
  };

  if (!isSequencedCase(caseValue) || base.stackIndex == null) {
    // Case I (§9.12 rule 3): an altitude-keyed list. No DME ("within 5 NM" —
    // render "≤5 NM"), no push time ("Do not build Case I around push times"),
    // no radial (overhead holding). Angels is the Marshal-assigned value, and
    // may be null: the Strip shows "assign altitude".
    const assignedAngels = Number.isInteger(e.angelsOverride) ? e.angelsOverride : null;
    return Object.freeze({
      ...base,
      angels: assignedAngels,
      ...(assignedAngels != null ? { angelsSet: true } : {}),
      marshalDme: null,
      firstFixDme: null,
      pushTimeUtc: null,
      rampEtaUtc: null,
      pushWindowUtc: null,
      marshalRadialDeg: null,
      marshalRadialSource: null,
      minimumAltitudeOk: null,
    });
  }

  const slotAngels = MIN_ANGELS + base.stackIndex;
  // Slot 0 holds at the first fix; each slot above it is one mile and 1,000 ft higher (NATOPS 6.4.1.1: angels + 15, with the
  // base altitude 6,000 ft, is 21 DME; the first fix is the Marshal's to change, ADR 0113). The Marshal may assign either by
  // hand (docs/adr/0156): an assigned value wins until cleared.
  const angelsSet = Number.isInteger(e.angelsOverride);
  const dmeSet = Number.isInteger(e.dmeOverride);
  const angels = angelsSet ? e.angelsOverride : slotAngels;
  const marshalDme = dmeSet ? e.dmeOverride : (Number.isFinite(firstFixDme) ? firstFixDme + base.stackIndex : slotAngels + DME_PLUS);
  // A flight that has commenced keeps the EAT it worked to and the moment it left (docs/adr/0114): a later ramp-time change or
  // Delta never rewrites a push time in the past. A holding flight's EAT follows the ramp time and the stack's Delta.
  const pushed = e.status === 'PUSHED';
  const holdRampEta = Number.isFinite(rampTimeUtc) ? rampTimeUtc + base.stackIndex * pushSpacingMs + (Number.isFinite(deltaMs) ? deltaMs : 0) : null;
  const rampEtaUtc = pushed
    ? (Number.isFinite(e.pushedAtUtc) ? e.pushedAtUtc + fixToRampMs : holdRampEta)
    : holdRampEta;
  // An EAT the Marshal assigned (docs/adr/0137) wins over the slot's; Delta moves the stored value itself (delta() below).
  const assigned = !pushed && Number.isFinite(e.eatOverrideUtc) ? e.eatOverrideUtc : null;
  let pushTimeUtc = pushed && Number.isFinite(e.eatUtc) ? e.eatUtc : (rampEtaUtc == null ? null : rampEtaUtc - fixToRampMs);
  if (assigned != null) pushTimeUtc = assigned;
  const rampEta = assigned != null ? assigned + fixToRampMs : rampEtaUtc;
  const pushWindowUtc = pushTimeUtc == null
    ? null
    : Object.freeze([pushTimeUtc - PUSH_TOLERANCE_MS, pushTimeUtc + PUSH_TOLERANCE_MS]);
  const radial = normDeg(marshalRadialDeg);
  return Object.freeze({
    ...base,
    angels,
    marshalDme,
    firstFixDme: Number.isFinite(firstFixDme) ? firstFixDme : DME_PLUS + MIN_ANGELS,
    pushTimeUtc,
    rampEtaUtc: rampEta,
    pushWindowUtc,
    ...(assigned != null ? { eatSet: true } : {}),
    ...(angelsSet ? { angelsSet: true } : {}),
    ...(dmeSet ? { dmeSet: true } : {}),
    marshalRadialDeg: radial,
    marshalRadialSource: radial == null ? null : marshalRadialSource,
    minimumAltitudeOk: angels >= MIN_ANGELS,
  });
}

/** Every entry derived, in stackIndex order. A frozen array. */
function deriveStack(stack, inputs = {}) {
  const s = _isObj(stack) ? stack : {};
  const entries = Array.isArray(s.entries) ? s.entries.slice().sort((a, b) => a.stackIndex - b.stackIndex) : [];
  const withDelta = { ...(_isObj(inputs) ? inputs : {}), deltaMs: Number.isFinite(s.deltaMs) ? s.deltaMs : 0 };
  return Object.freeze(entries.map((e) => deriveEntry(e, withDelta)));
}

/**
 * §9.12: "The panel SHOULD validate internal consistency — angels + 15 = DME,
 * and marshal radial roughly reciprocal to final bearing." The derivation can
 * never break the first; this exists to catch the day someone stores a DME
 * again. The second CAN fire: the Marshal controller may set a radial
 * (decisions H27) that is far from the final bearing's reciprocal.
 * @returns {Array<{flightDataId, code, detail}>} empty when consistent
 */
function checkConsistency(derived, { radialToleranceDeg = RADIAL_TOLERANCE_DEG } = {}) {
  const list = Array.isArray(derived) ? derived : [derived];
  const out = [];
  for (const d of list) {
    if (!_isObj(d) || !isSequencedCase(d.caseValue)) continue;
    const fixOffset = Number.isFinite(d.firstFixDme) ? d.firstFixDme - MIN_ANGELS : DME_PLUS; // 15 unless the Marshal moved the first fix
    // A value the Marshal assigned is the Marshal's call (docs/adr/0156): only the slot arithmetic is checked.
    if (!d.angelsSet && !d.dmeSet && !(Number.isFinite(d.angels) && Number.isFinite(d.marshalDme) && d.angels + fixOffset === d.marshalDme)) {
      out.push({ flightDataId: d.flightDataId, code: 'DME_NOT_ANGELS_PLUS_15', detail: `angels ${d.angels} + ${fixOffset} ≠ DME ${d.marshalDme}` });
    }
    if (!(Number.isFinite(d.angels) && d.angels >= MIN_ANGELS)) {
      out.push({ flightDataId: d.flightDataId, code: 'BELOW_MINIMUM_ALTITUDE', detail: `angels ${d.angels} is below the §9.12 minimum of ${MIN_ANGELS}` });
    }
    const diff = angularDiff(d.marshalRadialDeg, reciprocal(d.expectedFinalBearingDeg));
    if (diff != null && diff > radialToleranceDeg) {
      out.push({
        flightDataId: d.flightDataId,
        code: 'RADIAL_NOT_RECIPROCAL_OF_FINAL_BEARING',
        detail: `marshal radial ${Math.round(d.marshalRadialDeg)} is ${Math.round(diff)}° from the reciprocal of final bearing ${Math.round(d.expectedFinalBearingDeg)}`,
      });
    }
  }
  return out;
}

// ── Operations ───────────────────────────────────────────────────────────────

function _copyEntries(stack) {
  return stack.entries.map((e) => ({ ...e }));
}

/** The entry without an assigned EAT (docs/adr/0137): the key is present only while one is set. */
function _withoutOverride(e) {
  const { eatOverrideUtc, ...rest } = e;
  void eatOverrideUtc;
  return rest;
}

/** The entry without anything the Marshal assigned by hand (EAT, angels, DME): a flight back in the stack starts afresh. */
function _withoutOverrides(e) {
  const out = { ...e };
  for (const k of OVERRIDE_KEYS) delete out[k];
  return out;
}

function _result(stack, entries, changedSet, extra = {}) {
  const sorted = entries.slice().sort((a, b) => a.stackIndex - b.stackIndex);
  const next = { ...stack, ...extra, entries: sorted };
  // `changed` in stack order; an flightDataId that left the stack keeps its old place.
  const order = new Map(stack.entries.map((e) => [e.flightDataId, e.stackIndex]));
  for (const e of sorted) order.set(e.flightDataId, e.stackIndex);
  const changed = [...changedSet].sort((a, b) => order.get(a) - order.get(b) || (a < b ? -1 : 1));
  return { ok: true, stack: next, changed };
}

function _highest(entries) {
  return entries.reduce((m, e) => Math.max(m, e.stackIndex), -1);
}

function _highestPushed(entries) {
  return entries.reduce((m, e) => (e.status === 'PUSHED' ? Math.max(m, e.stackIndex) : m), -1);
}

/**
 * Place `newEntry` at `index` in `entries` (which must not contain it),
 * rippling occupied slots upward until the first vacancy absorbs the shift.
 * Returns { entries, shifted } or a refusal.
 */
function _placeAt(entries, newEntry, index, maxIndex) {
  if (!Number.isInteger(index)) return _fail('stackIndex must be an integer');
  if (index < 0) return _fail('stackIndex must be ≥ 0');
  const highest = _highest(entries);
  if (index > highest + 1) {
    return _fail(`stackIndex ${index} would leave a gap — the next free slot above the stack is ${highest + 1}`);
  }
  const hp = _highestPushed(entries);
  if (index <= hp) {
    const pushed = entries.find((e) => e.stackIndex === hp);
    return _fail(`cannot place at ${index}: ${pushed.flightDataId} at ${hp} has already pushed, and renumbering it would rewrite a push time in the past`);
  }
  const byIndex = new Map(entries.map((e) => [e.stackIndex, e]));
  // The run of occupied slots starting at `index`; it ends at the first vacancy.
  const run = [];
  for (let i = index; byIndex.has(i); i++) run.push(byIndex.get(i));
  const topAfter = run.length ? run[run.length - 1].stackIndex + 1 : index;
  if (topAfter > maxIndex) {
    const top = run.length ? run[run.length - 1] : null;
    return _fail(top
      ? `the stack is full: ${top.flightDataId} at ${top.stackIndex} would move above the top slot ${maxIndex}`
      : `stackIndex ${index} is above the top slot ${maxIndex}`);
  }
  const shiftedIds = new Set(run.map((e) => e.flightDataId));
  const out = entries.map((e) => (shiftedIds.has(e.flightDataId) ? { ...e, stackIndex: e.stackIndex + 1 } : e));
  out.push({ ...newEntry, stackIndex: index });
  return { ok: true, entries: out, shifted: [...shiftedIds] };
}

function _checkFlightDataId(flightDataId) {
  return typeof flightDataId === 'string' && flightDataId.length > 0;
}

/**
 * Insert a flight at `stackIndex`. Everyone at or above moves up one slot
 * together — altitude, DME and push time as one (§9.12 rule 2) — until a
 * vacancy absorbs the ripple.
 */
function insertAt(stack, { flightDataId, stackIndex, unpassed = [] } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  if (!_checkFlightDataId(flightDataId)) return _fail('flightDataId must be a non-empty string');
  if (stack.entries.some((e) => e.flightDataId === flightDataId)) return _fail(`${flightDataId} is already in the stack — use Move to re-sequence it`);
  if (!_validUnpassed(unpassed)) return _fail(`unpassed must be a list of ${CLEARANCE_FIELDS.join(', ')}, each once`);
  const placed = _placeAt(_copyEntries(stack), { flightDataId, status: 'HOLDING', pushedAtUtc: null, eatUtc: null, unpassed: _sortFields(unpassed) }, stackIndex, _maxIndex(opts));
  if (!placed.ok) return placed;
  return _result(stack, placed.entries, new Set([flightDataId, ...placed.shifted]));
}

/** Insert at the next free slot above the highest entry. */
function append(stack, { flightDataId, unpassed = [] } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  return insertAt(stack, { flightDataId, stackIndex: _highest(stack.entries) + 1, unpassed }, opts);
}

/**
 * Re-sequence — THE cheap gesture (§9.12 rule 2). Atomically: take the entry
 * out (leaving its slot vacant, decisions H28) and place it at `toIndex`
 * with insertAt's rules and refusals. Moving DOWN renumbers exactly the
 * entries it passes (the vacancy it left absorbs the ripple).
 */
function move(stack, { flightDataId, toIndex } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status === 'PUSHED') return _fail(`${flightDataId} has already pushed and cannot be re-sequenced`);
  if (toIndex === entry.stackIndex) return _fail(`${flightDataId} is already at ${toIndex}`);
  const rest = _copyEntries(stack).filter((e) => e.flightDataId !== flightDataId);
  const placed = _placeAt(rest, { ...entry }, toIndex, _maxIndex(opts));
  if (!placed.ok) return placed;
  return _result(stack, placed.entries, new Set([flightDataId, ...placed.shifted]));
}

function _closeUpEntries(entries, gapIndex) {
  const above = entries.filter((e) => e.stackIndex > gapIndex);
  const pushed = above.find((e) => e.status === 'PUSHED');
  if (pushed) {
    return _fail(`cannot close up: ${pushed.flightDataId} at ${pushed.stackIndex} has already pushed, and renumbering it would rewrite a push time in the past`);
  }
  const ids = new Set(above.map((e) => e.flightDataId));
  return {
    ok: true,
    entries: entries.map((e) => (ids.has(e.flightDataId) ? { ...e, stackIndex: e.stackIndex - 1 } : e)),
    shifted: [...ids],
  };
}

/**
 * Take a flight out of the stack (diverted, bingo, dropped, trapped). By
 * default its slot stays VACANT and nobody above moves (decisions H28);
 * `closeUp: true` shifts every entry above the gap down one, in the same op.
 */
function remove(stack, { flightDataId, closeUp = false } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  let entries = _copyEntries(stack).filter((e) => e.flightDataId !== flightDataId);
  const changed = new Set([flightDataId]);
  if (closeUp === true) {
    const c = _closeUpEntries(entries, entry.stackIndex);
    if (!c.ok) return c;
    entries = c.entries;
    for (const id of c.shifted) changed.add(id);
  }
  return _result(stack, entries, changed);
}

/** Explicit "close up the stack" over a vacant slot: everyone above moves down one. */
function closeUp(stack, { fromIndex } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  if (!Number.isInteger(fromIndex) || fromIndex < 0) return _fail('fromIndex must be an integer ≥ 0');
  if (stack.entries.some((e) => e.stackIndex === fromIndex)) return _fail(`slot ${fromIndex} is occupied — there is no gap to close`);
  if (fromIndex > _highest(stack.entries)) return _fail(`slot ${fromIndex} is above the stack — there is nothing to close up`);
  const c = _closeUpEntries(_copyEntries(stack), fromIndex);
  if (!c.ok) return c;
  return _result(stack, c.entries, new Set(c.shifted));
}

/**
 * The flight has commenced. Status only — NOTHING is renumbered (trap T4).
 * Aircraft push bottom-up at their own times; if a push shifted everyone
 * above down a slot, every other push time would jump a minute earlier —
 * D16's drift arriving by a side door.
 */
function markPushed(stack, { flightDataId } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status === 'PUSHED') return _fail(`${flightDataId} has already pushed`);
  // The moment it left, and the EAT it was working to (the store reads both from the mission clock and the derivation):
  // kept on the entry so a later ramp-time change or Delta cannot rewrite them (docs/adr/0114).
  const pushedAtUtc = _isObj(opts) && Number.isFinite(opts.nowMs) ? opts.nowMs : null;
  const eatUtc = _isObj(opts) && Number.isFinite(opts.eatUtc) ? opts.eatUtc : null;
  // It has left its fix: whatever was not passed is moot now (docs/adr/0115).
  const entries = _copyEntries(stack).map((e) => (e.flightDataId === flightDataId ? _withoutOverride({ ...e, status: 'PUSHED', pushedAtUtc, eatUtc, unpassed: [] }) : e));
  return _result(stack, entries, new Set([flightDataId]));
}

/**
 * Back to stack (decisions H117; CV NATOPS 6.4.9 item 2 does it for commenced aircraft above 7,000 ft, here it is the Marshal's
 * manual call): a commenced flight returns to marshal at the next free slot at the TOP of the stack, the slot above the highest
 * entry. Nobody else moves. Its push time on record is cleared; the derivation gives it the EAT of its new slot.
 */
function backToStack(stack, { flightDataId } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status !== 'PUSHED') return _fail(`${flightDataId} has not commenced, so there is nothing to send back`);
  const rest = _copyEntries(stack).filter((e) => e.flightDataId !== flightDataId);
  const index = _highest(rest) + 1;
  if (index > _maxIndex(opts)) return _fail(`the stack is full: there is no slot above ${_highest(rest)}`);
  // Both its angels and its EAT are new to the pilot, whatever they read (decisions H117: "new angels/EAT marked until passed").
  rest.push(_withoutOverrides({ ...entry, stackIndex: index, status: 'HOLDING', pushedAtUtc: null, eatUtc: null, unpassed: [...CLEARANCE_FIELDS] }));
  return _result(stack, rest, new Set([flightDataId]));
}

/**
 * Delta (CV NATOPS 6.4.9, p. 6-17): "the number of minutes of delay (even increments but never less than four)". Moves the EATs
 * of the HOLDING flights by that much and nobody else: the stack's `deltaMs` grows, the derivation adds it to a holding flight's
 * EAT, and a flight that has pushed keeps the EAT on record. Each Delta adds to the last (Delta 4 then Delta 6 is ten minutes).
 * `changed` is the holding flights, TOP of the stack first: NATOPS issues the new EATs "from the latest to the earliest (i.e.,
 * top of the holding pattern to the bottom)" so no two aircraft ever hold the same EAT.
 */
function delta(stack, { minutes } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  if (!Number.isInteger(minutes) || minutes < DELTA_MIN_MINUTES || minutes % 2 !== 0) {
    return _fail(`Delta is an even number of minutes, never less than ${DELTA_MIN_MINUTES} (CV NATOPS 6.4.9)`);
  }
  if (minutes > DELTA_MAX_MINUTES) return _fail(`Delta ${minutes} is more than ${DELTA_MAX_MINUTES} minutes`);
  const holding = stack.entries.filter((e) => e.status === 'HOLDING');
  if (holding.length === 0) return _fail('nobody is holding in the stack, so there is no EAT to move');
  const total = (Number.isFinite(stack.deltaMs) ? stack.deltaMs : 0) + minutes * 60_000;
  // An assigned EAT (docs/adr/0137) is moved here, by the same minutes: the derivation does not add deltaMs to it.
  const next = { ...stack, deltaMs: total, entries: _copyEntries(stack).map((e) => (e.status === 'HOLDING' && Number.isFinite(e.eatOverrideUtc)
    ? { ...e, eatOverrideUtc: e.eatOverrideUtc + minutes * 60_000 } : e)) };
  const changed = holding.slice().sort((a, b) => b.stackIndex - a.stackIndex).map((e) => e.flightDataId);
  return { ok: true, stack: next, changed };
}

/** One override of a HOLDING flight set (`value` a number) or cleared (`value` null): SetAngels and SetDme (docs/adr/0156). */
function _setOverride(stack, flightDataId, key, value, valid, what, opts) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status !== 'HOLDING') return _fail(`${flightDataId} has commenced: it has left its fix`);
  if (value === undefined || !valid(value)) return _fail(what);
  const had = Number.isInteger(entry[key]) ? entry[key] : null;
  if (had === value) return { ok: true, stack, changed: [], unchanged: true };
  const entries = _copyEntries(stack).map((e) => {
    if (e.flightDataId !== flightDataId) return e;
    const next = { ...e };
    if (value === null) delete next[key]; else next[key] = value;
    return next;
  });
  return _result(stack, entries, new Set([flightDataId]));
}

/** SetAngels: the altitude the Marshal assigns a holding flight, any Case (null gives the slot's back; Case I has none). */
function setAngels(stack, { flightDataId, angels } = {}, opts = STACK_DEFAULTS) {
  return _setOverride(stack, flightDataId, 'angelsOverride', angels, _validAngels,
    `angels must be an integer ${MIN_ASSIGNED_ANGELS}..${MAX_ASSIGNED_ANGELS}, or nothing to use the slot's`, opts);
}

/** SetDme: the holding fix DME the Marshal assigns a Case II/III holding flight (the store refuses it in the Case I stack). */
function setDme(stack, { flightDataId, dme } = {}, opts = STACK_DEFAULTS) {
  return _setOverride(stack, flightDataId, 'dmeOverride', dme, _validDme, `the DME must be an integer 1..${MAX_ASSIGNED_DME}, or nothing to use the slot's`, opts);
}

/**
 * PassClearance (docs/adr/0115): the Marshal has passed the flight its angels and EAT as they stand, so nothing of its clearance
 * is left unpassed. The op names the values the Marshal read (`angels`, `eatUtc`, each a number or null); `opts.current` is what
 * the derivation gives now. They must agree: a clearance that changed again between the read and the click has not been passed.
 * Nothing left to pass is not a refusal (two Marshals clicked the same row): `unchanged: true`, nothing written.
 */
function passClearance(stack, { flightDataId, angels, eatUtc } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status !== 'HOLDING') return _fail(`${flightDataId} has commenced: there is no clearance in the stack to pass`);
  const num = (x) => x === null || Number.isFinite(x);
  if (!num(angels) || !num(eatUtc)) return _fail('PassClearance names the angels and EAT that were passed (a number or null each)');
  const cur = _isObj(opts) && _isObj(opts.current) ? opts.current : null;
  if (cur && (cur.angels !== angels || cur.eatUtc !== eatUtc)) {
    return _fail(`${flightDataId}'s angels or EAT changed again before it was passed: look at the row again`);
  }
  if (!entry.unpassed || entry.unpassed.length === 0) return { ok: true, stack, changed: [], unchanged: true, passed: [] };
  const passed = _sortFields(entry.unpassed);
  const entries = _copyEntries(stack).map((e) => (e.flightDataId === flightDataId ? { ...e, unpassed: [] } : e));
  return { ..._result(stack, entries, new Set([flightDataId])), passed };
}

/**
 * The server's one rule for what counts as a change to a holding flight's clearance (docs/adr/0115; the rules MARSHAL-BOARD's
 * client had, ADR 0114 decision 8). `before` and `after` are derived stacks (deriveStack) either side of one op or state
 * change. A field is marked when the flight was HOLDING both times and the value moved from one it had to another: an angels or
 * EAT that appears from nothing (the ramp time first set, a Case I altitude first typed) was never told, so it is not a change;
 * one that goes away (the ramp time cleared) leaves nothing to pass. A mark stays until passed, even if the value moves back.
 * Returns the stack with the marks added (the same object when nothing was added).
 */
function markClearanceChanges(stack, before, after) {
  const was = new Map((Array.isArray(before) ? before : []).map((d) => [d.flightDataId, d]));
  const add = new Map();
  for (const d of Array.isArray(after) ? after : []) {
    const b = was.get(d.flightDataId);
    if (!b || b.status !== 'HOLDING' || d.status !== 'HOLDING') continue;
    const fields = [];
    if (b.angels != null && d.angels != null && b.angels !== d.angels) fields.push('angels');
    if (b.pushTimeUtc != null && d.pushTimeUtc != null && b.pushTimeUtc !== d.pushTimeUtc) fields.push('eat');
    if (fields.length) add.set(d.flightDataId, fields);
  }
  let touched = false;
  const entries = stack.entries.map((e) => {
    const f = add.get(e.flightDataId);
    if (!f || e.status !== 'HOLDING') return e;
    const had = Array.isArray(e.unpassed) ? e.unpassed : [];
    const next = _sortFields([...had, ...f]);
    if (next.length === had.length) return e;
    touched = true;
    return { ...e, unpassed: next };
  });
  return touched ? { ...stack, entries } : stack;
}

/**
 * SetEat (docs/adr/0137, live test U22): the Marshal assigns one HOLDING flight an EAT by hand, or clears it (`eatUtc: null`) so the
 * flight takes its slot's EAT again. The store resolves the typed Zulu HHMM on the mission clock; `opts.otherEats` are the other
 * holding flights' EATs as derived now. Refused when another flight already holds that minute: CV NATOPS 6.4.9 issues EATs so as
 * "to preclude two aircraft having the same EAT". Setting the value it already has is no change.
 */
function setEat(stack, { flightDataId, eatUtc } = {}, opts = STACK_DEFAULTS) {
  const v = validateStack(stack, opts);
  if (!v.ok) return v;
  const entry = stack.entries.find((e) => e.flightDataId === flightDataId);
  if (!entry) return _fail(`${flightDataId} is not in the stack`, 'NOT_FOUND');
  if (entry.status !== 'HOLDING') return _fail(`${flightDataId} has commenced: its EAT is on record`);
  if (eatUtc !== null && !(Number.isFinite(eatUtc) && eatUtc >= 0)) return _fail('SetEat takes a Zulu time, HHMM, or nothing to use the slot\'s EAT');
  const minute = (ms) => Math.floor(ms / 60_000);
  const others = _isObj(opts) && Array.isArray(opts.otherEats) ? opts.otherEats : [];
  if (eatUtc !== null && others.some((t) => Number.isFinite(t) && minute(t) === minute(eatUtc))) {
    return _fail('another flight in marshal already has that EAT (CV NATOPS 6.4.9: no two aircraft share an EAT)');
  }
  const had = Number.isFinite(entry.eatOverrideUtc) ? entry.eatOverrideUtc : null;
  if (had === eatUtc) return { ok: true, stack, changed: [], unchanged: true };
  const entries = _copyEntries(stack).map((e) => {
    if (e.flightDataId !== flightDataId) return e;
    return eatUtc === null ? _withoutOverride(e) : { ...e, eatOverrideUtc: eatUtc };
  });
  return _result(stack, entries, new Set([flightDataId]));
}

const _DISPATCH = {
  InsertAt: (s, op, o) => insertAt(s, op, o),
  Append: (s, op, o) => append(s, op, o),
  Move: (s, op, o) => move(s, op, o),
  Remove: (s, op, o) => remove(s, op, o),
  CloseUp: (s, op, o) => closeUp(s, op, o),
  MarkPushed: (s, op, o) => markPushed(s, op, o),
  Delta: (s, op, o) => delta(s, op, o),
  BackToStack: (s, op, o) => backToStack(s, op, o),
  SetAngels: (s, op, o) => setAngels(s, op, o),
  SetDme: (s, op, o) => setDme(s, op, o),
  PassClearance: (s, op, o) => passClearance(s, op, o),
  SetEat: (s, op, o) => setEat(s, op, o),
};

/**
 * The dispatcher L17's store calls from apply(). Angels, DME and EAT are the slot's unless the Marshal assigns one
 * (SetAngels, SetDme, SetEat: an override, never a stored derived value); anything unknown is a VALIDATION_ERROR.
 */
function applyStackOp(stack, op, opts = STACK_DEFAULTS) {
  if (!_isObj(op) || typeof op.kind !== 'string') return _fail('op must be an object with a string kind');
  const fn = Object.prototype.hasOwnProperty.call(_DISPATCH, op.kind) ? _DISPATCH[op.kind] : null;
  if (!fn) {
    return _fail(`unknown stack op '${op.kind}' — ${DERIVED_DETAIL}; re-sequence with Move`);
  }
  return fn(stack, op, opts);
}

module.exports = {
  ENTRY_KEYS,
  STACK_KEYS,
  ENTRY_STATUSES,
  STACK_DEFAULTS,
  DEFAULT_STACK_ID,
  CASE_I_STACK_ID,
  STACK_IDS,
  stackIdForCase,
  caseOfStack,
  STACK_OP_KINDS,
  RADIAL_TOLERANCE_DEG,
  MIN_ASSIGNED_ANGELS,
  MAX_ASSIGNED_ANGELS,
  emptyStack,
  validateStack,
  normalizeStack,
  deriveEntry,
  deriveStack,
  checkConsistency,
  insertAt,
  append,
  move,
  remove,
  closeUp,
  markPushed,
  backToStack,
  delta,
  DELTA_MIN_MINUTES,
  setAngels,
  setDme,
  passClearance,
  setEat,
  markClearanceChanges,
  CLEARANCE_FIELDS,
  applyStackOp,
};
