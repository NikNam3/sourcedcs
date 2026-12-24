'use strict';

// The one selected strip, shared by the strip panel, the command line and the scope (STATE-MODEL-PLAN-S3 Task 5). It is
// a strip as one hat sees it: the same flight may stand on the panel once per bay (strip-bays.js), and within one its hat is
// the one it is worked as now. When the strip goes because the flight
// went to another of the controller's own hats, the selection goes with it (one person works on). Otherwise a strip that
// went (ended, handed to somebody else) is no longer selected, and stays unselected when it comes back.

import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { flightHats, flightRecord, sectionAt } from './flight-store.js';
import { hatInBay } from './strip-bays.js';

let _selected = null; // { id, hat }

export function selectStrip(id, hat) {
  if (_selected?.id === id && _selected.hat === hat) return;
  _selected = { id, hat };
  markEfspChanged('selection');
}

export function clearSelection() {
  if (!_selected) return;
  _selected = null;
  markEfspChanged('selection');
}

/** The own hat that has the flight now: the only one that shows it, of several the one in control; or null. */
function hatNow(id) {
  const hats = flightHats().filter(h => sectionAt(id, h));
  if (hats.length === 1) return hats[0];
  const holder = flightRecord(id)?.facts.control.values.holder;
  return hats.includes(holder) ? holder : null;
}

/** @returns {{ id: string, hat: string }|null} */
export function selectedStrip() {
  if (_selected) {
    const hat = hatInBay(_selected.id, _selected.hat) ?? hatNow(_selected.id);
    _selected = hat && { id: _selected.id, hat };
  }
  return _selected && { ..._selected };
}
