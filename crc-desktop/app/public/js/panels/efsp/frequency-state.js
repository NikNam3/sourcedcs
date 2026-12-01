'use strict';

// The station frequencies on the client (crc-sync docs/adr/0131, 0171): the rows crc-sync sends in the snapshot's
// `frequencies` and in each `efsp-frequency-delta` (one Facility's rows, whole; `facilityId: null` is OTHER), the answer's
// state, the Facilities' frequency owners, and the pure model the FREQUENCIES panel draws. It imports nothing, so
// node:test imports it directly. Nothing here is stored anywhere but memory: the SOT keeps the frequencies.
//
// A row (crc-sync service-frequencies.js): `{ facilityId, kind: 'SERVICE'|'SFA', key, owner, service, mhz, setAt, setBy,
// positions, rackId?, use?, state }`, keyed `<owner>/<service>`; `positions` are the Positions that work it,
// an SFA row carries its Rack and use. The server decides; the input check here mirrors the SOT's channel rule,
// sot/src/domains/frequencies/channel.ts (sot/tests/frequency-channel-parity.test.ts holds the two to each other), so a
// typo is answered at once, before a round trip. An ATIS row is read-only here: the APRT panel is its only editor (crc-sync
// atis-frequencies.js), which keeps the VHF band rule.

// An airport's ATIS services (crc-sync atis-frequencies.js's isAtisKey): set only through APRT.
const ATIS_SERVICES = Object.freeze(['ATIS', 'ATIS-VHF']);

let _rows = [];
let _state = 'NONE'; // the answer's: OK, OLD (a kept one, the SOT unreachable) or NONE (no answer)
let _owners = {};    // facilityId -> its frequencyOwners, in file order (the snapshot's frequencyOwnersByFacility)

const STATES = ['OK', 'OLD', 'NONE'];
const copy = (r) => ({ ...r, positions: Array.isArray(r.positions) ? [...r.positions] : [] });

/** The snapshot: its rows, state and owners replace everything this client held. */
export function replaceFrequencyRows(rows, { state, owners } = {}) {
  _rows = Array.isArray(rows) ? rows.map(copy) : [];
  _state = STATES.includes(state) ? state : 'NONE';
  _owners = owners && typeof owners === 'object' ? Object.fromEntries(Object.entries(owners).map(([f, o]) => [f, [...(o || [])]])) : {};
}

/** An `efsp-frequency-delta`: that Facility's rows (OTHER's with `facilityId` null), whole, and the answer's state. */
export function applyFrequencyDelta(msg) {
  if (!msg || !Object.hasOwn(msg, 'facilityId') || !Array.isArray(msg.frequencies)) return;
  const facilityId = msg.facilityId ?? null;
  _rows = [..._rows.filter(r => (r.facilityId ?? null) !== facilityId), ...msg.frequencies.map(copy)];
  if (STATES.includes(msg.state)) _state = msg.state;
}

/** Every row (no argument), or one Facility's (`null`: OTHER's). */
export function getFrequencyRows(facilityId) {
  if (facilityId === undefined) return [..._rows];
  return _rows.filter(r => (r.facilityId ?? null) === facilityId);
}

/** OK, OLD or NONE. */
export function getFrequencyState() { return _state; }

/** A Facility's frequency owners (the snapshot's), in file order. */
export function getFrequencyOwners(facilityId) { return [...(_owners[facilityId] || [])]; }

/** The Facilities the snapshot named owners for, in file order. */
export function frequencyFacilityIds() { return Object.keys(_owners); }

/** One row's identity: its key. */
export function frequencyRowKey(row) { return row.key; }

/** `275.800`. */
export function frequencyText(mhz) { return Number.isFinite(mhz) ? mhz.toFixed(3) : '--'; }

/** The row's name cell: its service (`GND`, `SFA-2`). */
export function frequencyRowName(row) { return row.service; }

/** Who works it: the Positions (`GC LC`), on an SFA row its Rack and use (`freq-2 ROTATION`). */
export function frequencyRowWho(row) {
  if (row.kind === 'SFA') return `${row.rackId} ${String(row.use).replace(/_/g, ' ')}`;
  return (row.positions || []).join(' ');
}

/** An airport's ATIS row (`ATIS`, `ATIS-VHF`): read-only here, set on the APRT panel. */
export function isAtisRow(row) { return !!row && ATIS_SERVICES.includes(row.service); }

/** SET: every row but an ATIS one. */
export function isFrequencyEditable(row) { return !!row && !isAtisRow(row); }

/**
 * REMOVE: a row no Position works and no ATIS row; on an SFA row only a SPARE (crc-sync wire/families/frequency.js,
 * sfa-frequencies.js). A Position's own service is changed, never removed.
 */
export function isFrequencyRemovable(row) {
  return isFrequencyEditable(row) && !(row.positions || []).length && (row.kind !== 'SFA' || row.use === 'SPARE');
}

/** The grey note: `Viper 1432Z` (who, and when in Zulu). Empty when the record says neither. */
export function frequencySetNote(row) {
  const t = row && row.setAt ? Date.parse(row.setAt) : NaN;
  const when = Number.isFinite(t) ? new Date(t).toISOString().slice(11, 16).replace(':', '') + 'Z' : '';
  return [row && row.setBy, when].filter(Boolean).join(' ');
}

/**
 * The panel's sections: one per Facility in file order (`owners`' order, then any other a row names), its rows grouped by
 * owner (its frequencyOwners' order, then any other); OTHER (`facilityId` null) last.
 * `[{ facilityId, owners: [{ owner, rows }] }]`. A Facility with no rows is not listed.
 */
export function frequencySections(rows = _rows, owners = _owners) {
  const order = [...Object.keys(owners || {})];
  for (const r of rows) if (r.facilityId != null && !order.includes(r.facilityId)) order.push(r.facilityId);
  const out = [];
  for (const facilityId of [...order, null]) {
    const own = rows.filter(r => (r.facilityId ?? null) === facilityId);
    if (!own.length) continue;
    const ownerOrder = [...((owners || {})[facilityId] || [])];
    for (const r of own) if (!ownerOrder.includes(r.owner)) ownerOrder.push(r.owner);
    const groups = ownerOrder.map(owner => ({ owner, rows: own.filter(r => r.owner === owner) })).filter(g => g.rows.length);
    out.push({ facilityId, owners: groups });
  }
  return out;
}

// crc-sync airspace-schema.js MIN/MAX_FREQUENCY_MHZ, facility-schema.js SFA_MIN/MAX_MHZ and the SOT's VHF airband (the
// 8.33 kHz channel names, sot/src/domains/frequencies/channel.ts). Drift-tested against it by the SOT's parity test.
export const FREQUENCY_LIMITS = Object.freeze({ min: 30, max: 400, sfaMin: 225, sfaMax: 399.975, airbandMin: 118, airbandMax: 137 });

/** Null when `mhz` is on a channel (sot/src/domains/frequencies/channel.ts channelProblem), else why not. */
export function frequencyChannelProblem(mhz) {
  const khz = Math.round(mhz * 1000);
  if (Math.abs(mhz * 1000 - khz) > 1e-6) return `${mhz} is not a whole kHz`;
  const offset = khz % 25;
  if (mhz >= FREQUENCY_LIMITS.airbandMin && mhz < FREQUENCY_LIMITS.airbandMax) {
    return [0, 5, 10, 15].includes(offset) ? null : `${mhz.toFixed(3)} is not a 25 or 8.33 kHz channel`;
  }
  return offset === 0 ? null : `${mhz.toFixed(3)} is not on the 25 kHz grid`;
}

/**
 * What the controller typed, for this row: `{ mhz }` or `{ error }`. Accepts `275.8`, `275.800`, `275,8`. The SFA pool is
 * UHF and its frequencies differ from one another (the pool's other rows are passed in `pool`).
 */
export function parseFrequencyInput(text, row, pool = []) {
  const t = String(text == null ? '' : text).trim().replace(',', '.');
  if (!/^\d{2,3}(\.\d{1,3})?$/.test(t)) return { error: 'a frequency in MHz, e.g. 275.800' };
  const mhz = Number(t);
  const L = FREQUENCY_LIMITS;
  if (row && row.kind === 'SFA') {
    if (mhz < L.sfaMin || mhz > L.sfaMax) return { error: `an SFA frequency is UHF, ${L.sfaMin} to ${L.sfaMax} MHz` };
    const other = pool.find(p => p.key !== row.key && p.mhz === mhz);
    if (other) return { error: `${frequencyText(mhz)} is already ${other.rackId}` };
  } else if (mhz < L.min || mhz > L.max) {
    return { error: `a frequency is a number from ${L.min} to ${L.max} MHz` };
  }
  const problem = frequencyChannelProblem(mhz);
  return problem ? { error: problem } : { mhz };
}

// The SOT's service rule (sot/src/domains/frequencies/validate.ts): 1 to 12 of A-Z, 0-9, -.
const SERVICE = /^[A-Z0-9-]{1,12}$/;

/**
 * What the controller typed as a new service: `{ service }` (upper case, trimmed) or `{ error }`. `taken`: the owner's
 * services. An ATIS service is never added here (crc-sync refuses it): APRT sets it.
 */
export function parseFrequencyService(text, taken = []) {
  const service = String(text == null ? '' : text).trim().toUpperCase();
  if (!SERVICE.test(service)) return { error: 'a service of 1 to 12 letters, digits or -, e.g. GND' };
  if (ATIS_SERVICES.includes(service)) return { error: `${service} is set on the APRT panel` };
  if (taken.includes(service)) return { error: `${service} is already there` };
  return { service };
}

/** The op that sets a row to `mhz` (`efsp-frequency-mutation`'s `op`). */
export function setFrequencyOp(row, mhz) { return { kind: 'SetFrequency', key: row.key, mhz }; }

/** The op that removes a row. */
export function removeFrequencyOp(row) { return { kind: 'RemoveFrequency', key: row.key }; }

/** The op that adds a frequency: `{ owner, service }`, or null for the SFA pool (crc-sync names its key). */
export function addFrequencyOp(target, mhz) {
  return target ? { kind: 'AddFrequency', key: `${target.owner}/${target.service}`, mhz } : { kind: 'AddFrequency', sfa: true, mhz };
}

/** A Facility's Position frequencies as crc-sync's positions frames carry them: `{ <Position>: [{ label, mhz }] }`. */
export function positionFrequenciesOf(rows, facilityId) {
  const out = {};
  for (const r of rows) {
    if (r.facilityId !== facilityId) continue;
    for (const p of r.positions || []) (out[p] || (out[p] = [])).push({ label: r.service, mhz: r.mhz });
  }
  return out;
}

const rackNumber = (rackId) => Number(String(rackId).replace(/^\D+/, ''));

/**
 * The SFA Bay in step with its Facility's SFA rows (crc-sync facility-config.js getAllBays, docs/adr/0117, 0171): the
 * file's Racks (`poolRackIds`) always, with no frequency when they have no record, then a Rack for every other record
 * (an added SPARE), in number order. A Rack that loses its record and is not a file Rack goes.
 */
export function sfaBayInStep(bay, rows) {
  const sfa = rows.filter(r => r.kind === 'SFA');
  const base = Array.isArray(bay.poolRackIds) ? bay.poolRackIds : (bay.rackIds || []);
  const extra = sfa.map(r => r.rackId).filter(r => !base.includes(r)).sort((a, b) => rackNumber(a) - rackNumber(b));
  const before = new Map((bay.sfaPool || []).map(p => [p.rackId, p]));
  const sfaPool = [...base, ...extra].sort((a, b) => rackNumber(a) - rackNumber(b)).map((rackId) => {
    const r = sfa.find(x => x.rackId === rackId);
    if (r) return { rackId, mhz: r.mhz, use: r.use, key: r.key };
    const was = before.get(rackId) || {};
    return { rackId, mhz: null, use: was.use, key: was.key };
  });
  return { ...bay, sfaPool, rackIds: [...base, ...extra] };
}

/** Tests only. */
export function _resetFrequencyStateForTest() { _rows = []; _state = 'NONE'; _owners = {}; }
