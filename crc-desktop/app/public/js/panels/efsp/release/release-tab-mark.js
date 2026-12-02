'use strict';
import { getEfspBays } from '../efsp-state.js';
import { getReleaseAirfields, getReleaseRequests } from './release-store-client.js';
import { isReleaseBay, waitingAt } from './release-rules.js';

// The Bay tab's mark for release requests waiting for an answer (crc-sync docs/adr/0174, mockup scene 2: "DEPARTURES 1"
// in amber): the only colour of a request besides its card's edge. Replaced in place on every change.

export function releaseWaitingMark(tab, bay) {
  if (!tab || typeof tab.querySelector !== 'function') return;
  const old = tab.querySelector('.efsp-tab-release');
  if (old) old.remove();
  if (!isReleaseBay(bay, getEfspBays(), getReleaseAirfields())) return;
  const n = waitingAt(getReleaseRequests(), bay.positionId);
  if (!n) return;
  const mark = document.createElement('span');
  mark.className = 'efsp-tab-release';
  mark.textContent = String(n);
  mark.title = `${n} release request${n === 1 ? '' : 's'} waiting`;
  tab.appendChild(mark);
}
