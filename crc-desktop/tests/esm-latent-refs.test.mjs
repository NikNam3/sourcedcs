/* Two reads of names no module declared (ESM-1 findings, fixed by ESM-GUARDS). Both threw a ReferenceError when
 * they ran, and neither runs at module top level, so the module-graph test could not see them.
 */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { indicatedToApi } from '../app/public/js/panels/altitude-panel.js';
import { buildExtendedCenterline } from '../app/public/js/geojson.js';
import { setCenterlines } from '../app/public/js/view-state.js';
import { _setCoverageRadars } from '../app/public/js/picture.js';

test('the altitude calculator: 10,000 ft indicated at QNH 29.92 and 15 C is about 10,000 ft true', () => {
  const ft = indicatedToApi(10000, 29.92 * 3386.389, 288.15);
  assert.ok(ft > 9500 && ft < 10600, `${ft} ft is not near 10,000`);
});

test('the extended centreline draws with its ticks, and each tick is perpendicular to the runway', () => {
  const apt = { name: 'Incirlik', lat: 37.0, lon: 35.42 };
  const RWY_TRUE = 50;
  setCenterlines([{ apt, trueDeg: RWY_TRUE }, { apt: { ...apt, name: 'Elsewhere' }, trueDeg: 10 }]); // the second has no radar we look through
  _setCoverageRadars([{ id: 'app:Incirlik', type: 'approach', airport: 'Incirlik' }]);
  try {
    const fc = buildExtendedCenterline(8, 25);
    assert.deepEqual([buildExtendedCenterline(8, 0).features, buildExtendedCenterline(8, undefined).features], [[], []], 'switched off, and on a map without one');
    const line = fc.features.filter(f => f.properties.kind === 'centerline');
    const ticks = fc.features.filter(f => f.properties.kind === 'tick');
    assert.equal(line.length, 1, 'the centreline itself is drawn');
    assert.ok(ticks.length >= 3, `ticks: ${ticks.length}`);
    // local metres east/north of the airfield
    const mPerDegLat = 111320, mPerDegLon = 111320 * Math.cos(apt.lat * Math.PI / 180);
    const vec = ([lon1, lat1], [lon2, lat2]) => [(lon2 - lon1) * mPerDegLon, (lat2 - lat1) * mPerDegLat];
    const [cx, cy] = vec(...line[0].geometry.coordinates);
    for (const t of ticks) {
      const [tx, ty] = vec(...t.geometry.coordinates);
      const cos = (cx * tx + cy * ty) / (Math.hypot(cx, cy) * Math.hypot(tx, ty));
      assert.ok(Math.abs(cos) < 0.01, `tick is not perpendicular to the runway (cos ${cos})`);
    }
  } finally {
    setCenterlines([]);
    _setCoverageRadars([]);
  }
});
