'use strict';

// The map's extended centreline (geojson.js buildExtendedCenterline) follows the airport panel's field: its mission
// airport, and its first landing end in use (runway-section.js landingEnd), in true. The end's number times ten is read
// as magnetic and crc-sync converts it, answering a facility file's end with its surveyed true heading instead
// (magnetic.js requestTrueFromMagnetic; Incirlik's 05 is 050 magnetic but 052.7 true). A typed or named magnetic value
// is never converted in the client (crc-sync docs/adr/0085). Asked again only when the field or the end changes, or
// after a new theater (forgetCenterline).

import { requestTrueFromMagnetic } from '../../magnetic.js';
import { _setAirportPanelApt, _setAirportPanelRwyTrueDeg } from '../../view-state.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';

let _key = null;
let _req = 0;

/** @param {object|null} apt the field's mission airport @param {string|null} end its landing end in use (`LTAG/23`) */
export function noteCenterline(apt, end) {
  const key = apt && end ? `${apt.name} ${end}` : null;
  if (key === _key) return;
  _key = key;
  const req = ++_req;
  _setAirportPanelApt(apt);
  _setAirportPanelRwyTrueDeg(null);
  markEfspChanged('map');
  if (key === null) return;
  const magDeg = Number(end.split('/')[1].slice(0, 2)) * 10;
  requestTrueFromMagnetic(magDeg, apt.lat, apt.lon, end).then((t) => {
    if (req !== _req) return; // a newer field or end replaced it
    _setAirportPanelRwyTrueDeg(t);
    markEfspChanged('map');
  });
}

/** A new theater: the next noteCenterline asks crc-sync again. */
export function forgetCenterline() { _key = null; }
