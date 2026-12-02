'use strict';
import { _invokeNla } from './dispatch.js';
import { nlaPress } from './nla-press.js';
import { _openReceiverPickPopover } from './popovers/receiver-pick.js';

// One press for every NLA button: the Strip's (strip-view.js) and the MARSHAL board's row (marshal-panel.js). The press
// model is bay/nla-press.js's (ADR 0172 §3): several receivers (`strip.nla.transferChoices`) open the receiver pick,
// anchored on the button, and send nothing; otherwise InvokeNla goes at once. §7.9: the button goes dead on the send,
// not on the ack, whether the send is the press itself or the pick's, so a slow ack lets no second InvokeNla through.

/**
 * @param {object} strip  the Strip as it is now
 * @param {HTMLButtonElement} btn  the NLA button pressed
 * @param {{send?: (op:object) => any, openPick?: Function}} [deps]  `send` sends an InvokeNla op (truthy when sent)
 * @returns {boolean} whether an op was sent by the press itself (a pick sends later, or never)
 */
export function pressNlaButton(strip, btn, { send = (op) => _invokeNla(strip, { op }), openPick = _openReceiverPickPopover } = {}) {
  if (!strip) return false;
  const dead = () => { if (btn) btn.disabled = true; };
  const press = nlaPress(strip.nla);
  if (press.pick) { openPick(strip, btn, press.pick, { onSent: dead }); return false; }
  if (!send(press.send)) return false;
  dead();
  return true;
}
