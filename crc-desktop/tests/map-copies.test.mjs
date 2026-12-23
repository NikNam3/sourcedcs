/* Several fields, several approach controls and further copies of one map (docs/adr/0201): what is offered, numbered, saved and opened. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDockMaps } from '../app/public/js/maps/dock-maps.js';
import { copiesOf, mapsAfter, offeredMaps, rowMaps, withFacility } from '../app/public/js/maps/position-maps.js';
import { cleanMap, freeCopy, mapTitle, migrateMapPanels } from '../app/public/js/maps/saved-maps.js';
import { airspaceToFit } from '../app/public/js/maps/radar-map.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

const at = { lat: 37, lon: 35 };
const ground = (field) => ({ type: 'GROUND', field, at, ends: [] });
const facility = (facilityId, displayOrder, positions) => ({ facilityId, displayOrder, positions: Object.entries(positions).map(([positionId, maps]) => ({ positionId, maps })) });
/** Two fields, each with a tower and an approach control of its own, and a Center. */
const TWO = [facility('NORTH', 1, { NG: [ground('AAAA')], NA: [{ type: 'APPROACH' }] }), facility('SOUTH', 2, { SG: [ground('BBBB')], SA: [{ type: 'APPROACH' }] }), facility('MID', 3, { MC: [{ type: 'CENTER' }] })];
const names = (maps) => maps.map(m => mapTitle('map', cleanMap(m)));

test('two fields, two approach controls and a Center are five maps, each opened once', () => {
  setFacilityTopology(TWO);
  const all = ['NG', 'NA', 'SG', 'SA', 'MC'], five = ['GROUND AAAA', 'APPROACH NORTH', 'GROUND BBBB', 'APPROACH SOUTH', 'CENTER'];
  assert.deepEqual(names(offeredMaps(all)), five);
  assert.deepEqual(names(mapsAfter([], all, []).open), five);
  const open = [{ id: 'map', type: 'APPROACH', facility: 'NORTH', copy: 1 }, { id: 'map-2', type: 'APPROACH', facility: 'NORTH', copy: 2 }];
  assert.deepEqual(mapsAfter(['NA'], ['SA'], open).close, ['map', 'map-2'], 'every copy goes with the Position');
  assert.deepEqual(names(rowMaps([], ['NA'], open)), ['APPROACH NORTH'], 'one row for all copies');
});

test('the numbers beside a slider: none while it is off, and always the next one to open', () => {
  const map = { type: 'GROUND', field: 'AAAA' }, open = (...copies) => copies.map(copy => ({ ...map, copy }));
  assert.deepEqual(copiesOf(map, []), []);
  assert.deepEqual(copiesOf(map, [...open(1), { type: 'GROUND', field: 'BBBB', copy: 2 }]), [{ copy: 2, open: false }]);
  assert.deepEqual(copiesOf(map, open(1, 2)), [{ copy: 2, open: true }, { copy: 3, open: false }]);
  assert.deepEqual(copiesOf(map, open(2)), [{ copy: 1, open: false }, { copy: 2, open: true }, { copy: 3, open: false }]);
  assert.equal(freeCopy(map, open(1, 3)), 2);
});

test('a layout from before copies and Facilities: two of the same map get numbers, and an Approach map its Facility where only one can be meant', () => {
  setFacilityTopology(TWO);
  const panel = (id, params) => ({ id, contentComponent: 'map', params });
  const { panels } = migrateMapPanels({ panels: { map: panel('map', { type: 'APPROACH', place: 1 }), 'map-2': panel('map-2', { type: 'APPROACH' }), 'map-3': panel('map-3', { type: 'CENTER', copy: 'x' }) } });
  assert.deepEqual(Object.values(panels).map(p => p.title), ['APPROACH', 'APPROACH 2', 'CENTER']);
  assert.deepEqual([panels.map.params, panels['map-2'].params], [{ type: 'APPROACH', place: 1 }, { type: 'APPROACH', copy: 2 }]);
  assert.equal(withFacility({ type: 'APPROACH' }, ['NA', 'MC']).facility, 'NORTH');
  assert.equal(withFacility({ type: 'APPROACH' }, ['NA', 'SA']).facility, undefined);
  assert.equal(withFacility({ type: 'CENTER' }, ['NA']).facility, undefined);
});

/** As much of dockview as the maps ask for. */
function fakeDock(width, height) {
  const panels = [];
  const api = { panels, getPanel: (id) => panels.find(p => p.id === id) };
  return { api, added: [], removePanel(p) { panels.splice(panels.indexOf(p), 1); },
    addPanel(o) {
      this.added.push(o);
      const panel = { id: o.id, title: o.title, params: o.params };
      panel.api = { location: { type: 'grid' }, group: { api: { width, height } }, updateParameters: (p) => Object.assign(panel.params, p), setTitle: (t) => { panel.title = t; } };
      panels.push(panel);
    } };
}

test('a further copy opens as the first one looks, on its longer side, and its number closes it alone', () => {
  setFacilityTopology(TWO);
  const dock = fakeDock(400, 900); dock.api.removePanel = (p) => dock.removePanel(p);
  const maps = createDockMaps(dock, { sideColumn: () => undefined, onFirst: () => {} });
  const field = { type: 'GROUND', field: 'AAAA' };
  maps.show(field, true);
  const show = { history: 3 }, place = { center: [35, 37], zoom: 15 };
  Object.assign(dock.api.getPanel('map').params, { place, show });
  maps.show({ ...field, copy: 2 }, true);
  assert.deepEqual(dock.added[1], { id: 'map-2', component: 'map', title: 'GROUND AAAA 2', params: { ...field, copy: 2, place, show }, position: { referencePanel: 'map', direction: 'below' } });
  assert.notEqual(dock.added[1].params.show, show, 'switches of its own');
  assert.deepEqual(maps.rows().map(r => [r.label, r.open, r.copies.length]), [['GROUND AAAA', true, 2]]);
  maps.show({ ...field, copy: 2 }, false);
  assert.deepEqual(maps.list(), [{ id: 'map', title: 'GROUND AAAA' }]);
  maps.show({ ...field, copy: 2 }, true);
  maps.show(field, false);
  assert.deepEqual(maps.list(), [], 'the slider closes all of them');
});

test('a new Approach map is opened on its own Facility\'s airspace, not on the Center\'s beside it', () => {
  setFacilityTopology(TWO);
  const area = (id, owner) => ({ properties: { id, owners: [owner] } }), mine = [area('N', 'NA'), area('M', 'MC')];
  assert.deepEqual(airspaceToFit(mine, 'NORTH').map(f => f.properties.id), ['N']);
  assert.equal(airspaceToFit(mine, null).length, 2);
});
