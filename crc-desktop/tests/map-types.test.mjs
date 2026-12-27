/* The map types and what their maps draw (docs/adr/0200): the switches as stored, the airspace, the labels, and the maps of the held Positions. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanShow, cleanType, GROUPS, MAP_TYPES, stepped, SWITCHES, typedLevel } from '../app/public/js/maps/map-types.js';
import { isChanged, onMapSettings, resetShared, sharedShow, stepShared } from '../app/public/js/maps/map-settings.js';
import { setSetting } from '../app/public/js/settings-registry.js';
import { migrateMapPanels } from '../app/public/js/maps/saved-maps.js';
import { buildRadarAirspace } from '../app/public/js/maps/radar-features.js';
import { litColours, RADAR_COLOURS } from '../app/public/js/maps/radar-colours.js';
import { centerBlockLines } from '../app/public/js/maps/center-label.js';
import { fieldAt } from '../app/public/js/maps/label-fields.js';
import { groundBlockLines, groundHeading, groundShows } from '../app/public/js/maps/ground-traffic.js';
import { runwayLines } from '../app/public/js/maps/ground-layers.js';
import { mapsAfter, offeredMaps, rowMaps } from '../app/public/js/maps/position-maps.js';
import { highestMaps } from '../app/public/js/maps/top-down.js';
import { panelsAfter } from '../app/public/js/panels/position-panels.js';
import { PANEL_TITLES } from '../app/public/js/dock-handle.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { airspaceFrames, booked, LOW } from './helpers/airspace-frames.mjs';

test('a map from before there were types stays the tactical one, and nonsense in storage is the default', () => {
  assert.equal(cleanType(undefined), 'TACTICAL');
  assert.equal(cleanType('toString'), 'TACTICAL');
  const { panels } = migrateMapPanels({ panels: { map: { id: 'map', contentComponent: 'map' }, 'map-2': { id: 'map-2', contentComponent: 'map', params: { type: 'CENTER' } } } });
  assert.deepEqual([panels.map.title, panels['map-2'].title], ['MAP', 'CENTER']);
  assert.deepEqual(cleanShow('CENTER', { vector: 3, history: '5', low: -10, high: 285, borders: true }), { ...MAP_TYPES.CENTER.defaults, high: 285, borders: true });
  assert.deepEqual(cleanShow('CENTER', null), MAP_TYPES.CENTER.defaults);
});

test('a switch steps round both ways, and a level is three digits up to FL660', () => {
  assert.deepEqual([stepped('vector', 240), stepped('vector', 0, -1), stepped('vector', 30), stepped('names', false)], [0, 240, 60, true]);
  assert.deepEqual(['90', '090', '661', '-5', '', 'FL9'].map(typedLevel), [90, 90, null, null, null, null]);
});

test('a map setting holds for its type alone, tells the open maps, and leaves what a map keeps itself', () => {
  const told = []; const stop = onMapSettings(t => told.push(t));
  setSetting('mapCENTERborders', true); setSetting('mapCENTERhistory', '2'); stop(); setSetting('mapCENTERnames', false);
  assert.deepEqual(told, ['CENTER', 'CENTER']);
  const { vector, low, high, ...shared } = MAP_TYPES.CENTER.defaults;
  assert.deepEqual(sharedShow('CENTER'), { ...shared, borders: true, history: 2 });
  assert.equal(sharedShow('APPROACH').borders, false);
  assert.equal(isChanged('APPROACH'), false);
  assert.equal(isChanged('CENTER'), true);
  resetShared('CENTER');
  assert.deepEqual([sharedShow('CENTER'), isChanged('CENTER')], [shared, false]);
});

test('a click on a setting goes a value on, a right click back, round at the ends', () => {
  const after = (key, by) => { stepShared('APPROACH', key, by); return sharedShow('APPROACH')[key]; };
  assert.deepEqual([after('final', 1), after('final', 1), after('final', -1), after('water', 1), after('history', 1)], [40, 0, 40, false, 0]);
  resetShared('APPROACH');
});

test('every switch a type names exists, starts at one of its values, and stands in a group of the settings or in the top bar', () => {
  for (const [type, { defaults }] of Object.entries(MAP_TYPES)) for (const [key, value] of Object.entries(defaults)) {
    const s = SWITCHES.find(x => x.key === key);
    assert.ok(s && (s.level || s.values.includes(value)), `${type} ${key}`);
    assert.ok(s.own || GROUPS.includes(s.group), key);
  }
});

test('brightness changes the lines and names, and 3 is as delivered', () => {
  assert.equal(litColours(RADAR_COLOURS, 3), RADAR_COLOURS);
  assert.deepEqual([litColours({ a: '#406080' }, 1), litColours({ a: '#406080' }, 5)], [{ a: '#203040' }, { a: '#6da3da' }]);
});

const SHOW = { ...MAP_TYPES.CENTER.defaults, ctr: true };
async function drawn({ show = {}, bookings = [], hats = ['CTR'], now = '1842' } = {}) {
  const { areas, rows } = (await airspaceFrames({ bookings })).frame('CTR');
  return buildRadarAirspace(areas, rows, { hats, show: { ...SHOW, ...show }, now, worksAirports: (p) => ['AP', 'PAR', 'LC', 'GC'].includes(p) });
}
const ids = (fc) => fc.features.map(f => f.properties.id).sort();
const lineOf = (d, id) => d.lines.features.find(f => f.properties.id === id)?.properties;

test('a hot area is filled and has no line to see, one hot within the hour is dashed, a cold one is not there', async () => {
  const d = await drawn({ bookings: [booked(1, LOW, '1800', '1930'), booked(8, LOW, '1930', '2045', [], 0, 'MOAN')] });
  assert.deepEqual(ids(d.fills), ['MOAE']);
  assert.equal(lineOf(d, 'MOAE').hot, true);
  assert.equal(lineOf(d, 'MOAN').dashed, true);
  assert.deepEqual([lineOf(d, 'R-101'), lineOf(d, 'IR-107')], [undefined, undefined]);
  assert.equal(lineOf(d, 'P-7').dashed, false, 'always active: an outline');
  assert.match(lineOf(d, 'MOAE').tip, /^MOAE\nMOA EAST\n5000–15000 until 1930$/);
  assert.deepEqual(ids(d.names), ['MOAE', 'MOAN'], 'names are off, but not those of what is hot or soon will be');
});

test('a booking hours away is not drawn, nor one just after midnight forgotten', async () => {
  const d = await drawn({ bookings: [booked(8, LOW, '2030', '2130', [], 0, 'MOAN')] });
  assert.equal(lineOf(d, 'MOAN'), undefined);
  const row = { airspaceId: 'MOAN', bookingId: 'b', hot: false, block: 'X', start: '0010', end: '0100' };
  const { areas } = (await airspaceFrames({})).frame('CTR');
  const late = buildRadarAirspace(areas, [row], { hats: [], show: SHOW, now: '2340', worksAirports: () => false });
  assert.equal(lineOf(late, 'MOAN').dashed, true);
});

test('sectors, approach airspace and control zones by who works them, each with its switch; mine is what is black', async () => {
  const d = await drawn();
  assert.deepEqual([lineOf(d, 'SYRIA-CENTER').colour, lineOf(d, 'LTAG-RAPCON').colour, lineOf(d, 'LTAG-CZ').colour], [RADAR_COLOURS.sector, RADAR_COLOURS.tma, RADAR_COLOURS.sector]);
  assert.equal(lineOf(d, 'LTAG-CZ').dashed, true);
  assert.deepEqual([lineOf(d, 'LTAN-B').dashed, lineOf(d, 'LTAN-B').colour], [false, RADAR_COLOURS.sector], 'a Center\'s class B area is no control zone');
  assert.deepEqual(ids((await drawn({ hats: ['AP'] })).own), ['LTAG-RAPCON']);
  const off = await drawn({ show: { sectors: false, tma: false, ctr: false, areas: false } });
  assert.deepEqual(ids(off.lines), []);
  assert.ok(off.own.features.length > 0, 'my airspace stays black with its line off');
});

const contact = { id: '7', type: 'A321', ssr: { code: '2101' }, altitude: { ft: 25000, source: 'MODE_C' }, label: { callsign: 'THY4KP', source: 'FLIGHT' } };
const view = (kind, over = {}) => ({ kind, line0: [], l1Suffix: [], recipient: '', coast: false, ...over });
const text = (lines) => lines.map(l => l.map(s => s.text).join(''));
const INFO = { speedKt: 451.6, nextPosition: 'NIC', next: 'KOZAN', destination: 'OLBA', fpm: 900, speedText: 'S280', assigned: { altFt: 35000, altBlock: null, hdg: 90 } };

test('the Center label: somebody else\'s flight has callsign and level, mine its way and what it is cleared to', () => {
  assert.deepEqual(text(centerBlockLines(contact, view('PDB'), INFO)), ['THY4KP', '250↑']);
  assert.deepEqual(text(centerBlockLines(contact, view('FDB'), INFO)), ['THY4KP NIC A321', '250↑ KOZAN N452 OLBA', '350 H090 S280']);
  assert.deepEqual(text(centerBlockLines(contact, view('FDB', { recipient: 'K' }), { ...INFO, assigned: { altFt: 25000, altBlock: null, hdg: null }, fpm: 0, speedText: '' })),
    ['THY4KP →K A321', '250 KOZAN N452 OLBA'], 'at its cleared level: nothing to read');
});

test('a dot before the callsign: the pilot is on my frequency', () => {
  const first = (kind, opened) => text(centerBlockLines(contact, view(kind), { ...INFO, onFrequency: true }, opened))[0];
  assert.deepEqual([first('FDB'), first('PDB'), first('PDB', true)], ['•THY4KP NIC A321', '•THY4KP', '•THY4KP NIC A321']);
});

test('under the pointer a label says all there is, whoever has the flight, and empty places as dashes', () => {
  const open = (kind, info) => text(centerBlockLines(contact, view(kind), info, true));
  assert.deepEqual(open('PDB', { ...INFO, crossings: ['120A@KEMER'], assignedCode: '2101' }), ['THY4KP NIC A321', '250↑ KOZAN N452 OLBA', '350 120A@KEMER H090 S280 A2101']);
  assert.deepEqual(open('FDB', { ...INFO, next: '', nextPosition: '', assigned: { altFt: 25000, altBlock: null, hdg: null }, speedText: '' }), ['THY4KP -- A321', '250↑ --- N452 OLBA', '250 H--- S---']);
  assert.deepEqual(text(centerBlockLines({ ...contact, label: {} }, view('LDB'), INFO, true)), ['2101', '250', '↑ N452']);
});

test('the Center label without a flight, without Mode C, and with an emergency', () => {
  assert.deepEqual(text(centerBlockLines({ ...contact, label: {} }, view('LDB'), INFO)), ['2101', '250']);
  assert.deepEqual(text(centerBlockLines({ ...contact, altitude: null }, view('PDB'), { fpm: 0 })), ['THY4KP', '---']);
  assert.deepEqual(text(centerBlockLines(contact, view('PDB', { line0: [{ text: 'EM', color: 'red' }] }), { fpm: 0 })), ['EM', 'THY4KP', '250']);
});

test('the value of an opened label under the pointer', () => {
  const lines = centerBlockLines(contact, view('FDB'), INFO, true); // THY4KP NIC A321 / 250↑ KOZAN N452 OLBA / 350 H090 S280
  const label = { lines, x: 100, y: 50, sizePx: 10 }, at = (x, y) => fieldAt(label, { x, y }, () => 0.5)?.field ?? null;
  // 20 characters of 5 px: from x 50; three lines of 12 px: from y 32
  assert.deepEqual([at(52, 60), at(72, 60), at(97, 60), at(68, 60)], ['vertical', 'heading', 'speed', null]);
  assert.deepEqual([at(80, 50), at(52, 50), at(52, 38), at(87, 38), at(102, 38), at(52, 80), at(20, 60)], ['direct', null, 'callsign', 'next', null, null, null]);
  assert.deepEqual(fieldAt(label, { x: 72, y: 60 }, () => 0.5), { field: 'heading', left: 70, right: 90, top: 56, bottom: 68 });
});

const types = (maps) => maps.map(m => [m.type, m.field, m.facility].filter(Boolean).join(' '));
test('the maps offered are those the held Positions work on, each once', () => {
  setFacilityTopology(shippedTopology());
  assert.deepEqual(types(offeredMaps(['GC', 'LC'])), ['GROUND LTAG', 'APPROACH INCIRLIK']);
  assert.deepEqual(types(offeredMaps(['LTAA15L', 'AP'])), ['CENTER', 'APPROACH INCIRLIK']);
  assert.deepEqual(offeredMaps([]), []);
});

test('the PANELS panel has a row for each map offered, open or not, and keeps the rows while no Position is held', () => {
  setFacilityTopology(shippedTopology());
  const ground = { id: 'map', type: 'GROUND', field: 'LTAG' };
  const rows = rowMaps([], ['LC'], [ground, { ...ground, id: 'map-2' }]);
  assert.deepEqual(types(rows), ['GROUND LTAG', 'APPROACH INCIRLIK']);
  assert.deepEqual(types(rowMaps(rows, [], [])), ['GROUND LTAG', 'APPROACH INCIRLIK']);
  assert.deepEqual(types(rowMaps(rows, ['LTAA15L'], [])), ['CENTER']);
});

test('a Position just taken opens its first map, a map nobody here works on goes, and without a Position nothing changes', () => {
  setFacilityTopology(shippedTopology());
  const old = { id: 'map', type: 'TACTICAL' }, ground = { id: 'map-2', type: 'GROUND', field: 'LTAG' };
  const after = (before, now, open) => { const c = mapsAfter(before, now, open); return [types(c.open), c.close]; };
  assert.deepEqual(after([], ['LC'], [old]), [['GROUND LTAG'], ['map']]);
  assert.deepEqual(after([], ['GC', 'LC', 'LTAA15L'], []), [['GROUND LTAG', 'CENTER'], []]);
  assert.deepEqual(after([], ['GC'], [ground]), [[], []], 'it is open already');
  assert.deepEqual(after(['GC'], ['GC'], []), [[], []], 'closed by hand: it stays closed');
  assert.deepEqual(after(['LC'], ['LTAA15L'], [ground]), [['CENTER'], ['map-2']]);
  assert.deepEqual(after(['LC'], [], [ground]), [[], []]);
});

test('a Position at the ship opens its own panel in place of a map, which is offered all the same and may be closed', () => {
  const topology = shippedTopology();
  setFacilityTopology(topology);
  assert.deepEqual(mapsAfter([], ['CV_MARSHAL', 'CV_BRIDGE'], []).open, []);
  assert.deepEqual(types(mapsAfter([], ['CV_STRIKE'], []).open), ['APPROACH CARRIER']);
  assert.deepEqual([types(offeredMaps(['CV_MARSHAL'])), types(highestMaps(['CV_MARSHAL'])), types(highestMaps(['CV_MARSHAL', 'CV_STRIKE']))], [['APPROACH CARRIER'], [], ['APPROACH CARRIER']]);
  assert.deepEqual(panelsAfter([], ['CV_MARSHAL', 'CV_APP_A', 'CV_APP_B']), { open: ['marshalmap', 'approachmap'], close: [] });
  assert.deepEqual(panelsAfter(['CV_MARSHAL', 'CV_APP_A'], ['CV_APP_A', 'LC']), { open: [], close: ['marshalmap'] });
  assert.deepEqual(panelsAfter(['CV_MARSHAL'], []), { open: [], close: [] }, 'a lost link closes nothing');
  const named = topology.flatMap(f => f.positions).flatMap(p => p.panels);
  assert.deepEqual(named.filter(id => !PANEL_TITLES[id]), [], 'each is a panel');
});

test('on the ground: what rolls and what flies low, where it points, and its label', () => {
  const at = (ft) => ({ onGround: false, altitude: { ft, source: 'MODE_C' } });
  assert.deepEqual([groundShows({ onGround: true }, 200), groundShows(at(2000), 200), groundShows(at(3000), 238), groundShows(at(9000), 200), groundShows({ onGround: false }, 200)], [true, true, true, false, true]);
  const p = (lat) => ({ lat, lon: 35 });
  assert.equal(groundHeading('a', [p(37)], p(37)), null, 'never moved');
  assert.equal(Math.round(groundHeading('a', [p(37), p(37.001)], p(37.001))), 0);
  assert.equal(Math.round(groundHeading('a', [p(37.0009), p(37.001), p(37.001)], p(37.001))), 0, 'stopped: as it rolled');
  assert.deepEqual(text(groundBlockLines(contact, view('PDB'), { flow: 'outbound' })), ['THY4KP']);
  assert.deepEqual(text(groundBlockLines(contact, view('PDB'), { flow: 'inbound' })), ['THY4KP', 'A321']);
  assert.deepEqual(groundBlockLines({ ...contact, label: {} }, view('LDB'), {}), [], 'nobody has a flight for it');
});

test('one strip per runway, between the ends that belong together', () => {
  const end = (name, lat) => ({ name, lat, lon: 35 });
  assert.deepEqual(runwayLines([end('05', 1), end('23', 2)]), [[[35, 1], [35, 2]]]);
  assert.deepEqual(runwayLines([end('18L', 1), end('18R', 2), end('36L', 3), end('36R', 4)]), [[[35, 1], [35, 4]], [[35, 2], [35, 3]]]);
  assert.deepEqual(runwayLines([end('05', 1)]), []);
});

test('levels reach FL660; a map saved when FL600 was the top has no upper limit', () => {
  assert.equal(typedLevel('660'), 660);
  assert.equal(typedLevel('661'), null);
  assert.equal(cleanShow('CENTER', { high: 600 }).high, 660);
  assert.equal(cleanShow('CENTER', { high: 590 }).high, 590);
});

test('a ship\'s aircraft is named by its side number, opened by both', () => {
  assert.equal(text(centerBlockLines(contact, view('PDB'), { ...INFO, side: '401' }))[0], '401');
  assert.ok(text(centerBlockLines(contact, view('PDB'), { ...INFO, side: '401' }, true))[0].startsWith('THY4KP 401'));
});

test('the control zones of a Ground map: those of the airspaces and those of the charts, and the one round an airfield', async () => {
  const { zoneRings, zoneRound } = await import('../app/public/js/maps/ground-zones.js');
  const { loadCharts } = await import('../app/public/js/maps/charts.js');
  const square = (lon) => [[[lon, 37], [lon + 0.2, 37], [lon + 0.2, 37.2], [lon, 37.2], [lon, 37]]];
  const zone = (type, lon) => ({ type: 'Feature', properties: { type, name: 'X', limits: 'SFC–3000' }, geometry: { type: 'Polygon', coordinates: square(lon) } });
  const body = { theater: 'T', charts: [{ name: 'A', kind: 'AIRSPACE', geojson: { features: [zone('CTR', 35), zone('TMA', 35)] } }] };
  assert.equal(zoneRound({ lat: 37.1, lon: 35.1 }), null);
  await loadCharts('T', () => ({}), { fetchFn: async () => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } }) });
  assert.equal(zoneRings().length, 1, 'no approach airspace');
  assert.ok(zoneRound({ lat: 37.1, lon: 35.1 }));
  assert.equal(zoneRound({ lat: 38, lon: 35.1 }), null);
});
