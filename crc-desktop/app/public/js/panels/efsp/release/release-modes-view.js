'use strict';
import { sendEfspReleaseMutation } from './release-send.js';

// The per-airfield switch row (crc-sync docs/adr/0174, DES-RELEASE-2 §3.2, mockup scene 1): "LTAG RELEASES  RWY 05 AUTO |
// ON REQ  ...". One segmented pair per runway end; pressing the other half sends SetReleaseMode. Grey: it is a setting,
// not a problem. Shown only where release-rules.js `showsSwitchRow` says (a split tower), drawn by release-section.js.

const MODE_LABEL = { AUTO: 'AUTO', ON_REQ: 'ON REQ' };

/** @param {object} airfield the wire's airfield; @param {string} positionId the release Position acting; @param {boolean} live */
export function buildReleaseModesRow(airfield, positionId, live) {
  const row = document.createElement('div');
  row.className = 'efsp-release-modes';
  row.dataset.releaseAirfield = airfield.airportIcao;
  const name = document.createElement('b');
  name.textContent = `${airfield.airportIcao} RELEASES`;
  row.appendChild(name);
  for (const end of airfield.runwayEnds || []) {
    const cell = document.createElement('span');
    cell.className = 'efsp-release-end';
    cell.dataset.runwayEnd = end;
    cell.appendChild(document.createTextNode(`RWY ${end} `));
    const seg = document.createElement('span');
    seg.className = 'efsp-release-seg';
    const current = (airfield.modes || {})[end] || 'AUTO';
    for (const mode of ['AUTO', 'ON_REQ']) {
      const b = document.createElement('button');
      b.textContent = MODE_LABEL[mode];
      b.dataset.mode = mode;
      if (mode === current) b.classList.add('on');
      b.disabled = !live;
      if (mode !== current && live) {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          b.disabled = true;
          sendEfspReleaseMutation(positionId, { kind: 'SetReleaseMode', airportIcao: airfield.airportIcao, runwayEnd: end, mode }, {
            onAck: (ack) => { if (!ack.ok) b.disabled = false; return false; },
          });
        });
      }
      seg.appendChild(b);
    }
    cell.appendChild(seg);
    row.appendChild(cell);
  }
  return row;
}
