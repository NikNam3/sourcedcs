'use strict';

// The carrier picker (crc-sync DES-ROLES §4.3a): one grey row at the head of a carrier panel, shown only when there is
// more than one carrier to choose from (carrier-focus.js). One carrier: nothing is drawn. Several and none picked: the
// row reads "pick a carrier" and the panel under it shows nothing else; a pick is kept for every carrier panel.

import { carrierChoices, focusedCarrier, setCarrierFocus } from './carrier-focus.js';

/** The picker row, or null when there is nothing to choose. */
export function carrierPickerEl() {
  const choices = carrierChoices();
  if (choices.length < 2 || typeof document === 'undefined') return null;
  const focus = focusedCarrier();
  const row = document.createElement('div');
  row.className = 'carrier-picker';
  const select = document.createElement('select');
  select.className = 'carrier-picker-select';
  select.dataset.carrierPicker = 'select';
  select.title = 'the carrier these panels are for';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'pick a carrier';
  select.appendChild(none);
  for (const v of choices) {
    const o = document.createElement('option');
    o.value = v.hullId;
    const label = v.hull && v.hull.label;
    o.textContent = label && label !== v.hullId ? `${v.hullId} ${label}` : v.hullId;
    if (focus && focus.hullId === v.hullId) o.selected = true;
    select.appendChild(o);
  }
  select.value = focus ? focus.hullId : '';
  select.addEventListener('change', () => setCarrierFocus(select.value || null));
  row.appendChild(select);
  return row;
}

const _hosts = new WeakMap(); // anchor element -> its picker host

/**
 * Draws the picker just above `anchor` (a panel's first element), in a host made once per anchor; an open list is left
 * alone. Returns true when a picker is shown.
 */
export function drawCarrierPickerBefore(anchor) {
  if (!anchor || !anchor.parentNode || typeof document === 'undefined') return false;
  let host = _hosts.get(anchor);
  if (!host || !host.isConnected) {
    host = document.createElement('div');
    host.className = 'carrier-picker-host';
    anchor.parentNode.insertBefore(host, anchor);
    _hosts.set(anchor, host);
  }
  if (host.contains(document.activeElement)) return !!host.firstChild;
  host.innerHTML = '';
  const picker = carrierPickerEl();
  if (picker) host.appendChild(picker);
  return !!picker;
}
