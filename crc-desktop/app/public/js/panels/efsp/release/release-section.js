'use strict';
import { getEfspBays, getEfspPosition, getEfspSelf } from '../efsp-state.js';
import { getActingPositions } from '../efsp-ws.js';
import { consolidationOf } from '../facility-topology.js';
import { missionNow } from '../../../mission-clock.js';
import { markEfspChanged } from '../efsp-change-bus.js';
import { getReleaseAirfields, getReleaseRequests } from './release-store-client.js';
import { airfieldsReleasedAt, cardsAt, isReleaseBay, linesAt, showsSwitchRow } from './release-rules.js';
import { buildReleaseModesRow } from './release-modes-view.js';
import { buildReleaseCard } from './release-card.js';
import { buildReleaseLines } from './release-lines.js';
import { releaseLineModel, waitedText } from './release-text.js';

// Departure's release section (crc-sync docs/adr/0174, DES-RELEASE-2 §3.7, mockup scenes 1-4), at the top of a release
// Position's departures Bay (release-rules.js releaseBaysOf): the switch row of each field while its tower is split, the
// request cards, then "Released, not yet airborne". Nothing at all when there is nothing to show: one controller with the
// whole stack has no row, no card and no line. bay-view.js calls renderReleaseSection once per render of a Bay.

export const RELEASE_SECTION_CLASS = 'efsp-release-section';
const reopened = new Set(); // flightDataIds whose line the controller reopened as a card (client-local)

const _isSection = (e) => !!(e && typeof e.className === 'string' && e.className.split(/\s+/).includes(RELEASE_SECTION_CLASS));
const _deps = { positionOf: getEfspPosition, consolidationOf };

function _redraw() { markEfspChanged('releases'); }

/** The section's element for `bay`, or null when it has nothing to show. */
export function buildReleaseSection(bay, { now = missionNow(), acting = getActingPositions(), self = getEfspSelf() } = {}) {
  const positionId = bay.positionId;
  const live = acting.includes(positionId);
  const selfId = self && self.controllerId;
  const requests = getReleaseRequests();
  const rows = airfieldsReleasedAt(getReleaseAirfields(), positionId).filter(a => showsSwitchRow(a, positionId, selfId, _deps));
  const cards = cardsAt(requests, positionId, reopened);
  const lines = linesAt(requests, positionId, reopened);
  if (!rows.length && !cards.length && !lines.length) return null;
  const box = document.createElement('div');
  box.className = RELEASE_SECTION_CLASS;
  box.dataset.bayId = bay.bayId;
  for (const a of rows) box.appendChild(buildReleaseModesRow(a, positionId, live));
  if (cards.length) {
    const head = document.createElement('div');
    head.className = 'efsp-release-head';
    head.textContent = 'Release requests';
    box.appendChild(head);
    const onDone = (id) => { reopened.delete(id); _redraw(); };
    for (const r of cards) box.appendChild(buildReleaseCard(r, { positionId, live, now, reopened: reopened.has(r.flightDataId), onDone, onRedraw: _redraw }));
  }
  const lineBox = buildReleaseLines(lines, now, (id) => { reopened.add(id); _redraw(); });
  if (lineBox) box.appendChild(lineBox);
  return box;
}

/** Puts the section at the top of `container` (or takes it away). Left alone while the controller types in it. */
export function renderReleaseSection(container, bay) {
  if (!container || typeof document === 'undefined') return;
  const old = [...container.children].find(_isSection) || null;
  if (!bay || !isReleaseBay(bay, getEfspBays(), getReleaseAirfields())) { if (old) old.remove(); return; }
  const active = document.activeElement;
  if (old && active && typeof old.contains === 'function' && old.contains(active) && /^input$/i.test(active.tagName || '')) return;
  _startTick();
  const fresh = buildReleaseSection(bay);
  if (!fresh) { if (old) old.remove(); return; }
  if (old) old.replaceWith(fresh);
  else if (container.firstChild) container.insertBefore(fresh, container.firstChild);
  else container.appendChild(fresh);
}

// Each second: a card's waiting time, and a line whose void time has just passed turns amber (both read the clock).
let _ticking = false;
function _startTick() {
  if (_ticking || typeof setInterval !== 'function') return;
  _ticking = true;
  const t = setInterval(() => {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    const now = missionNow();
    for (const el of document.querySelectorAll('.efsp-release-card[data-release-card]')) {
      const r = getReleaseRequests().find(x => x.flightDataId === el.dataset.releaseCard);
      const age = el.querySelector('.efsp-release-card-age');
      if (r && age) age.textContent = waitedText(r.requestedAt, now);
    }
    for (const el of document.querySelectorAll('.efsp-release-line[data-release-line]')) {
      const r = getReleaseRequests().find(x => x.flightDataId === el.dataset.releaseLine);
      if (r && releaseLineModel(r, now).attn !== el.classList.contains('efsp-release-attn')) { _redraw(); return; }
    }
  }, 1000);
  if (t && typeof t.unref === 'function') t.unref();
}

/** Is `el` the release section (bay-view.js keeps it across a render)? */
export function isReleaseSectionEl(el) { return _isSection(el); }
