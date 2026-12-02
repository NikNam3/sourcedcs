'use strict';
import { getActingPositions } from '../efsp-ws.js';
import { roleOf } from '../facility-topology.js';
import { ROLES } from '../roles.js';
import { _invokeNla } from '../bay/dispatch.js';
import { offersRequestRelease } from './release-text.js';
import { sendEfspReleaseMutation } from './release-send.js';

// The tower's two release controls on a departure Strip (crc-sync docs/adr/0174, DES-RELEASE-2 §3.4, §3.6; mockup scene
// 5): CLEARED FOR TAKEOFF beside LINE UP AND WAIT in RUNWAY_QUEUE (the server's `strip.nla.also`, a state-only sibling
// pressed as InvokeNla { toState: 'DEPARTED' }), and REQ REL, only to ask again or early. The server decides both: a
// refused CTO comes with its reason, and REQ REL follows the Strip's `release` stamp.

const ASKING_STATES = new Set(['RUNWAY_QUEUE', 'LUAW']);
export const TAKEOFF_LABEL = 'CTO';
export const TAKEOFF_TITLE = 'Cleared for Takeoff';
export const REQUEST_RELEASE_LABEL = 'REQ REL';

/** The server's takeoff sibling beside the NLA (`{ toState: 'DEPARTED', inhibited?, reason? }`), or null. */
export function takeoffSiblingOf(strip) {
  const also = strip && strip.stripType === 'DEPARTURE' && strip.nla && Array.isArray(strip.nla.also) ? strip.nla.also : [];
  return also.find(a => a && a.toState === 'DEPARTED' && !a.carrierHandoff) || null;
}

/** Whether REQ REL is on this Strip for this controller: the tower Position holding it, queued or lined up, asked nothing yet. */
export function requestReleaseOffered(strip, acting = getActingPositions()) {
  if (!strip || strip.stripType !== 'DEPARTURE' || !ASKING_STATES.has(strip.state)) return false;
  if (!acting.includes(strip.ownerPositionId) || roleOf(strip.ownerPositionId) !== ROLES.LC) return false;
  return offersRequestRelease(strip.release);
}

function _button(cls, text, title) {
  const btn = document.createElement('button');
  btn.className = cls;
  btn.textContent = text;
  if (title) btn.title = title;
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  return btn;
}

/** CTO beside LUAW, or null. Disabled with the server's reason when refused (the reason is also a line on the Strip). */
export function takeoffButton(strip) {
  const sibling = takeoffSiblingOf(strip);
  if (!sibling) return null;
  const btn = _button('efsp-sbtn efsp-sbtn-go efsp-nla-btn efsp-release-cto', TAKEOFF_LABEL, sibling.inhibited || TAKEOFF_TITLE);
  btn.dataset.nlaAlso = 'DEPARTED';
  if (sibling.inhibited) {
    btn.disabled = true;
    btn.classList.add('efsp-nla-btn-denied');
    btn.dataset.nlaReason = sibling.reason || '';
    return btn;
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (_invokeNla(strip, { op: { kind: 'InvokeNla', toState: 'DEPARTED' } })) btn.disabled = true;
  });
  return btn;
}

/** REQ REL, or null when it is not offered. */
export function requestReleaseButton(strip) {
  if (!requestReleaseOffered(strip)) return null;
  const btn = _button('efsp-sbtn efsp-release-req', REQUEST_RELEASE_LABEL, 'Ask departure for the release');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    btn.disabled = true;
    sendEfspReleaseMutation(strip.ownerPositionId, { kind: 'RequestRelease', flightDataId: strip.flightDataId }, {
      onAck: (ack) => { if (!ack.ok) btn.disabled = false; return false; },
    });
  });
  return btn;
}

/** The reason a CTO beside LUAW is refused ("held for release by AP, expect 10 min"), for the Strip's reason lines. */
export function takeoffRefusalText(strip) {
  const sibling = takeoffSiblingOf(strip);
  return sibling && sibling.inhibited ? sibling.inhibited : null;
}
