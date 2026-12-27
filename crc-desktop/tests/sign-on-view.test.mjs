/* What the sign-on map draws (panels/sign-on/view.js, map-layers.js, label-point.js, column.js's button). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupedByPlace, isStuck, namesOf, placeState, positionState } from '../app/public/js/panels/sign-on/view.js';
import { boundsOf, featuresOf } from '../app/public/js/panels/sign-on/map-layers.js';
import { labelPoint } from '../app/public/js/panels/sign-on/label-point.js';
import { goText } from '../app/public/js/panels/sign-on/column.js';

const box = (s, w) => ({ source: 'POLYGON', points: [[s, w], [s, w + 2], [s + 2, w + 2], [s + 2, w]] });
const sector = { kind: 'AIRSPACE', facilityId: 'ACC', id: '15', name: 'ACC', at: null, positions: ['L15', 'U15'], outlines: [box(36, 34)], layers: [{ positionId: 'L15', letter: 'L', limits: '' }, { positionId: 'U15', letter: 'U', limits: '' }] };
const airport = { kind: 'AIRPORT', facilityId: 'TWR', id: 'XXXX', name: 'Field', at: { lat: 37, lon: 35 }, positions: ['GC', 'AP'], outlines: [box(36.5, 34.5)], layers: [] };
const picked = (over) => ({ draft: {}, asked: new Set(), answers: {}, holderOf: () => '', ...over });

test('how a Position and a place stand', () => {
  const c = picked({ draft: { ACC: ['L15'] }, answers: { ACC: { addable: [], droppable: [] } }, asked: new Set(['AP']), holderOf: (p) => (['AP', 'GC'].includes(p) ? 'MAGIC' : '') });
  assert.deepEqual(['L15', 'U15'].map(p => positionState('ACC', p, c)), ['mine', 'no']);
  assert.deepEqual(['GC', 'AP', 'LC'].map(p => positionState('TWR', p, c)), ['other', 'asked', 'free']);
  assert.equal(isStuck('ACC', 'L15', c), true);
  assert.deepEqual([placeState(sector, c), placeState(airport, c)], ['part', 'asked']);
  assert.equal(placeState(sector, picked({ draft: { ACC: ['L15', 'U15'] } })), 'mine');
});

test('names: a whole sector, a layer, a Position', () => {
  assert.equal(namesOf([sector, airport], ['L15', 'U15', 'AP']), '15 AP');
  assert.equal(namesOf([sector, airport], ['U15']), '15U');
  assert.deepEqual(groupedByPlace([sector, airport], ['AP']).map(g => [g.text, g.detail]), [['AP', 'XXXX']]);
});

test('an approach\'s airspace shows while its airport is looked at or worked, never else', () => {
  const dashed = (c, focus) => featuresOf([sector, airport], (p) => placeState(p, c), (p) => p === focus).places.features.filter(f => f.properties.dashed).length;
  assert.deepEqual([dashed(picked(), null), dashed(picked(), airport), dashed(picked({ draft: { TWR: ['AP'] } }), null)], [0, 1, 1]);
  assert.deepEqual(boundsOf([sector]), [[34, 36], [36, 38]]);
  assert.equal(boundsOf([]), null);
});

test('a ship has a mark of her own', () => {
  const ship = { ...airport, kind: 'SHIP', id: 'CV1', outlines: [] };
  const icon = (c) => featuresOf([ship, airport], (p) => placeState(p, c), () => false).marks.features.map(f => f.properties.icon);
  assert.deepEqual([icon(picked()), icon(picked({ draft: { TWR: ['AP'] } }))], [['ship', 'airport'], ['ship-mine', 'airport-mine']]);
});

test('a number stands inside its outline and away from the airport', () => {
  const ring = box(36, 34).points;
  const p = labelPoint(ring, [airport.at]);
  assert.ok(p.lat > 36 && p.lat < 38 && p.lon > 34 && p.lon < 36);
  assert.ok(Math.hypot(p.lat - 37, p.lon - 35) > 0.3);
  const corner = [[36, 34], [36, 36], [36.4, 36], [36.4, 34.4], [38, 34.4], [38, 34]];
  const c = labelPoint(corner);
  assert.ok(c.lat < 36.4 || c.lon < 34.4, 'an L: not in the empty corner');
});

test('the button says what it does', () => {
  const pending = { positions: [1], asks: [] };
  assert.deepEqual([goText({ signedOn: false, picks: true, pending }), goText({ signedOn: true, picks: true, pending }), goText({ signedOn: true, picks: false, pending }),
    goText({ signedOn: true, picks: true, pending: { positions: [], asks: [1] } })], ['SIGN ON', 'CHANGE', 'SIGN OFF', 'ASK']);
});
