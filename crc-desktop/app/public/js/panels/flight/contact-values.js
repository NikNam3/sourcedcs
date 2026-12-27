'use strict';

// The values of a contact's opened label as this controller may change them (docs/adr/0203): which, the popup of each, and a heading drawn on
// the map. Each is an entry on the contact's strip, as if typed.

import { kinematics } from '../../geo.js';
import { routeAheadOf } from '../../maps/route-times.js';
import { history, tracks } from '../../picture.js';
import { contactFacts, hatOf } from './contact-facts.js';
import { threes } from './fact-text.js';
import { factsOfField, fieldEntry, openFieldEditor } from './field-editor.js';
import { flightByTrack, flightRecord, openRequestsFor, optionsAt } from './flight-store.js';
import { openHandoffMenu } from './handoff-menu.js';
import { sendTyped } from './strip-actions.js';
import { beingSent, SEND } from './strip-menu.js';
import { fixList, hasSteps, stepList } from './value-list.js';

/** The values that say whose the flight is: whose words their menu has, in this order, and whether what waits for my answer is in it. */
const MENUS = { callsign: { facts: ['control', ...SEND.filter(f => f !== 'control')], asked: true }, next: { facts: ['control'], asked: false },
  release: { facts: [], asked: true } };

const stripOf = (record) => { const hat = record && hatOf(record); return hat ? { id: record.id, hat } : null; };
const writable = ({ id, hat }, facts) => facts.some(fact => optionsAt(id, hat)?.[fact]?.writable);
const waits = ({ id, hat }) => openRequestsFor(id).some(r => r.to === hat);

/** May this controller do something with the value of a flight (its record, or null)? The server's answer. */
export function mayEditFlight(record, field) {
  const strip = stripOf(record);
  if (!strip) return false;
  const menu = MENUS[field];
  if (!menu) return writable(strip, factsOfField(field));
  return (menu.asked && waits(strip)) || (writable(strip, menu.facts) && !beingSent(strip.id));
}

export const mayEditContact = (trackId, field) => mayEditFlight(flightByTrack(String(trackId)), field);

/** Where a list of levels or speeds starts: what was assigned, else what the aircraft does. */
function nearNow(record, field) {
  const { assigned, speedText } = contactFacts(record), trackId = record.bindings.track;
  if (field === 'speed') return Number(/\d{3}/.exec(speedText)?.[0] ?? kinematics(history.get(String(trackId)) ?? []).speedKt);
  return (assigned?.altFt ?? tracks.get(String(trackId))?.altitude?.ft ?? 0) / 100;
}

function listOf(record, field) {
  if (hasSteps(field)) return stepList(field, nearNow(record, field));
  return field === 'direct' ? fixList(() => routeAheadOf(record.bindings.track)) : null;
}

/** Opens the value's popup at `box` (client pixels). @returns {boolean} false when there is nothing to open any more */
export function editFlightValue(record, field, box, onClose, refused = null) {
  const strip = stripOf(record);
  if (!strip) return false;
  const anchor = { getBoundingClientRect: () => box, ownerDocument: box.ownerDocument }; // the map's own window
  const now = () => flightRecord(record.id);
  const stays = () => mayEditFlight(now(), field); // handed on meanwhile: closed
  if (MENUS[field]) openHandoffMenu(strip, anchor, { ...MENUS[field], first: now().ahead?.position ?? null, stays, onClose });
  else openFieldEditor(strip, field, anchor, { list: listOf(record, field), refused, stays, onClose });
  return true;
}

export const editContactValue = (trackId, ...how) => editFlightValue(flightByTrack(String(trackId)), ...how);

/** A heading drawn on the map. Refused, its popup opens where the button was let go and says why. */
export async function turnContact(trackId, heading, box) {
  const record = flightByTrack(String(trackId));
  const strip = stripOf(record);
  if (!strip) return;
  if (contactFacts(record).assigned.hdg === heading) return; // assigned already
  const text = fieldEntry('heading', threes(heading));
  const ack = await sendTyped(strip.hat, strip.id, text);
  if (!ack.ok) editContactValue(trackId, 'heading', box, () => {}, { text, ack });
}
