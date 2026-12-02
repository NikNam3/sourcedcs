'use strict';
import { getActingPositions } from '../efsp-ws.js';
import { positionsWithRole, roleOf } from '../facility-topology.js';
import { ROLES } from '../roles.js';
import { getReleaseAirfield, lastSwitchChanges } from './release-store-client.js';
import { noticeAudience } from './release-rules.js';

// A runway's release switch moved (crc-sync docs/adr/0174, DES-RELEASE-2 §3.2; H189: the server's revert to AUTO when the
// last release Position leaves is the same change): one grey line per runway end to the field's tower and CD, e.g.
// "LTAG RWY 23 releases on request". The latest change of an end replaces its line; a click dismisses it. Not shown to a
// controller at a release Position of the field (they set it, or see the switch row).

const MODE_TEXT = { ON_REQ: 'releases on request', AUTO: 'releases automatic' };
let _lines = []; // { key, text }

/** The line for one change. */
export function switchNoticeText(change) {
  return `${change.airportIcao} RWY ${change.runwayEnd} ${MODE_TEXT[change.mode] || change.mode}`;
}

/** Reads the switch changes of the delta just applied and keeps the ones this controller is told. */
export function noteSwitchChanges(changes = lastSwitchChanges(), acting = getActingPositions()) {
  let moved = false;
  for (const c of changes || []) {
    const audience = noticeAudience(getReleaseAirfield(c.facilityId), acting, { roleOf, positionsWithRole, cdRole: ROLES.CD });
    if (!audience) continue;
    const key = `${c.airportIcao}/${c.runwayEnd}`;
    _lines = [..._lines.filter(l => l.key !== key), { key, text: switchNoticeText(c) }];
    moved = true;
  }
  if (moved) _render();
}

export function releaseNoticeLines() { return _lines.map(l => ({ ...l })); }

export function dismissReleaseNotice(key) {
  _lines = _lines.filter(l => l.key !== key);
  _render();
}

function _render() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('efsp-release-notice');
  if (!el) return;
  el.innerHTML = '';
  el.hidden = _lines.length === 0;
  for (const l of _lines) {
    const line = document.createElement('div');
    line.className = 'efsp-release-notice-line';
    line.dataset.releaseNotice = l.key;
    line.textContent = l.text;
    line.title = 'Click to dismiss';
    line.addEventListener('click', () => dismissReleaseNotice(l.key));
    el.appendChild(line);
  }
}

export function _resetReleaseNoticeForTest() { _lines = []; }
