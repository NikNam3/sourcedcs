'use strict';

// The one selected strip, shared by the strip panel, the command line and the scope (STATE-MODEL-PLAN-S3 Task 5). It is
// a strip as one hat sees it: the same flight may stand on the panel once per hat. A strip that went (ended, handed off
// and gone from the hat's sections) is no longer selected, and stays unselected when it comes back.

import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { sectionAt } from './flight-store.js';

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

/** @returns {{ id: string, hat: string }|null} */
export function selectedStrip() {
  if (_selected && !sectionAt(_selected.id, _selected.hat)) _selected = null;
  return _selected && { ..._selected };
}
