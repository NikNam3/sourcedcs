import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withPaths } from './helpers/with-paths.mjs';

/* The radar list, ported out of the renderer (docs/adr/0042).
 *
 * Nothing pinned any of this before — `_buildAllRadars` (removed; the derivation is now src/radars.js) lived in app.js,
 * which has no module.exports guard and could not be required from a test at
 * all. So this is the first coverage the radar derivation has ever had, and
 * it deliberately pins the two bugs the port fixed as well as the behaviour
 * it kept.
 */

const paths = withPaths('crcsync-radars-', { CRCSYNC_SENSOR_SPECS_PATH: 'sensor-specs.json' }).apply();
const specsPath = paths.file('sensor-specs.json');
fs.writeFileSync(specsPath, JSON.stringify({
  radar: {
    'E-3A': { angleFromNose: 360, rangeNm: 216, sweepMs: 10000 },
    'F-16C_50': { angleFromNose: 120, rangeNm: 80, sweepMs: 4000 },
  },
  carrierRadar: {
    CVN_74: { rangeNm: 215, sweepMs: 4000 },
    LHA_Tarawa: { rangeNm: 100, sweepMs: 5000 },
  },
}));

const {
  buildRadars, loadSensorSpecs, isRadarSite, M_PER_NM,
} = await import('../src/radars.js');

const SPECS = loadSensorSpecs(specsPath);
const SHIP_RADAR_DEFAULT = SPECS.shipRadarDefault; // from config/sensor-specs.json (DATA-2)

const MISSION = {
  airports: [
    { name: 'Incirlik', icao: 'LTAG', lat: 37.002, lon: 35.426, elev: 44 },
    { name: 'Adana', icao: 'LTAF', lat: 36.982, lon: 35.280, elev: 20 },
    { name: 'H', lat: 37.5, lon: 35.5, elev: 0 },
    { name: 'FARP London', lat: 37.6, lon: 35.6, elev: 0 },
  ],
};

function byId(radars) {
  return new Map(radars.map(r => [r.id, r]));
}

test('loadSensorSpecs: an unreadable layer file falls back to the shipped sensor-specs.json', () => {
  const specs = loadSensorSpecs('/nonexistent/sensor-specs.json');
  assert.ok(specs.radar['E-3A']);
  assert.ok(specs.datalink.participants.length > 0);
  assert.deepEqual(specs.transponder.syntheticFor, ['own', 'neutral']);
  assert.deepEqual(specs.transponder.mode4For, ['own']);
  assert.deepEqual(specs.shipRadarDefault, { rangeNm: 40, sweepMs: 5000 });
});

test('every radar says what it can measure: 2D + SSR on the ground, 3D in the air (docs/adr/0059)', () => {
  const radars = byId(buildRadars({
    missionData: MISSION,
    tracks: [
      { id: 1, callsign: 'DARKSTAR', type: 'E-3A', category: 1, lat: 37.5, lon: 35.5, alt: 9000, heading: 0 },
      { id: 2, callsign: 'VIPER', type: 'F-16C_50', category: 1, lat: 37.5, lon: 35.5, alt: 6000, heading: 0 },
      { id: 3, callsign: 'CVN', type: 'CVN_74', category: 4, lat: 36.5, lon: 35.0, alt: 0, heading: 0 },
    ],
    radarSpecs: SPECS,
  }));
  assert.deepEqual(radars.get('apt:Incirlik').caps, { height: false, ssr: true, mode4: true });
  assert.deepEqual(radars.get('app:Incirlik').caps, { height: false, ssr: true, mode4: true });
  assert.deepEqual(radars.get('crc:1').caps, { height: true, ssr: true, mode4: true });
  assert.deepEqual(radars.get('crc:2').caps, { height: true, ssr: true, mode4: true });
  assert.deepEqual(radars.get('carrier:3').caps, { height: true, ssr: true, mode4: true });
  assert.deepEqual(radars.get('cvapp:3').caps, { height: false, ssr: true, mode4: true });
  assert.ok(SPECS.defaultCaps.approach);
});

test('a spec can override its kind: a fighter radar with no IFF interrogator', () => {
  const specs = { ...SPECS, radar: { ...SPECS.radar, 'F-5E-3': { angleFromNose: 60, rangeNm: 20, sweepMs: 3000, caps: { ssr: false } } } };
  const radars = byId(buildRadars({
    missionData: null,
    tracks: [{ id: 9, callsign: 'OLD', type: 'F-5E-3', category: 1, lat: 37.5, lon: 35.5, alt: 6000, heading: 0 }],
    radarSpecs: specs,
  }));
  assert.deepEqual(radars.get('crc:9').caps, { height: true, ssr: false, mode4: true });
});

test('a spec can take away the Mode 4 interrogator: a fighter with no IFF crypto (docs/adr/0066)', () => {
  const specs = { ...SPECS, radar: { ...SPECS.radar, 'F-5E-3': { angleFromNose: 60, rangeNm: 20, sweepMs: 3000, caps: { mode4: false } } } };
  const radars = byId(buildRadars({
    missionData: null,
    tracks: [{ id: 9, callsign: 'OLD', type: 'F-5E-3', category: 1, lat: 37.5, lon: 35.5, alt: 6000, heading: 0 }],
    radarSpecs: specs,
  }));
  assert.deepEqual(radars.get('crc:9').caps, { height: true, ssr: true, mode4: false });
});

test('isRadarSite: helipads, FARPs, FOBs and the bare "H" are not radar sites', () => {
  assert.equal(isRadarSite({ name: 'Incirlik', lat: 1, lon: 1 }), true);
  assert.equal(isRadarSite({ name: 'H', lat: 1, lon: 1 }), false);
  assert.equal(isRadarSite({ name: 'FARP London', lat: 1, lon: 1 }), false);
  assert.equal(isRadarSite({ name: 'Helipad Alpha', lat: 1, lon: 1 }), false);
  assert.equal(isRadarSite({ name: 'FOB Delta', lat: 1, lon: 1 }), false);
  assert.equal(isRadarSite({ name: 'Incirlik' }), false, 'no position is not a radar site');
});

test('each real airfield yields exactly one surveillance, one surface and one approach radar', () => {
  const radars = buildRadars({ missionData: MISSION, tracks: [], radarSpecs: SPECS });
  const ids = radars.map(r => r.id).sort();
  assert.deepEqual(ids, ['apt:Adana', 'apt:Incirlik', 'app:Adana', 'app:Incirlik', 'sfc:Adana', 'sfc:Incirlik'].sort());
});

test('the airport and the surface radar see aircraft on the ground, the surface radar nothing else', () => {
  const radars = byId(buildRadars({ missionData: MISSION, tracks: [], radarSpecs: SPECS }));
  assert.equal(radars.get('apt:Incirlik').noGroundAircraft, false);
  assert.equal(radars.get('app:Incirlik').noGroundAircraft, true);
  assert.deepEqual(['apt', 'sfc', 'app'].map(k => !!radars.get(`${k}:Incirlik`).groundAircraftOnly), [false, true, false]);
});

test('airfield radars carry their ICAO so a config selector can name them, and an assumed tower height', () => {
  const radars = byId(buildRadars({ missionData: MISSION, tracks: [], radarSpecs: SPECS }));
  const apt = radars.get('apt:Incirlik');
  assert.equal(apt.airportIcao, 'LTAG');
  assert.equal(apt.airport, 'Incirlik');
  assert.equal(apt.label, 'LTAG');
  assert.equal(radars.get('app:Incirlik').label, 'LTAG APP');
  assert.equal(apt.elevM, 44 + SPECS.fieldRadar.airport.heightM);
  assert.equal(apt.rangeM, SPECS.fieldRadar.airport.rangeNm * M_PER_NM);
  assert.equal(radars.get('app:Incirlik').rangeM, SPECS.fieldRadar.approach.rangeNm * M_PER_NM);
});

test('an airfield with no ICAO falls back to its name as the label', () => {
  const radars = byId(buildRadars({
    missionData: { airports: [{ name: 'Somewhere', lat: 1, lon: 1, elev: 0 }] },
    tracks: [], radarSpecs: SPECS,
  }));
  assert.equal(radars.get('apt:Somewhere').label, 'Somewhere');
  assert.equal(radars.get('apt:Somewhere').airportIcao, null);
});

test('a 360-degree airborne dish is an awacs; a forward-looking cone is a fighter', () => {
  const tracks = [
    { id: 11, callsign: 'MAGIC', type: 'E-3A', category: 1, lat: 37.5, lon: 35.5, alt: 9000, heading: 90, coalition: 3 },
    { id: 12, callsign: 'VIPER1', type: 'F-16C_50', category: 1, lat: 37.4, lon: 35.4, alt: 6000, heading: 270, coalition: 3 },
  ];
  const radars = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS }));
  assert.equal(radars.get('crc:11').type, 'awacs');
  assert.equal(radars.get('crc:11').angleFromNose, 360);
  assert.equal(radars.get('crc:12').type, 'fighter');
  assert.equal(radars.get('crc:12').angleFromNose, 120);
  assert.equal(radars.get('crc:12').heading, 270, 'a nose radar points where the aircraft points');
  assert.equal(radars.get('crc:11').elevM, 9000, 'an airborne radar uses its own live altitude');
  assert.equal(radars.get('crc:11').coalition, 3);
});

test('an aircraft type with no radar spec contributes no radar', () => {
  const tracks = [{ id: 20, callsign: 'HERC', type: 'C-130', category: 1, lat: 37.5, lon: 35.5, alt: 5000 }];
  const radars = buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS });
  assert.equal(radars.filter(r => r.id.startsWith('crc:')).length, 0);
});

test('an airborne radar on the ground is listed but flagged, so the panel can say why it is dark', () => {
  // Inside the on-ground radius of Incirlik and below the AGL threshold.
  const tracks = [{ id: 13, callsign: 'MAGIC', type: 'E-3A', category: 1, lat: 37.002, lon: 35.426, alt: 50 }];
  const radars = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS }));
  assert.equal(radars.get('crc:13').onGround, true);
});

test('every ship gets a surface-search radar, unknown types falling back rather than being skipped', () => {
  const tracks = [
    { id: 30, callsign: 'STENNIS', type: 'CVN_74', category: 4, lat: 36.0, lon: 34.0, alt: 0 },
    { id: 31, callsign: 'SOMEBOAT', type: 'Unknown_Frigate', category: 4, lat: 36.1, lon: 34.1, alt: 0 },
  ];
  const radars = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS }));
  assert.equal(radars.get('carrier:30').rangeM, 215 * M_PER_NM);
  assert.equal(radars.get('carrier:31').rangeM, SHIP_RADAR_DEFAULT.rangeNm * M_PER_NM);
  assert.equal(radars.get('carrier:31').type, 'carrier');
});

test("a CVN's approach radar uses its own id prefix, not the airfields' — the bug the port fixed", () => {
  // `app:${track.id}` used to collide with `app:${airport.name}`, so anything
  // keying on the prefix could match a carrier for an airfield.
  const tracks = [{ id: 30, callsign: 'STENNIS', type: 'CVN_74', category: 4, lat: 36.0, lon: 34.0, alt: 0 }];
  const radars = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS }));
  assert.ok(radars.has('cvapp:30'));
  assert.ok(!radars.has('app:30'));
  assert.equal(radars.get('cvapp:30').rangeM, 50 * M_PER_NM);
  // And the airfield approach radars are untouched by it.
  assert.ok(radars.has('app:Incirlik'));
});

test('a non-CVN ship gets no second approach radar', () => {
  const tracks = [{ id: 32, callsign: 'TARAWA', type: 'LHA_Tarawa', category: 4, lat: 36.0, lon: 34.0, alt: 0 }];
  const radars = buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS });
  assert.equal(radars.filter(r => r.id.startsWith('cvapp:')).length, 0);
  assert.equal(radars.filter(r => r.id === 'carrier:32').length, 1);
});

test('no mission data yields no radars at all rather than throwing', () => {
  assert.deepEqual(buildRadars({ missionData: null, tracks: null, radarSpecs: null }), []);
});

test('an airborne radar is labelled with its own unit callsign: it is the controller’s sensor, not a contact', () => {
  const tracks = [{ id: 11, callsign: 'DARKSTAR', type: 'E-3A', category: 1, lat: 37.5, lon: 35.5, alt: 9000 }];
  const radars = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: SPECS }));
  assert.equal(radars.get('crc:11').label, 'DARKSTAR');
});

test('every radar carries its draw scheme: airfield and CVN approach radars ATC, the rest TACTICAL (docs/adr/0088)', () => {
  const radars = byId(buildRadars({
    missionData: MISSION,
    tracks: [
      { id: 1, callsign: 'DARKSTAR', type: 'E-3A', category: 1, lat: 37.5, lon: 35.5, alt: 9000, heading: 0 },
      { id: 2, callsign: 'VIPER', type: 'F-16C_50', category: 1, lat: 37.5, lon: 35.5, alt: 6000, heading: 0 },
      { id: 3, callsign: 'CVN', type: 'CVN_74', category: 4, lat: 36.5, lon: 35.0, alt: 0, heading: 0 },
    ],
    radarSpecs: SPECS,
  }));
  assert.equal(radars.get('apt:Incirlik').presentation, 'ATC');
  assert.equal(radars.get('app:Incirlik').presentation, 'ATC');
  assert.equal(radars.get('cvapp:3').presentation, 'ATC', 'the CVN approach radar, though its type is carrier');
  assert.equal(radars.get('carrier:3').presentation, 'TACTICAL');
  assert.equal(radars.get('crc:1').presentation, 'TACTICAL');
  assert.equal(radars.get('crc:2').presentation, 'TACTICAL');
});

test('sensor-specs.json `presentation` overrides a kind, and an unknown value is ignored', () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crcsync-radars-pres-')), 'sensor-specs.json');
  fs.writeFileSync(p, JSON.stringify({ presentation: { carrier: 'ATC', airport: 'BOGUS' } }));
  const specs = loadSensorSpecs(p);
  const radars = byId(buildRadars({
    missionData: MISSION,
    tracks: [{ id: 3, callsign: 'CVN', type: 'CVN_74', category: 4, lat: 36.5, lon: 35.0, alt: 0, heading: 0 }],
    radarSpecs: specs,
  }));
  assert.equal(radars.get('carrier:3').presentation, 'ATC');
  assert.equal(radars.get('apt:Incirlik').presentation, 'ATC', 'BOGUS falls back to the default');
});

test('the shipped sensor-specs.json classifies every radar kind', async () => {
  const shipped = loadSensorSpecs(path.join(path.dirname(new URL(import.meta.url).pathname), '../config/sensor-specs.json'));
  assert.deepEqual(shipped.presentation, {
    airport: 'ATC', surface: 'ATC', approach: 'ATC', enroute: 'ATC', carrierApproach: 'ATC', awacs: 'TACTICAL', fighter: 'TACTICAL', carrier: 'TACTICAL',
  });
});

test('field radar figures and the ship antenna height come from sensor-specs.json (DATA-3): the shipped values, a layer override, and a start-up error naming file and key', () => {
  assert.deepEqual(SPECS.fieldRadar, {
    airport: { rangeNm: 40, sweepMs: 2000, heightM: 15 },
    surface: { rangeNm: 4, sweepMs: 1000, heightM: 25 },
    approach: { rangeNm: 80, sweepMs: 3000, heightM: 15 },
    enroute: { rangeNm: 250, sweepMs: 12000, heightM: 20 },
    carrierApproach: { rangeNm: 50, sweepMs: 4000, heightM: 45 },
  });
  assert.equal(SPECS.shipRadarHeightM, 40);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crcsync-radars-field-'));
  const write = (o) => { const f = path.join(dir, 'sensor-specs.json'); fs.writeFileSync(f, JSON.stringify(o)); return f; };
  const over = loadSensorSpecs(write({ fieldRadar: { airport: { rangeNm: 25 } }, shipRadarHeightM: 30 }));
  assert.equal(over.fieldRadar.airport.rangeNm, 25);
  assert.equal(over.fieldRadar.airport.sweepMs, 2000);
  assert.equal(over.shipRadarHeightM, 30);
  const tracks = [{ id: 3, callsign: 'CVN', type: 'CVN_74', category: 4, lat: 36.5, lon: 35.0, alt: 10, heading: 0 }];
  const r = byId(buildRadars({ missionData: MISSION, tracks, radarSpecs: over }));
  assert.equal(r.get('apt:Incirlik').rangeM, 25 * M_PER_NM);
  assert.equal(r.get('carrier:3').elevM, 10 + 30);
  assert.equal(r.get('cvapp:3').elevM, 10 + 45);
  assert.throws(() => loadSensorSpecs(write({ fieldRadar: { approach: { sweepMs: 0 } } })), /sensor-specs\.json: "fieldRadar\.approach\.sweepMs" must be/);
  assert.throws(() => loadSensorSpecs(write({ shipRadarHeightM: 'tall' })), /"shipRadarHeightM" must be/);
});

test('a state/ copy of sensor-specs.json is held to the shipped keys: an unknown or misspelled key stops start-up naming file and key (DATA-3)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crcsync-radars-strict-'));
  const write = (o) => { const f = path.join(dir, 'sensor-specs.json'); fs.writeFileSync(f, JSON.stringify(o)); return f; };
  assert.throws(() => loadSensorSpecs(write({ fieldRadars: {} })), /sensor-specs\.json has an unknown key "fieldRadars"/);
  assert.throws(() => loadSensorSpecs(write({ fieldRadar: { airport: { rangeNmi: 30 } } })), /unknown key "fieldRadar\.airport\.rangeNmi"/);
  assert.throws(() => loadSensorSpecs(write({ transponder: { syntheticBlok: { first: '6000', last: '6777' } } })), /unknown key "transponder\.syntheticBlok"/);
  assert.throws(() => loadSensorSpecs(write({ datalink: { pliPeriod: 1 } })), /unknown key "datalink\.pliPeriod"/);
  assert.throws(() => loadSensorSpecs(write({ shipRadarHeight: 1 })), /unknown key "shipRadarHeight"/);
  // The radar maps are keyed by DCS type: a layer may add a type.
  const ok = loadSensorSpecs(write({ _note: 'free', radar: { 'Brand-New-Jet': { angleFromNose: 90, rangeNm: 10, sweepMs: 1000 } } }));
  assert.ok(ok.radar['Brand-New-Jet']);
});
