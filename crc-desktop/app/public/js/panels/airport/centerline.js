'use strict';

// The map's extended centrelines (geojson.js buildExtendedCenterline): one for each field an airport panel shows, its mission airport and its
// first landing end in use (runway-section.js landingEnd), in true. The end's number times ten is read as magnetic and crc-sync converts it,
// answering a facility file's end with its surveyed true heading instead (magnetic.js requestTrueFromMagnetic; Incirlik's 05 is 050 magnetic
// but 052.7 true). A typed or named magnetic value is never converted in the client (crc-sync docs/adr/0085). Each end is asked for
// until crc-sync answers, and again after a new theater (forgetCenterline).

import { requestTrueFromMagnetic } from '../../magnetic.js';
import { setCenterlines } from '../../view-state.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';

const ASK_AGAIN_MS = 5000; // crc-sync was not reachable, or does not know the variation yet

const _shown = new Map(); // panel -> { apt, end }
let _trueDeg = new Map(); // end -> its true heading, null until crc-sync answered

function publish() {
  const byEnd = new Map([..._shown.values()].map(s => [s.end, s.apt]));
  setCenterlines([...byEnd].filter(([end]) => _trueDeg.get(end) != null).map(([end, apt]) => ({ apt, trueDeg: _trueDeg.get(end) })));
  markEfspChanged('map');
}

function ask({ apt, end }) {
  const asked = _trueDeg.set(end, null);
  const magDeg = Number(end.split('/')[1].slice(0, 2)) * 10;
  requestTrueFromMagnetic(magDeg, apt.lat, apt.lon, end).then((t) => {
    if (asked !== _trueDeg) return; // another theater since
    asked.set(end, t);
    if (t !== null) publish(); else setTimeout(askAgain, ASK_AGAIN_MS, asked, end);
  });
}

function askAgain(asked, end) {
  if (asked !== _trueDeg) return;
  const line = [..._shown.values()].find(s => s.end === end);
  if (line) ask(line); else asked.delete(end); // asked for when a panel shows it again
}

/** @param {object} panel whose field it is @param {object|null} apt the field's mission airport @param {string|null} end its landing end in use (`LTAG/23`) */
export function noteCenterline(panel, apt, end) {
  const before = _shown.get(panel);
  const line = apt && end ? { apt, end } : null;
  if (before?.apt === line?.apt && before?.end === line?.end && (!line || _trueDeg.has(end))) return;
  if (line) _shown.set(panel, line); else _shown.delete(panel);
  if (line && !_trueDeg.has(end)) ask(line);
  publish();
}

/** A new theater: the next noteCenterline asks crc-sync again. */
export function forgetCenterline() { _trueDeg = new Map(); }
