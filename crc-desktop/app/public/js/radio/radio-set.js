'use strict';

// The radio set (docs/adr/0158 §2): the panel's radios as a pure function of four inputs, passed in, never read here:
//  - `staffed`: the Positions this session is signed on at, `[{ facilityId, positionId, observer }]` in staffing order
//    (S-RADIO-1 RQ14: Primary and Observer; an Observer's radios are receive-only and unlinked);
//  - `rows`: the station frequency rows (panels/efsp/frequency-state.js, ADR 0131/0171), each naming the Positions that work it;
//  - the two guards, always 243.000 UHF and 121.500 VHF, each its own radio, linked to nothing by default;
//  - `manual`: the controller's manual radios `[{ id, label, mhz, modulation }]` (radio-prefs.js; AM or FM, RQ18);
//  - `intercom`: the controller's intercom `{ unitId }`, or null/false when there is none (H183). Its own kind and
//    modulation `INTERCOM`, identity `INTERCOM`, no frequency (`mhz` null: the engine owns its SRS tuning), never linked.
// A Position's radio in a band is its first row in that band, in row order (crc-sync's: the facility file's
// positionServices order, then by key). Further rows of the band stay in the FREQUENCIES panel. A row outside both bands gets no
// radio (`rowsWithoutRadio`), nor does a Position with no row (`positionsWithoutRow`); the panel notes both in grey.
//
// SRS slots (RQ13): the engine tunes one SRS slot per distinct frequency and modulation, 11 at most. Past 11, the
// overflow radios get `conflict: NO_SLOT_CONFLICT`, in the order guards, the intercom, Position radios, manual radios.
//
// The output is the contract with the radio engine (docs/parallel/radio/README.md, amended by S-RADIO-1):
// `{ radios: [{ id, kind, positionId, band, mhz, modulation, label, groupId, conflict, receiveOnly }], groups: [...] }`,
// `kind` POSITION | GUARD | MANUAL | INTERCOM, `modulation` AM | FM | INTERCOM (H183).

import { bandOf } from './bands.js';
import { NO_SLOT_CONFLICT, SRS_SLOTS, assignLinkGroups } from './link-groups.js';

export const MODULATIONS = Object.freeze(['AM', 'FM']);
export const GUARDS = Object.freeze([
  Object.freeze({ band: 'UHF', mhz: 243.0 }),
  Object.freeze({ band: 'VHF', mhz: 121.5 }),
]);
const BAND_ORDER = ['UHF', 'VHF'];

export function positionRadioId(positionId, band) { return `POSITION:${positionId}:${band}`; }
export function guardRadioId(band) { return `GUARD:${band}`; }
export function manualRadioId(id) { return `MANUAL:${id}`; }
export const INTERCOM_RADIO_ID = 'INTERCOM';

/** A staffed Position's own frequency rows: its Facility's rows whose `positions` name it, in row order. */
export function positionRowsOf(rows, { facilityId, positionId }) {
  return (rows || []).filter(r => r && r.facilityId === facilityId && Array.isArray(r.positions) && r.positions.includes(positionId));
}

/** `<Position> <service>`, or the Position alone when the service is named after it. */
function positionLabel(positionId, row) {
  return row.service && row.service !== positionId ? `${positionId} ${row.service}` : positionId;
}

function uniqueStaffed(staffed) {
  const seen = new Set(); // a Position listed twice still has one radio per band
  return (staffed || []).filter(s => s && !seen.has(s.positionId) && seen.add(s.positionId));
}

/** One radio per band per staffed Position: its first row in each band. An Observer's are receive-only. */
export function positionRadios(staffed = [], rows = []) {
  const out = [];
  for (const s of uniqueStaffed(staffed)) {
    const own = positionRowsOf(rows, s);
    for (const band of BAND_ORDER) {
      const row = own.find(r => bandOf(r.mhz) === band);
      if (!row) continue;
      out.push({
        id: positionRadioId(s.positionId, band), kind: 'POSITION', positionId: s.positionId,
        band, mhz: row.mhz, modulation: 'AM', label: positionLabel(s.positionId, row), receiveOnly: !!s.observer,
      });
    }
  }
  return out;
}

/** The staffed Positions' rows outside both bands: valid in the table, but no radio. */
export function rowsWithoutRadio(staffed = [], rows = []) {
  return uniqueStaffed(staffed).flatMap(s => positionRowsOf(rows, s).filter(r => bandOf(r.mhz) === null));
}

/** The staffed Positions with no frequency row at all (RQ15): `[{ facilityId, positionId }]`. */
export function positionsWithoutRow(staffed = [], rows = []) {
  return uniqueStaffed(staffed).filter(s => positionRowsOf(rows, s).length === 0).map(s => ({ facilityId: s.facilityId, positionId: s.positionId }));
}

export function guardRadios() {
  return GUARDS.map(g => ({
    id: guardRadioId(g.band), kind: 'GUARD', positionId: null,
    band: g.band, mhz: g.mhz, modulation: 'AM', label: `GUARD ${g.band}`, receiveOnly: false,
  }));
}

/** The controller's manual radios. One outside both bands is kept, with `band` null. */
export function manualRadios(manual = []) {
  return manual.filter(m => m && m.id != null && Number.isFinite(m.mhz)).map(m => ({
    id: manualRadioId(m.id), kind: 'MANUAL', positionId: null,
    band: bandOf(m.mhz), mhz: m.mhz, modulation: MODULATIONS.includes(m.modulation) ? m.modulation : 'AM',
    label: m.label ? String(m.label) : 'MANUAL', receiveOnly: false,
  }));
}

/** The intercom, when the controller has one (H183). */
export function intercomRadios(intercom) {
  if (!intercom) return [];
  return [{
    id: INTERCOM_RADIO_ID, kind: 'INTERCOM', positionId: null,
    band: null, mhz: null, modulation: 'INTERCOM', label: 'INTERCOM', receiveOnly: false,
  }];
}

/** The SRS slot a radio takes: one per distinct frequency (to the kHz) and modulation; the intercom its own. */
export function slotKeyOf(radio) { return radio.kind === 'INTERCOM' ? 'INTERCOM' : `${Math.round(radio.mhz * 1000)}/${radio.modulation}`; }

/** Sets `conflict: NO_SLOT_CONFLICT` on the radios past the 11th distinct slot, guards first, then the rest in order. */
export function assignSlots(radios, slots = SRS_SLOTS) {
  const first = ['GUARD', 'INTERCOM', 'POSITION'];
  const order = [...first.flatMap(k => radios.filter(r => r.kind === k)), ...radios.filter(r => !first.includes(r.kind))];
  const used = new Set();
  const refused = new Set();
  for (const r of order) {
    const key = slotKeyOf(r);
    if (used.has(key)) continue;
    if (used.size < slots) used.add(key);
    else refused.add(r.id);
  }
  return radios.map(r => ({ ...r, conflict: refused.has(r.id) ? NO_SLOT_CONFLICT : null }));
}

/**
 * The whole radio set. The radios come in the order Position radios, guards, manual radios, the intercom, which is also the
 * precedence of the one-frequency-per-group rule. `groups` and `membership` are the controller's (radio-prefs.js).
 */
export function buildRadioSet({ staffed = [], rows = [], manual = [], intercom = null, groups = [], membership = {} } = {}) {
  const radios = assignSlots([...positionRadios(staffed, rows), ...guardRadios(), ...manualRadios(manual), ...intercomRadios(intercom)]);
  return assignLinkGroups(radios, { groups, membership });
}
