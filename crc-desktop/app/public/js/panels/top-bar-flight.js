'use strict';

// The top bar's cell with the selected flight's callsign.

import { onEfspChanged } from './efsp/efsp-change-bus.js';
import { flightRecord } from './flight/flight-store.js';
import { selectedStrip } from './flight/selection.js';

export function initFlightCell() {
  const cell = document.getElementById('bar-flight');
  const draw = () => { const at = selectedStrip(); cell.textContent = (at && flightRecord(at.id)?.callsign) || ''; };
  onEfspChanged(['selection', 'flights', 'snapshot'], draw);
  draw();
}
