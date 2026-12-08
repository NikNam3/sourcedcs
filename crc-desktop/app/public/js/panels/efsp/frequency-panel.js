'use strict';
import { registerEfspMessage } from './efsp-message-registry.js';
import { markEfspChanged, onEfspChanged } from './efsp-change-bus.js';
import { applyEfspFrequencyDelta } from './efsp-state.js';
import { sendEfspFrequencyMutation, settleEfspAck } from './efsp-ws.js';
import { _showMutationError, refusalSentence } from './panel/refusal.js';
import { SFA_TARGET, frequencyAddLine } from './frequency-add-line.js';
import { freqActing, freqAsSelect, freqHeld } from './frequency-as.js';
import {
  addFrequencyOp, frequencyFacilityIds, frequencyRowKey, frequencyRowName, frequencyRowWho, frequencySections, frequencySetNote,
  frequencyText, getFrequencyOwners, getFrequencyRows, getFrequencyState, isFrequencyEditable, isFrequencyRemovable, parseFrequencyInput,
  parseFrequencyService, removeFrequencyOp, setFrequencyOp,
} from './frequency-state.js';

// The FREQUENCIES panel (crc-sync docs/adr/0131, 0171): the station frequencies, the SOT's records `<owner>/<service>`,
// grouped by Facility (file order), then owner; a record no Facility owns is OTHER, last and read-only. Squadron data
// shared by everyone, so its own dock panel rather than a Settings tab (Settings holds a controller's own choices).
//
// Dark cockpit (H115-H119): a grey table. A row is its service, value, the Positions that work it (an SFA row its Rack
// and use) and a grey note, who set it and when (the SOT's wall-clock time, in Zulu). Nothing is coloured unless a
// typed value is refused, and the refusal stays in its row in amber. An answer the SOT could not renew (OLD) greys the
// values under one grey OLD per Facility; no answer at all is one grey FREQUENCIES UNAVAILABLE and nothing else.
//
// Edit in place: click the value, type, Enter sends, Escape abandons. A Facility's rows are edited only from one of its
// own Positions (crc-sync docs/adr/0138, H156 FQ-Q2 b): another Facility's only read, with no edit affordance and no
// text saying why. REMOVE only on a row no Position works (a Position's own service is changed, never removed), on an
// SFA row only a SPARE. An ATIS row is read-only, no SET and no REMOVE: the APRT panel is its editor. ADD opens one line: an owner of
// the Facility's and a service, or SFA where the Facility has a pool (crc-sync names its key); then the frequency.
//
// The ack is the outcome only: the row and its value come with the delta, before or after the ack.
//
// The airspace working and control frequencies stay in the airspace editor (they belong to the airspace record).
//
// Element references are cached in initFrequencyPanel(), never looked up per render: dockview detaches an inactive panel.

const OTHER = 'OTHER'; // the section of the records no Facility owns

let _freqListEl = null;
let _freqEmptyEl = null;
let _freqEdit = null;    // { key, text, error, fresh }: the one row being typed in, kept across the re-renders a delta causes
let _freqPending = new Set(); // row keys with a request in flight
let _freqErrors = new Map();  // row key -> a refusal not typed in (REMOVE), kept in its row until the next send
let _freqAdd = null;     // { facilityId, owner (SFA_TARGET: the SFA pool), service, mhz, error, fresh, pending }: the one add line open

function _freqEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Whether the Facility has an SFA pool (crc-sync docs/adr/0117): it has SFA rows (the snapshot carries no Bays any more). */
function _freqHasSfa(facilityId) {
  return getFrequencyRows(facilityId).some(r => r.kind === 'SFA');
}

function _freqSend(row, op) {
  const key = frequencyRowKey(row);
  const pick = freqActing(row.facilityId);
  if (!pick.positionId) { // two held and none picked: say so in the row, send nothing
    if (_freqEdit && _freqEdit.key === key) _freqEdit.error = pick.refused; else _freqErrors.set(key, pick.refused);
    renderFrequencyPanel();
    return;
  }
  const acting = pick.positionId;
  _freqPending.add(key);
  _freqErrors.delete(key);
  sendEfspFrequencyMutation(acting, row.facilityId, op, {
    onAck: (ack) => {
      _freqPending.delete(key);
      if (!ack.ok) {
        // Keep what was typed, and say why it was refused, in the row (the only amber in the panel).
        const why = refusalSentence(ack.reason, ack.detail);
        if (_freqEdit && _freqEdit.key === key) _freqEdit.error = why;
        else _freqErrors.set(key, why);
      } else if (_freqEdit && _freqEdit.key === key) {
        _freqEdit = null;
      }
      renderFrequencyPanel();
      return true;
    },
  });
  renderFrequencyPanel();
}

function _freqStartEdit(row) {
  _freqEdit = { key: frequencyRowKey(row), text: frequencyText(row.mhz), error: null, fresh: true };
  renderFrequencyPanel();
}

function _freqCommit(row, pool) {
  if (!_freqEdit) return;
  const parsed = parseFrequencyInput(_freqEdit.text, row, pool);
  if (parsed.error) { _freqEdit.error = parsed.error; renderFrequencyPanel(); return; }
  if (parsed.mhz === row.mhz) { _freqEdit = null; renderFrequencyPanel(); return; }
  _freqSend(row, setFrequencyOp(row, parsed.mhz));
}

function _freqValueCell(row, pool, canEdit) {
  const key = frequencyRowKey(row);
  const cell = _freqEl('div', 'freq-value-cell');
  if (canEdit && _freqEdit && _freqEdit.key === key) {
    const input = _freqEl('input', 'freq-input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = _freqEdit.text;
    input.setAttribute('aria-label', `${key} frequency`);
    input.addEventListener('input', () => { if (_freqEdit) { _freqEdit.text = input.value; _freqEdit.error = null; } });
    input.addEventListener('focus', () => { if (_freqEdit) _freqEdit.focused = true; });
    input.addEventListener('blur', () => { if (_freqEdit) _freqEdit.focused = false; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); _freqCommit(row, pool); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _freqEdit = null; renderFrequencyPanel(); }
    });
    cell.append(input);
    // after the row is attached (the panel builds detached, then appends). A re-render while typing (another
    // controller's change arrived) keeps the focus where it was.
    if (_freqEdit.fresh || _freqEdit.focused) {
      const select = _freqEdit.fresh;
      _freqEdit.fresh = false;
      Promise.resolve().then(() => { if (typeof input.focus === 'function') { input.focus(); if (select) input.select(); } });
    }
    return cell;
  }
  const value = _freqEl(canEdit ? 'button' : 'span', 'freq-value', frequencyText(row.mhz));
  if (canEdit) {
    value.type = 'button';
    value.title = 'Click to set';
    value.disabled = _freqPending.has(key);
    value.addEventListener('click', () => _freqStartEdit(row));
  }
  cell.append(value);
  return cell;
}

function _freqRow(row, pool, canEdit, old) {
  const key = frequencyRowKey(row);
  const line = _freqEl('div', `freq-row${old ? ' freq-row-old' : ''}`);
  line.dataset.key = key;
  line.append(_freqEl('span', 'freq-name', frequencyRowName(row)));
  line.append(_freqValueCell(row, pool, canEdit && isFrequencyEditable(row)));
  const tail = _freqEl('div', 'freq-tail');
  tail.append(_freqEl('span', 'freq-who', frequencyRowWho(row)));
  const note = frequencySetNote(row);
  if (note) tail.append(_freqEl('span', 'freq-note', note));
  if (canEdit && isFrequencyRemovable(row)) {
    const remove = _freqEl('button', 'freq-remove', 'REMOVE');
    remove.type = 'button';
    remove.title = 'Remove this frequency';
    remove.disabled = _freqPending.has(key);
    remove.addEventListener('click', () => {
      if (_freqEdit && _freqEdit.key === key) _freqEdit = null;
      _freqSend(row, removeFrequencyOp(row));
    });
    tail.append(remove);
  }
  line.append(tail);
  // A refused value's reason, under the value, across the row (the panel's only amber).
  const error = _freqEdit && _freqEdit.key === key && _freqEdit.error ? _freqEdit.error : _freqErrors.get(key);
  if (error) line.append(_freqEl('div', 'freq-error', error));
  return line;
}

// ── adding a row (docs/adr/0138, 0171) ────────────────────────────────────────────────────────────────────────

function _freqStartAdd(facilityId, owners) {
  _freqEdit = null;
  _freqAdd = { facilityId, owner: owners[0] || SFA_TARGET, service: '', mhz: '', error: null, fresh: true, pending: false };
  renderFrequencyPanel();
}

function _freqCommitAdd() {
  const a = _freqAdd;
  if (!a || a.pending) return;
  const pick = freqActing(a.facilityId);
  if (!pick.positionId) { a.error = pick.refused; renderFrequencyPanel(); return; }
  const acting = pick.positionId;
  const rows = getFrequencyRows(a.facilityId);
  let target = null;
  if (a.owner !== SFA_TARGET) {
    const parsed = parseFrequencyService(a.service, rows.filter(r => r.owner === a.owner).map(r => r.service));
    if (parsed.error) { a.error = parsed.error; renderFrequencyPanel(); return; }
    target = { owner: a.owner, service: parsed.service };
  }
  const parsed = parseFrequencyInput(a.mhz, target ? { kind: 'SERVICE', service: target.service } : { kind: 'SFA' }, rows.filter(r => r.kind === 'SFA'));
  if (parsed.error) { a.error = parsed.error; renderFrequencyPanel(); return; }
  a.pending = true;
  sendEfspFrequencyMutation(acting, a.facilityId, addFrequencyOp(target, parsed.mhz), {
    onAck: (ack) => {
      if (_freqAdd === a) {
        a.pending = false;
        if (ack.ok) _freqAdd = null; else a.error = refusalSentence(ack.reason, ack.detail);
      }
      renderFrequencyPanel();
      return true;
    },
  });
  renderFrequencyPanel();
}

// ── the panel ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The sections to draw: the rows', and an own Facility with none yet (so one can be added). */
function _freqSections() {
  const sections = frequencySections(getFrequencyRows());
  for (const facilityId of frequencyFacilityIds()) {
    if (sections.some(s => s.facilityId === facilityId) || !freqHeld(facilityId).length) continue;
    if (getFrequencyOwners(facilityId).length || _freqHasSfa(facilityId)) sections.push({ facilityId, owners: [] });
  }
  // File order, OTHER last: an empty own Facility goes where the file puts it.
  const order = frequencyFacilityIds();
  return sections.sort((x, y) => (x.facilityId === null) - (y.facilityId === null) || order.indexOf(x.facilityId) - order.indexOf(y.facilityId));
}

function _freqSection(s, old) {
  const canEdit = freqHeld(s.facilityId).length > 0;
  const box = _freqEl('div', 'freq-facility');
  box.dataset.facilityId = s.facilityId === null ? OTHER : s.facilityId;
  const head = _freqEl('div', 'freq-facility-head');
  head.append(_freqEl('div', 'freq-facility-id', s.facilityId === null ? OTHER : s.facilityId));
  if (old) head.append(_freqEl('span', 'freq-old', 'OLD'));
  if (freqHeld(s.facilityId).length > 1) head.append(freqAsSelect(s.facilityId, renderFrequencyPanel));
  const owners = getFrequencyOwners(s.facilityId);
  const hasSfa = _freqHasSfa(s.facilityId);
  if (canEdit && (owners.length || hasSfa)) {
    const add = _freqEl('button', 'freq-add', 'ADD');
    add.type = 'button';
    add.title = 'Add a frequency';
    add.disabled = !!(_freqAdd && _freqAdd.facilityId === s.facilityId);
    add.addEventListener('click', () => _freqStartAdd(s.facilityId, owners));
    head.append(add);
  }
  box.append(head);
  if (canEdit && _freqAdd && _freqAdd.facilityId === s.facilityId) box.append(frequencyAddLine(_freqAdd, {
    facilityId: s.facilityId, owners, hasSfa, onCommit: _freqCommitAdd, onRender: renderFrequencyPanel,
    onCancel: () => { _freqAdd = null; renderFrequencyPanel(); },
  }));
  const pool = getFrequencyRows(s.facilityId).filter(r => r.kind === 'SFA');
  for (const g of s.owners) {
    const group = _freqEl('div', 'freq-group');
    group.append(_freqEl('div', 'freq-group-id', g.owner));
    for (const r of g.rows) group.append(_freqRow(r, pool, canEdit, old));
    box.append(group);
  }
  return box;
}

export function renderFrequencyPanel() {
  if (!_freqListEl) return;
  const state = getFrequencyState();
  const frag = document.createDocumentFragment();
  if (state === 'NONE') {
    _freqAdd = null;
    _freqEdit = null;
    _freqEmptyEl.hidden = true;
    frag.append(_freqEl('div', 'freq-unavailable', 'FREQUENCIES UNAVAILABLE'));
    _freqListEl.replaceChildren(frag);
    return;
  }
  const sections = _freqSections();
  _freqEmptyEl.hidden = sections.length > 0;
  if (sections.length && !sections.some(s => freqHeld(s.facilityId).length)) frag.append(_freqEl('div', 'freq-readonly', 'Sign on to a Position to set frequencies.'));
  if (_freqAdd && !freqHeld(_freqAdd.facilityId).length) _freqAdd = null; // signed off meanwhile
  for (const s of sections) frag.append(_freqSection(s, state === 'OLD'));
  _freqListEl.replaceChildren(frag);
}

export function initFrequencyPanel() {
  _freqListEl = document.getElementById('frequency-list');
  _freqEmptyEl = document.getElementById('frequency-empty');
  renderFrequencyPanel();
  return { onShow: () => renderFrequencyPanel() };
}

// The family's wire handlers. A delta also moves the Positions' frequencies and the SFA Bay's pool (efsp-state.js), so
// the Bays and the Position controls redraw.
registerEfspMessage('efsp-frequency-delta', (msg) => {
  applyEfspFrequencyDelta(msg);
  renderFrequencyPanel();
  markEfspChanged('positions');
  markEfspChanged('bays');
});

registerEfspMessage('efsp-frequency-ack', (msg) => {
  if (settleEfspAck(msg)) return;
  if (!msg.ok) _showMutationError(msg.reason || 'Rejected', msg.detail, { subject: 'frequency' });
});

onEfspChanged(['snapshot', 'positions'], renderFrequencyPanel);
