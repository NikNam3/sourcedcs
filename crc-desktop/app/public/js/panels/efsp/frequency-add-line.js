'use strict';

// The FREQUENCIES panel's add line (frequency-panel.js, crc-sync docs/adr/0138, 0171): where (one of the Facility's
// frequency owners, or SFA where it has a pool, whose key crc-sync names), the service for an owner, then the frequency.
// Enter sends, Escape abandons. DOM only: what is typed lives in the panel's add state, passed in.

/** The "where" value for the SFA pool. */
export const SFA_TARGET = '';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * The add line, built from `a` (the panel's open add: `{ owner, service, mhz, error, fresh, pending, focus }`, which the
 * inputs write as they are typed in). `onCommit` sends, `onCancel` closes it, `onRender` redraws after a choice.
 */
export function frequencyAddLine(a, { facilityId, owners, hasSfa, onCommit, onCancel, onRender }) {
  const line = el('div', 'freq-add-line');
  const where = el('select', 'radio-select freq-add-where');
  where.setAttribute('aria-label', `${facilityId} new frequency's owner`);
  for (const owner of owners) where.append(Object.assign(el('option', null, owner), { value: owner }));
  if (hasSfa) where.append(Object.assign(el('option', null, 'SFA'), { value: SFA_TARGET }));
  where.value = a.owner;
  where.addEventListener('change', () => { a.owner = where.value; a.error = null; onRender(); });
  const service = el('input', 'freq-input freq-add-service');
  service.type = 'text';
  service.placeholder = 'SERVICE';
  service.value = a.service;
  service.hidden = a.owner === SFA_TARGET;
  service.setAttribute('aria-label', `${facilityId} new frequency's service`);
  service.addEventListener('input', () => { a.service = service.value; a.error = null; });
  const mhz = el('input', 'freq-input freq-add-mhz');
  mhz.type = 'text';
  mhz.inputMode = 'decimal';
  mhz.placeholder = 'MHz';
  mhz.value = a.mhz;
  mhz.setAttribute('aria-label', `${facilityId} new frequency`);
  mhz.addEventListener('input', () => { a.mhz = mhz.value; a.error = null; });
  for (const input of [where, service, mhz]) {
    input.disabled = a.pending;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onCommit(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
    });
    input.addEventListener('focus', () => { a.focus = input; });
  }
  line.append(where, service, mhz);
  if (a.error) line.append(el('div', 'freq-error', a.error));
  // Focus the first field once, and keep it on the field it was on across a re-render (the panel builds detached).
  const was = a.focus && a.focus.classList ? [...a.focus.classList].find(c => c.startsWith('freq-add-')) : null;
  const target = a.fresh ? (a.owner === SFA_TARGET ? mhz : service) : [where, service, mhz].find(i => was && i.classList.contains(was));
  a.fresh = false;
  if (target) Promise.resolve().then(() => { if (typeof target.focus === 'function') target.focus(); });
  return line;
}
