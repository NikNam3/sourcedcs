'use strict';

/* The carrier for a spec or the try-out: her airspace and frequencies in the SOT, as they are to be imported (crc-sync docs/adr/0222),
   and the ship, her escorts and some jets in the fake DCS (`ships: true`, `units: true`). FACSFAC's outline is a box here: the real one is not in
   the repo. */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { SYNC_DIR } = require('./harness-env');

const helper = (name) => import(pathToFileURL(path.join(SYNC_DIR, 'tests', 'helpers', name)).href);
const FILE = path.join(SYNC_DIR, 'config', 'efsp-facility-carrier.json');
const SHIP = 'CVN72', UNIT = 'CVN-72 Abraham Lincoln';
const TYPE_OF = { CG: 'TICONDEROG', DDG: 'USS_Arleigh_Burke_IIa', SSN: 'santafe' };
const FREQUENCIES = { 'FACSFAC/CTR': 249.8, 'FACSFAC/CTR-VHF': 120.95, 'CVN-72/STRK': 270.8 };
const FL = (value) => ({ value, unit: 'FL' });
const BOX = { source: 'POLYGON', points: [[33.4, 33.1], [35.95, 33.1], [35.95, 35.85], [33.4, 35.6]] };
const LAYERS = [['FACSFAC-E', 'E', null, FL(195)], ['FACSFAC-LOW-C', 'C', FL(195), FL(205)], ['FACSFAC-C', 'C', FL(205), FL(305)]];
const AROUND = 'SYRIA-CENTER';
const MS_PER_KT = 0.514444, M_PER_NM = 1852, FT_PER_M = 3.28084;

const carrierFile = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));

const layer = ([airspaceId, airspaceClass, floor, ceiling]) => ({ airspaceId, theater: 'Syria', kind: 'JURISDICTION', name: airspaceId, controllingPositionId: 'FACSFAC',
  ownerPositionIds: ['FACSFAC'], airspaceClass, vfrService: null, floor, ceiling, geometry: BOX, excludes: [], sourceText: null });

/** The Center's record as the harness has it, with FACSFAC cut out of it or not. */
async function centerRecord(cut) {
  const { AREAS } = await helper('airspaces.mjs');
  const { origin, handSet, ...record } = AREAS.find(a => a.airspaceId === AROUND);
  return { ...record, controllingPositionId: 'LTAA15L', ownerPositionIds: ['LTAA15L'], excludes: [...record.excludes, ...cut] };
}

/** @param {(domain, item, body) => Promise} send as the website · @param {(domain, item, body) => Promise} sendAsAdmin helpers/sot.js's */
async function putCarrierRecords(send, sendAsAdmin) {
  await send('airspaces', 'all', { op: 'delete', key: `Syria/${AROUND}` });
  for (const l of LAYERS) await send('airspaces', 'all', { op: 'put', key: `Syria/${l[0]}`, record: layer(l) });
  await send('airspaces', 'all', { op: 'put', key: `Syria/${AROUND}`, record: await centerRecord(LAYERS.map(l => l[0])) });
  for (const [key, mhz] of Object.entries(FREQUENCIES)) await sendAsAdmin('frequencies', 'all', { op: 'put', key, record: { mhz } });
}

/** Takes them out again: the harness's SOT lives for the whole run. */
async function removeCarrierRecords(send, sendAsAdmin) {
  await send('airspaces', 'all', { op: 'delete', key: `Syria/${AROUND}` });
  for (const [id] of LAYERS) await send('airspaces', 'all', { op: 'delete', key: `Syria/${id}` });
  await send('airspaces', 'all', { op: 'put', key: `Syria/${AROUND}`, record: await centerRecord([]) });
  for (const key of Object.keys(FREQUENCIES)) await sendAsAdmin('frequencies', 'all', { op: 'delete', key });
}

/** The jets: two stand on deck, two circle 24 and 22 NM behind where she started. `is(ship, sec)` its place now. */
const jetsOf = ({ deckJet, offset }, start) => [
  { id: 801, name: 'PYTHON11', is: (s) => deckJet(s, -120, 28) },
  { id: 802, name: 'PYTHON12', is: (s) => deckJet(s, 60, 30) },
  { id: 803, name: 'PYTHON21', is: (_, sec) => circling(offset, start, sec, { aheadNm: -24, rightNm: 2, ft: 6000 }) },
  { id: 804, name: 'PYTHON22', is: (_, sec) => circling(offset, start, sec, { aheadNm: -22, rightNm: -1, ft: 7000 }) },
];

const CIRCLE = { radiusNm: 2.5, kt: 250 };
function circling(offset, ship, sec, { aheadNm, rightNm, ft }) {
  const turned = sec * CIRCLE.kt / 3600 / CIRCLE.radiusNm; // left hand
  const [ahead, right] = [aheadNm + CIRCLE.radiusNm * Math.cos(turned), rightNm - CIRCLE.radiusNm * Math.sin(turned)];
  return { ...offset(ship, ahead * M_PER_NM, right * M_PER_NM), altM: ft / FT_PER_M, courseDeg: ship.headingDeg - 90 - turned * 180 / Math.PI, kt: CIRCLE.kt, climbMs: 0 };
}

/**
 * The ship, her escorts on their stations, and the jets, which move with her.
 * @param {object} dcs startFakeDcs's, with `ships` and `units`
 * @returns {Promise<{ stop(), ship(): object }>}
 */
async function startCarrier(dcs, { at = { lat: 35.04, lon: 34.82, headingDeg: 250, kt: 12 } } = {}) {
  const sea = await helper('ship-sea.mjs');
  const { escorts, formations } = carrierFile().ships[SHIP].steering;
  const far = (p) => ({ ...sea.offset({ ...at, ...p }, 40 * M_PER_NM, 0), kt: at.kt });
  const sail = (name, type, p) => { dcs.ships.add(name, type, { ...at, ...p }); dcs.ships.sail(name, [far(p)]); };
  sail(UNIT, 'CVN_72', {});
  for (const [id, [bearing, nm]] of Object.entries(Object.values(formations)[0])) {
    const rad = bearing * Math.PI / 180;
    sail(escorts[id], TYPE_OF[id.replace(/\d+$/, '')], sea.offset(at, nm * M_PER_NM * Math.cos(rad), nm * M_PER_NM * Math.sin(rad)));
  }
  const ship = () => { const s = dcs.ships.of(UNIT); return { ...s, courseDeg: s.headingDeg }; };
  const jets = jetsOf(sea, at);
  let sec = 0;
  const show = () => {
    for (const { id, name, is } of jets) {
      const p = is(ship(), sec);
      dcs.setUnit({ id, name, player: name, type: 'FA-18C_hornet', lat: p.lat, lon: p.lon, altM: p.altM, heading: p.courseDeg, speed: p.kt * MS_PER_KT, climb: p.climbMs });
    }
    sec += 1;
  };
  show();
  const timer = setInterval(show, 1000);
  return { ship, stop: () => clearInterval(timer) };
}

module.exports = { SHIP, carrierFile, putCarrierRecords, removeCarrierRecords, startCarrier };
