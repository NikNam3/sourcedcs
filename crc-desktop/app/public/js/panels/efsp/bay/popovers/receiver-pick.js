'use strict';
import { getEfspStrip } from '../../efsp-state.js';
import { allFacilityIds, facilityOfPosition } from '../../facility-topology.js';
import { _invokeNla } from '../dispatch.js';
import { nlaPickOp, transferChoiceTargets } from '../nla-press.js';
import { openPopover, _sendFromPopover } from '../popover-portal.js';
import { chooseFacility, choosePosition, targetPickerModel } from '../target-picker.js';
import { buildTargetPicker } from '../target-picker-view.js';

// The NLA's receiver pick (ADR 0172 §3): a transfer with several receivers (`strip.nla.transferChoices`) opens this
// instead of sending. It is the coordination popover's box and the one receiver picker (bay/target-picker.js, the
// human's ruling): a Facility select when the choices span several, then a receiver select, nothing preselected, and
// one send button, dead until a receiver is chosen. Escape or a click outside closes it and sends nothing (the portal).
// A choice the topology does not know is listed under bay/nla-press.js's UNKNOWN_FACILITY, never dropped.

let _handle = null;

/** The send button's text: "Hand to GC2", or "Hand to …" before a pick. */
export function receiverPickSendLabel(positionId) { return `Hand to ${positionId || '…'}`; }

/**
 * Opens the pick for `strip`'s NLA, anchored on its NLA button. `choices` is the press model's `pick`; `onSent` is
 * called once the pick has sent its InvokeNla (bay/nla-button.js makes the NLA button dead then, §7.9).
 */
export function _openReceiverPickPopover(strip, anchorEl, choices, { onSent = null } = {}) {
  if (_handle) _handle.close();
  const popover = document.createElement('div');
  popover.className = 'efsp-coordinate-popover efsp-receiver-pick-popover';
  popover.dataset.testid = 'nla-receiver-pick';

  let chosen = {};
  const model = () => targetPickerModel(transferChoiceTargets(choices, facilityOfPosition), chosen, allFacilityIds());
  const picker = buildTargetPicker(popover, {
    onFacility: (f) => { chosen = chooseFacility(chosen, f); refresh(); },
    onPosition: (p) => { chosen = choosePosition(chosen, p); refresh(); },
    positionTestId: 'nla-receiver',
  });

  const sendBtn = document.createElement('button');
  sendBtn.className = 'efsp-coordinate-send-btn';
  function refresh() {
    const m = model();
    picker.showModel(m);
    sendBtn.disabled = !m.sendEnabled;
    sendBtn.textContent = receiverPickSendLabel(m.selected && m.selected.positionId);
  }
  refresh();
  sendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const target = model().selected;
    if (!target) return;
    // F-107: the Strip as it is now. A pick its current NLA no longer offers sends nothing.
    const current = getEfspStrip(strip.stripId) || strip;
    const op = nlaPickOp(current.nla, target.positionId);
    if (!op) return;
    if (_sendFromPopover(popover, sendBtn, (onAck) => _invokeNla(current, { op, onAck })) && onSent) onSent();
  });
  popover.appendChild(sendBtn);

  _handle = openPopover({ el: popover, anchor: anchorEl, strip, onClose: () => { _handle = null; } });
}
