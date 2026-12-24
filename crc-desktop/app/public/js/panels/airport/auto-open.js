'use strict';

// When the airport panels open and close by themselves (docs/adr/0205): one opens as the controller takes a Position with an airfield's radar
// (Tower, Approach), all close as the last airfield is given up. Between the two the controller's own choice stands: closed stays closed, and one
// opened as Ground stays open. A lost link or a restart is neither: the Positions this window holds say what was taken, not the frames.

import { isDockPanelOpen, toggleDockPanel } from '../../dock-handle.js';
import { getActiveRadars } from '../../picture.js';
import { onEfspChanged } from '../efsp/efsp-change-bus.js';
import { facilityOfPosition, facilityTopology, hasTopology } from '../efsp/facility-topology.js';
import { getSignedOnPositions } from '../efsp/signed-on-state.js';

let _answered = new Set(); // the Positions held with an airfield's radar the panel was opened for, or was not to be
let _hadField = false;

/** After a `coverage` message. A Position the server names and this window never took (a restart found it still signed on) opens nothing. */
export function openForNewRadars() {
  const held = getSignedOnPositions();
  const granting = new Set(getActiveRadars().filter(r => r.type === 'airport').flatMap(r => r.grantedBy ?? []));
  const taken = [...granting].some(p => held.includes(p) && !_answered.has(p));
  _answered = new Set([...[..._answered].filter(p => held.includes(p)), ...granting]);
  if (taken && !isDockPanelOpen('airport')) toggleDockPanel('airport', true, { preserveFocus: true });
}

function closeWithoutField() {
  if (!hasTopology()) return;
  const facilities = new Set(getSignedOnPositions().map(facilityOfPosition));
  const hasField = facilityTopology().some(f => facilities.has(f.facilityId) && f.airports?.length > 0);
  if (_hadField && !hasField) toggleDockPanel('airport', false);
  _hadField = hasField;
}
onEfspChanged(['positions', 'snapshot'], closeWithoutField);
