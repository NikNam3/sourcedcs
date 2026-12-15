'use strict';

// The strip waiting for a target to be bound to (STATE-MODEL-PLAN-S3 Tasks 10 and 11): the menu's Bind sets it, the next
// click on a target takes it (atc-scope.js), Esc lets it go. Over as soon as the strip has a target or is gone.

import { ORDER, markEfspChanged, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { flightRecord, sectionAt } from './flight-store.js';

let _strip = null; // { id, hat }

export const bindingStrip = () => _strip && { ..._strip };

export function startBinding(id, hat) {
  _strip = { id, hat };
  markEfspChanged('map');
}

export function stopBinding() {
  if (!_strip) return;
  _strip = null;
  markEfspChanged('map');
}

onEfspChanged(['flights', 'snapshot'], () => {
  if (_strip && (!sectionAt(_strip.id, _strip.hat) || flightRecord(_strip.id).bindings.track !== undefined)) stopBinding();
}, { order: ORDER.RESOLVE });
