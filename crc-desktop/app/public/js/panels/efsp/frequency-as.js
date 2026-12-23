'use strict';
import { getActingPositions } from './efsp-ws.js';
import { pickActing } from './acting-pick.js';

// Whom the FREQUENCIES panel sends an edit as (DES-ROLES §8b, ROLES-PLAN-S6 C4a): any Position held at the row's Facility
// may edit it, and the change goes as one of them, picked by acting-pick.js: the section's grey "as" select (shown only
// when two or more are held there, nothing chosen until the controller picks), else the only one, else refused in the
// row. (The Position tab clicked was the second choice; it went with the FLIGHT STRIPS panel, Task 17.) Split from frequency-panel.js.

const _as = new Map(); // facilityId -> the Position picked in the section's "as" select

/** The Positions this controller is Primary at in `facilityId` ([] for OTHER, null). */
export function freqHeld(facilityId) {
  return facilityId ? getActingPositions(facilityId) : [];
}

/** `{ positionId }` or `{ refused, choices }` for an edit of `facilityId`'s rows. */
export function freqActing(facilityId) {
  return pickActing({ held: freqHeld(facilityId), prefer: _as.get(facilityId) || null, clicked: null });
}

const _el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

/** The grey "as" select for a section where two or more are held; `onChange` redraws the panel. */
export function freqAsSelect(facilityId, onChange) {
  const sel = _el('select', 'radio-select freq-as');
  sel.title = 'The Position a change here is sent as';
  const none = _el('option', null, 'as…');
  none.value = '';
  sel.append(none);
  for (const p of freqHeld(facilityId)) { const o = _el('option', null, p); o.value = p; sel.append(o); }
  sel.value = freqActing(facilityId).positionId || '';
  sel.addEventListener('change', () => { _as.set(facilityId, sel.value || null); onChange(); });
  return sel;
}
