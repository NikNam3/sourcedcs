'use strict';
import { releaseLineModel } from './release-text.js';

// "Released, not yet airborne" (crc-sync docs/adr/0174, DES-RELEASE-2 §3.4-3.5, mockup scene 3): one grey line per
// released flight, amber once its void time has passed (the authority to depart is gone, JO 7110.65 ¶4-3-4 h). A tap
// reopens it as a card (release again, or HOLD to take the release back). A line goes by itself when the flight is
// airborne (the server closes the request).

/** @param {object[]} requests the lines (release-rules.js linesAt); @param {(flightDataId:string)=>void} onReopen */
export function buildReleaseLines(requests, now, onReopen) {
  if (!requests.length) return null;
  const box = document.createElement('div');
  box.className = 'efsp-release-lines';
  const head = document.createElement('div');
  head.className = 'efsp-release-head';
  head.textContent = 'Released, not yet airborne';
  box.appendChild(head);
  for (const r of requests) {
    const m = releaseLineModel(r, now);
    const line = document.createElement('div');
    line.className = `efsp-release-line${m.attn ? ' efsp-release-attn' : ''}`;
    line.dataset.releaseLine = r.flightDataId;
    line.title = 'Reopen: release again, or hold';
    const parts = [['b', m.acid], ['span', m.runway], ['span', m.restrictions], ['span', m.voidText], ['span', m.when]];
    for (const [tag, text] of parts) {
      const el = document.createElement(tag);
      el.textContent = text;
      line.appendChild(el);
    }
    line.lastChild.className = 'efsp-release-when';
    line.addEventListener('click', () => onReopen(r.flightDataId));
    box.appendChild(line);
  }
  return box;
}
