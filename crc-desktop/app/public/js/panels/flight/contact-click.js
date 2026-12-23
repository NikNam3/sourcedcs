'use strict';

// A click on a contact, as the strips take it (STATE-MODEL-PLAN-S3 Task 11): it gives a strip that waits for its target
// (the menu's Bind) that target, else it selects the contact's strip and puts the cursor in the command line. Accepting
// a handoff or a point-out by a click on the target is atc-scope.js's. A value of its opened label is edited in the strip field's popup.

import { bindingStrip, stopBinding } from './bind-pick.js';
import { focusCommandLine } from './command-line-view.js';
import { hatOf } from './contact-facts.js';
import { factsOfField, openFieldEditor } from './field-editor.js';
import { flightByTrack, optionsAt } from './flight-store.js';
import { sendBind } from './flight-ws.js';
import { selectStrip } from './selection.js';
import { showOutcome } from './strip-actions.js';

/** @returns {boolean} true when a strip waited for a target. Refused, it waits on; bound, bind-pick.js ends it. */
export function bindContact(trackId) {
  const strip = bindingStrip();
  if (!strip) return false;
  sendBind(strip.hat, strip.id, String(trackId)).then(ack => showOutcome(strip.id, 'BIND', ack));
  return true;
}

/** @returns {boolean} true when the contact has a strip here, which is now the selected one */
export function selectContact(trackId) {
  const record = flightByTrack(String(trackId));
  const hat = record && hatOf(record);
  if (!hat) return false;
  selectStrip(record.id, hat);
  focusCommandLine();
  return true;
}

const stripOf = (trackId) => { const record = flightByTrack(String(trackId)); const hat = record && hatOf(record); return hat ? { id: record.id, hat } : null; };

/** May this controller write the value of the contact's label (`vertical`, `heading`, `speed`, `direct`)? The server's answer. */
export function mayEditContact(trackId, field) {
  const strip = stripOf(trackId);
  return !!strip && factsOfField(field).some(fact => optionsAt(strip.id, strip.hat)?.[fact]?.writable);
}

/** Opens the value's popup at `box` (client pixels: left, right, top, bottom). */
export function editContactField(trackId, field, box) {
  const strip = stripOf(trackId);
  if (strip) openFieldEditor(strip, field, { getBoundingClientRect: () => box });
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !bindingStrip()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  stopBinding();
}, true);
