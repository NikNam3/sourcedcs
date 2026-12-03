/* The shipped coordination Bays as the snapshot's descriptors, each with `view: 'coordination'` as the server lane's S7
   (ROLES-PLAN-S6) ships them: read from crc-sync/config's facility files (every Bay whose id ends `-coordination`, the
   files' convention), so a client test that renders a Strip in one sees the Bay the client reads its view from. After S7
   the files carry the view themselves and this adds it only where it already is. */
import fs from 'node:fs';
import path from 'node:path';

const CONFIG = path.join(import.meta.dirname, '../../../crc-sync/config');

export function shippedCoordinationBays() {
  const out = [];
  for (const f of fs.readdirSync(CONFIG).filter(n => /^efsp-facility-.*\.json$/.test(n))) {
    const file = JSON.parse(fs.readFileSync(path.join(CONFIG, f), 'utf8'));
    for (const [positionId, bays] of Object.entries(file.bays || {})) {
      for (const b of bays) {
        if (b.view === 'coordination' || b.bayId.endsWith('-coordination')) out.push({ ...b, positionId, facilityId: file.facility, view: 'coordination' });
      }
    }
  }
  return out;
}
