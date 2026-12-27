/* How far out an Approach map goes and whose radars it keeps to (maps/zoom-limits.js, approach-radars.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { approachRadars } from '../app/public/js/maps/approach-radars.js';
import { approachLimits, groundLimits, updateZoomLimits } from '../app/public/js/maps/zoom-limits.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { _setCoverageRadars } from '../app/public/js/picture.js';

const NM = 1852;
const radar = (id, type, nm, grantedBy, lat = 37, lon = 35.4) => ({ id, type, rangeM: nm * NM, grantedBy, lat, lon });
const facility = (facilityId, ...ids) => ({ facilityId, displayOrder: 1, positions: ids.map(positionId => ({ positionId })) });
const RADARS = [radar('n-app', 'approach', 80, ['NA']), radar('n-apt', 'airport', 40, ['NA', 'NL']), radar('s-app', 'approach', 80, ['SA'], 34), radar('ctr', 'enroute', 250, ['MC'], 39)];
const ids = (list) => list.map(r => r.id);

test('an Approach map keeps to its own Facility\'s radars, whatever else is held', () => {
  setFacilityTopology([facility('NORTH', 'NA', 'NL'), facility('SOUTH', 'SA'), facility('MID', 'MC')]);
  assert.deepEqual(ids(approachRadars(RADARS, 'NORTH')), ['n-app']);
  assert.deepEqual(ids(approachRadars(RADARS, 'SOUTH')), ['s-app']);
  assert.deepEqual(ids(approachRadars(RADARS.slice(1), 'NORTH')), ['n-apt'], 'a tower has no approach radar: never the Center\'s');
  assert.deepEqual(ids(approachRadars(RADARS, undefined)), ['n-app', 's-app']);
});

/** What the panel shows at the furthest out, in NM each way, and whether the bounds hold it. */
function farthest(radars, width, height) {
  const { minZoom, bounds: [[west, south], [east, north]] } = approachLimits(radars, { width, height });
  const nmPerPx = 40075016.7 * Math.cos(37 * Math.PI / 180) / (512 * 2 ** minZoom) / NM;
  return { across: width * nmPerPx, up: height * nmPerPx, boundsAcross: (east - west) * 60 * Math.cos(37 * Math.PI / 180), boundsUp: (north - south) * 60 };
}
const near = (a, b, by = 2) => assert.ok(Math.abs(a - b) <= by, `${a} is not about ${b}`);

test('60 NM each way on the shorter side, on a tall and on a wide panel too: the bounds do not force the map closer', () => {
  for (const [w, h] of [[900, 900], [320, 1000], [1800, 400]]) {
    const f = farthest([RADARS[0]], w, h);
    near(Math.min(f.across, f.up), 120);
    assert.ok(f.boundsAcross >= f.across - 0.5 && f.boundsUp >= f.up - 0.5, `${w}x${h}: ${JSON.stringify(f)}`);
    assert.ok(Math.min(f.boundsAcross, f.boundsUp) >= 158, 'closer in it can be moved to the edge of what the radar sees');
  }
  near(farthest([RADARS[1]], 900, 900).across, 80); // a radar that reaches less
});

test('two approach radars of one Facility are both within it, and a panel of nearly no size asks for no impossible zoom', () => {
  const two = [RADARS[0], radar('n2', 'approach', 80, ['NA'], 37, 36.4)];
  assert.ok(farthest(two, 900, 900).across > 160);
  assert.equal(approachLimits(two, { width: 1, height: 1 }).minZoom, 0);
});

test('a Ground map goes out to the whole of its control zone on any panel, and 6 NM without one', () => {
  const at = { lat: 37, lon: 35.4 }, east = 5 / 60 / Math.cos(37 * Math.PI / 180);
  const circle = Array.from({ length: 65 }, (_, i) => [at.lon + east * Math.sin(i / 32 * Math.PI) * 1.4, at.lat + 5 / 60 * Math.cos(i / 32 * Math.PI) * 1.4]); // 7 NM
  const across = (zone, width, height) => {
    const { minZoom, bounds } = groundLimits(at, zone, { width, height });
    const nm = Math.min(width, height) * 40075016.7 * Math.cos(37 * Math.PI / 180) / (512 * 2 ** minZoom) / NM;
    assert.ok((bounds[1][1] - bounds[0][1]) * 60 >= nm - 0.5, 'the bounds do not force it closer');
    return nm;
  };
  for (const [w, h] of [[900, 900], [320, 1000], [1800, 400]]) {
    near(across(circle, w, h), 14 * 1.06, 0.3);
    near(across(null, w, h), 12, 0.3);
  }
});

test('a panel without a size gets no limits until it has one', () => {
  setFacilityTopology([facility('NORTH', 'NA')]);
  _setCoverageRadars(RADARS);
  const set = [], size = { clientWidth: 0, clientHeight: 0 };
  const map = { getContainer: () => size, setMinZoom: () => set.push('zoom'), setMaxBounds: () => set.push('bounds') };
  const view = { map, type: 'APPROACH', facility: 'NORTH' };
  updateZoomLimits(view);
  assert.deepEqual(set, []);
  Object.assign(size, { clientWidth: 600, clientHeight: 600 });
  updateZoomLimits(view);
  assert.deepEqual(set, ['zoom', 'bounds']);
  _setCoverageRadars([]);
});
