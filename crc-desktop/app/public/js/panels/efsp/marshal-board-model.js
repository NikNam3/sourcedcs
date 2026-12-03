'use strict';

// The recovery board's rows, from what the client already holds (crc-sync docs/adr/0114; mockup docs/mockups/marshal-stack-panel.html).
// A leaf: it imports nothing, so node:test imports it directly and no panel module has to be loaded to test the rules.
//
// No arithmetic of the recovery lives here. Angels, DME and EAT come from the server's hull view; this module only chooses
// the order they are listed in and which table a flight is in. crc-sync docs/adr/0156: every arrival is on this board from
// STACK to its drop, in its own Case's table (a flight keeps the Case it was given); there is no fuel rule. Colour is the
// dark-cockpit rule (memory feedback_dark_cockpit_ui): grey while in order, amber for a flight past its EAT that has not
// pushed and for a clearance changed and not yet passed, which the server marks. Nothing here tells the controller what to do.

const KLB = 1000;

/** The kinds, in landing order: the ones on the approach first, then the commenced, then the holding. */
export const KIND_RANK = Object.freeze({ charlie: 0, pattern: 0, approach: 0, comm: 1, hold: 2 });

/** A recovery state's kind (crc-sync authority/strip-types/cv-recovery.js). */
export const KIND_OF_STATE = Object.freeze({
  STACK: 'hold', COMMENCED: 'comm', FINAL_APPROACH: 'approach', DIRTY: 'approach', BULLSEYE: 'approach', CV_PATTERN: 'pattern',
  // Case I has no pattern (crc-sync docs/adr/0157): a flight PriFly has cleared to land is its own kind.
  SIGNAL_CHARLIE: 'charlie',
});

/** Fuel in thousands of pounds, one decimal; '' when none was typed. */
export function fuelText(lb) {
  return Number.isFinite(lb) ? (lb / KLB).toFixed(1) : '';
}

/** The EAT minute as the board shows it: the minute of the hour, two digits. '' when there is no EAT. */
export function eatMinuteText(ms) {
  return Number.isFinite(ms) ? String(new Date(ms).getUTCMinutes()).padStart(2, '0') : '';
}

/** `2041:48Z` for an epoch ms (the board's clock). */
export function clockText(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}Z`;
}

/**
 * The rows of the board, in landing order (next to land at the top), split by the flight's Case.
 *
 * @param {object} a
 * @param {object} a.view          the hull view of the carrier shown (carrier-focus.js `focusedCarrier()`)
 * @param {object[]} a.strips      every Strip the client holds (the live CV_RECOVERY ones of that carrier's Facility are
 *   picked out here: a Strip's `facilityId`; DES-ROLES §4.3a, another carrier's Strips are never on this board)
 * @param {(id:string)=>object|null} a.flightDataOf
 * @param {(strip:object)=>{bearingDeg:number, rangeNm:number}|null} [a.posOf]  true bearing and range from the ship to the
 *   flight's contact, or null (an unbound Case I flight has none)
 * @param {number} a.now           the mission clock, ms
 * @returns {{rows:object[], caseI:object[], sequenced:object[], vacancies:object[], toGo:number, holding:number}}
 */
export function buildBoard({ view, strips, flightDataOf, posOf, now }) {
  const entries = new Map();
  for (const [stackId, list] of Object.entries((view && view.derived) || {})) {
    for (const e of list || []) entries.set(e.flightDataId, { ...e, stackId });
  }
  const rows = [];
  const facilityId = view && view.facilityId;
  for (const s of strips || []) {
    if (!s || s.state === 'DROPPED' || s.stripType !== 'CV_RECOVERY' || !s.flightDataId) continue;
    if (facilityId && s.facilityId && s.facilityId !== facilityId) continue;
    const kind = KIND_OF_STATE[s.state];
    if (!kind) continue;
    const entry = entries.get(s.flightDataId) || null;
    const fd = flightDataOf ? flightDataOf(s.flightDataId) : null;
    const identity = (fd && fd.identity) || {};
    const carrier = (fd && fd.military && fd.military.carrier) || {};
    const pos = posOf ? posOf(s) : null;
    const row = {
      flightDataId: s.flightDataId,
      stripId: s.stripId,
      ownerPositionId: s.ownerPositionId,
      state: s.state,
      kind,
      caseValue: entry && entry.caseValue ? entry.caseValue : null,
      side: carrier.sideNumber || identity.callsign || '',
      callsign: identity.callsign || '',
      type: identity.aircraftType || '',
      fuelLb: Number.isFinite(carrier.lowStateLb) ? carrier.lowStateLb : null,
      angels: entry ? entry.angels : null,
      angelsSet: !!(entry && entry.angelsSet),
      marshalDme: entry && entry.marshalDme != null ? entry.marshalDme : null,
      dmeSet: !!(entry && entry.dmeSet),
      slot: entry ? entry.stackIndex : null,
      eatUtc: entry && entry.pushTimeUtc != null ? entry.pushTimeUtc : null,
      eatSet: !!(entry && entry.eatSet),
      pushWindowEndUtc: entry && entry.pushWindowUtc ? entry.pushWindowUtc[1] : null,
      pushedAtUtc: entry && entry.pushedAtUtc != null ? entry.pushedAtUtc : null,
      // the angels / EAT changed and not yet passed to the pilot, as the server keeps them (docs/adr/0115)
      unpassed: entry && Array.isArray(entry.unpassed) ? entry.unpassed : [],
      bearingDeg: pos && Number.isFinite(pos.bearingDeg) ? pos.bearingDeg : null,
      dme: pos && Number.isFinite(pos.rangeNm) ? pos.rangeNm : null, // live range from the ship (the graphic, the order)
      inStack: !!entry,
    };
    row.late = row.kind === 'hold' && row.eatUtc != null && Number.isFinite(now) && now > (row.pushWindowEndUtc ?? row.eatUtc);
    rows.push(row);
  }
  rows.sort(compareLanding);
  const seqOf = (list) => list.forEach((r, i) => { r.seq = i + 1; });
  const caseI = rows.filter((r) => r.caseValue === 'I');
  const sequenced = rows.filter((r) => r.caseValue !== 'I');
  seqOf(caseI); seqOf(sequenced);
  let nextHold = null;
  for (const r of sequenced) if (r.kind === 'hold' && (nextHold === null || r.slot < nextHold.slot)) nextHold = r;
  if (nextHold) nextHold.next = true;
  // Vacant slots below the top of the Case II/III stack (a flight left and nobody closed up, decisions H28).
  const main = (view && view.derived && view.derived.MAIN) || [];
  const taken = new Set(main.map((e) => e.stackIndex));
  const top = Math.max(-1, ...main.map((e) => e.stackIndex));
  const vacancies = [];
  for (const slot of (view && view.slots && view.slots.MAIN) || []) {
    if (slot.stackIndex < top && !taken.has(slot.stackIndex)) vacancies.push({ slot: slot.stackIndex, angels: slot.angels, marshalDme: slot.marshalDme });
  }
  const holding = rows.filter((r) => r.kind === 'hold' || r.kind === 'comm').length;
  return { rows, caseI, sequenced, vacancies, toGo: rows.length, holding };
}

/** Landing order: on the approach by DME (nearest first), then the commenced by when they left, then the holding by slot. */
export function compareLanding(a, b) {
  const ra = KIND_RANK[a.kind];
  const rb = KIND_RANK[b.kind];
  if (ra !== rb) return ra - rb;
  if (ra === 0) return (a.dme ?? 99) - (b.dme ?? 99) || (a.side < b.side ? -1 : 1);
  if (ra === 1) return (a.pushedAtUtc ?? 0) - (b.pushedAtUtc ?? 0) || (a.slot ?? 0) - (b.slot ?? 0);
  return (a.slot ?? 0) - (b.slot ?? 0);
}

// ── the clearance marks (amber until passed) ─────────────────────────────

/**
 * Which of a row's angels / EAT show amber. The marks are the server's (crc-sync docs/adr/0115): the stack entry's `unpassed`,
 * shared by every Marshal controller and kept across a reload. The server decides what counts as a change; this only reads it.
 * `enabled` is this controller's setting (`marshalMarkChanged`): off, nothing shows amber here, and the marks stay on the server.
 */
export function marksOf(row, { enabled = true } = {}) {
  const u = enabled && row && row.kind === 'hold' && Array.isArray(row.unpassed) ? row.unpassed : [];
  return { angels: u.includes('angels'), eat: u.includes('eat') };
}

/**
 * The stack op for "the new clearance was passed" (the Marshal clicked the row), or null when this controller sees nothing to
 * pass. It names the angels and EAT as shown, so the server refuses it if they changed again before the click.
 */
export function passClearanceOp(row, { enabled = true } = {}) {
  const m = marksOf(row, { enabled });
  if (!m.angels && !m.eat) return null;
  return { kind: 'PassClearance', flightDataId: row.flightDataId, angels: row.angels, eatUtc: row.eatUtc };
}

// ── typed in the panel (crc-sync docs/adr/0137, live test U22) ────────────

/**
 * The fuel typed in the FUEL cell as the Strip's LOW ST Block (C12, `lowStateLb`), or null when it is not a figure. Fuel is spoken
 * in thousands of pounds ("4.8", CV NATOPS 6.4.13.2), so a figure under 100 is thousands; a larger one is pounds. Empty clears it.
 */
export function fuelBlockOp(text) {
  const t = String(text == null ? '' : text).trim();
  if (t === '') return { kind: 'SetBlock', blockId: 'C12', value: '' };
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  return { kind: 'SetBlock', blockId: 'C12', value: String(Math.round(v < 100 ? v * KLB : v)) };
}

/** The stack op for angels typed in the ANG cell (crc-sync docs/adr/0156): a whole number, or empty to use the slot's. */
export function setAngelsOp(row, text) {
  const t = String(text == null ? '' : text).trim();
  if (t !== '' && !/^\d{1,2}$/.test(t)) return null;
  return { kind: 'SetAngels', flightDataId: row.flightDataId, angels: t === '' ? null : Number(t) };
}

/** The stack op for the holding fix DME typed in the DME cell (Case II/III): a whole number, or empty to use the slot's. */
export function setDmeOp(row, text) {
  const t = String(text == null ? '' : text).trim();
  if (t !== '' && !/^\d{1,2}$/.test(t)) return null;
  return { kind: 'SetDme', flightDataId: row.flightDataId, dme: t === '' ? null : Number(t) };
}

/** The stack op for an EAT typed in the EAT cell: a Zulu HHMM the server dates on the mission clock, or empty to use the slot's. */
export function setEatOp(row, text) {
  const t = String(text == null ? '' : text).trim();
  if (t !== '' && !/^\d{4}$/.test(t)) return null;
  return { kind: 'SetEat', flightDataId: row.flightDataId, eat: t === '' ? null : t };
}

// ── drag to re-sequence ───────────────────────────────────────────────────

/**
 * The slot to Move a dragged HOLD row to when it is dropped on another HOLD row: the target's slot, so the dragged flight takes
 * it and the target (and everyone up to the first vacancy) moves up one (the server's `Move`). Dropping on itself, on a row that
 * is not holding, or anywhere else is no move. Dropping below the last holding row is the next free slot at the top.
 */
export function dropSlot(rows, draggedId, targetId) {
  const dragged = rows.find((r) => r.flightDataId === draggedId);
  if (!dragged || dragged.kind !== 'hold' || draggedId === targetId) return null;
  if (targetId === null) {
    const top = Math.max(...rows.filter((r) => r.slot != null).map((r) => r.slot));
    return dragged.slot === top ? null : top + 1;
  }
  const target = rows.find((r) => r.flightDataId === targetId);
  if (!target || target.kind !== 'hold') return null;
  return target.slot;
}

// ── the header: the last flight in the stack (the human's layout, 2026-11-09) ─────────────

/** What the header reads with nobody in the stack: the first fix, angels 6, EAT minute 00 (Case I: angels 2). */
export const HEADER_DEFAULTS = Object.freeze({ dme: 21, angels: 6, eatText: '00', caseIAngels: 2 });

/**
 * The figures the header reads: those of the LAST flight in the stack (the one just checked in, whose clearance the Marshal
 * reads out): its holding DME, angels, EAT minute and the approach lane it was told. With nobody in the stack, the defaults
 * (21, 6, 00) and the lane the first check-in will be told (the first staffed lane in feed order). Case I: the last
 * flight's angels, else 2.
 *
 * @param {object} view                      the hull view
 * @param {(positionId:string)=>boolean} [isStaffed]
 * @param {string[]} [lanes]                 the carrier's approach lanes in feed order (carrier-lanes.js)
 * @returns {{angels:number|null, dme:number|null, eatText:string, lane:string|null}}
 */
export function headerFigures(view, isStaffed = () => true, lanes = []) {
  const caseValue = view && view.recoveryCase ? view.recoveryCase.value : null;
  const derived = (view && view.derived) || {};
  const lastOf = (list) => (list || []).reduce((m, e) => (Number.isInteger(e.stackIndex) && (!m || e.stackIndex > m.stackIndex) ? e : m), null);
  if (caseValue === 'I') {
    const last = lastOf(derived.CASE_I);
    return { angels: last ? last.angels : HEADER_DEFAULTS.caseIAngels, dme: null, eatText: '', lane: null };
  }
  const last = lastOf(derived.MAIN);
  if (last) {
    // the lane it was told is on its stored stack entry (the record the view carries), not a derived figure
    const stored = ((view.stacks && view.stacks.MAIN && view.stacks.MAIN.entries) || []).find((e) => e.flightDataId === last.flightDataId);
    return { angels: last.angels, dme: last.marshalDme, eatText: eatMinuteText(last.pushTimeUtc), lane: (stored && stored.lane) || null };
  }
  // the server feeds the first staffed lane in feed order (carrier-store.js laneFor): a rule, not a pick among equals
  const lane = lanes.find(id => isStaffed(id)) || null;
  return { angels: HEADER_DEFAULTS.angels, dme: HEADER_DEFAULTS.dme, eatText: HEADER_DEFAULTS.eatText, lane };
}

/**
 * The header line, as key/value parts in order, every one separated by a single space when drawn:
 * `CVN-72 CASE III CV-1 BRC 082M FB 073M ALTIMETER 30.06 MARSHAL 270 21NM ANG 6 EAT 04 APPR 15`. Case I has no marshal
 * fix, EAT or approach: `… ALTIMETER 30.06 ANG 2`. An unknown value is a dash. `buttons` is the carrier's
 * `{ <lane>: button }` (its facility file's approachButtons).
 * @returns {{k:string, v:string, id:string}[]}
 */
export function headerParts({ hullId, caseValue, lanesText, brcText, fbText, altimeterInHg, radialText, next, buttons = {} }) {
  const dash = (v) => (v == null || v === '' ? '—' : String(v));
  const parts = [
    { k: '', v: dash(hullId), id: 'hull' },
    { k: 'CASE', v: dash(caseValue), id: 'case' },
    { k: '', v: dash(lanesText), id: 'approach' },
    { k: 'BRC', v: dash(brcText), id: 'brc' },
    { k: 'FB', v: dash(fbText), id: 'fb' },
    { k: 'ALTIMETER', v: Number.isFinite(altimeterInHg) ? altimeterInHg.toFixed(2) : '—', id: 'altimeter' },
  ];
  if (caseValue !== 'I') {
    parts.push({ k: 'MARSHAL', v: dash(radialText ? radialText.replace(/[MTG]$/, '') : ''), id: 'radial' });
    parts.push({ k: '', v: next && Number.isFinite(next.dme) ? `${next.dme}NM` : '—', id: 'next-dme' });
  }
  parts.push({ k: 'ANG', v: dash(next && next.angels), id: 'next-angels' });
  if (caseValue !== 'I') {
    parts.push({ k: 'EAT', v: dash(next && next.eatText), id: 'next-eat' });
    parts.push({ k: 'APPR', v: dash(next && next.lane ? buttons[next.lane] : null), id: 'next-appr' });
  }
  return parts;
}

// ── the EAT a flight checking in from the MARSHAL panel is given (the human's rule, 2026-11-09) ────────────

const ARC_NM = 20;          // the arc it flies to the marshal radial
const GROUND_NM_PER_MIN = 5; // 300 kt
const SPARE_MIN = 5;

/**
 * minutes = ((range - 20) + 2π·20·(Δradial / 360)) / 5 + 5: in to 20 nm, round the 20 nm arc to the marshal radial, at 5 nm a
 * minute, and five minutes to spare. The EAT is that far from now, rounded up to the minute, and always after the latest EAT
 * already in the stack (at least a minute after it). Δradial is the smaller angle between the flight's radial from the ship
 * and the marshal radial (both true). Inside 20 nm the run-in counts nothing.
 * @returns {number} epoch ms, a whole minute
 */
export function checkInEatUtc({ rangeNm, radialDeg, marshalRadialDeg, nowMs, latestEatUtc = null }) {
  const diff = Math.abs(((radialDeg - marshalRadialDeg) % 360 + 540) % 360 - 180);
  const minutes = (Math.max(0, rangeNm - ARC_NM) + 2 * Math.PI * ARC_NM * (diff / 360)) / GROUND_NM_PER_MIN + SPARE_MIN;
  const atMinute = (ms) => Math.ceil(ms / 60_000) * 60_000;
  let eat = atMinute(nowMs + minutes * 60_000);
  if (Number.isFinite(latestEatUtc) && eat <= latestEatUtc) eat = atMinute(latestEatUtc + 60_000);
  return eat;
}
