import test from 'node:test';
import assert from 'node:assert/strict';

/* The carrier's pure modules the ship machine keeps (H204: the carrier runtime, carrier-store.js and carrier-tick.js, is
   off; STATE-MODEL-PLAN-S2 Task 16): the sun at the ship and the hull config (docs/adr/0074). */

const { isNight, solarElevationDeg } = await import('../src/efsp/carrier/sun.js');
const hullConfig = await import('../src/efsp/carrier/hull-config.js');

test('the shipped hull is CVN-72 UNION, one hull', () => {
  const hulls = hullConfig.loadHulls();
  assert.equal(hulls.length, 1);
  assert.deepEqual(hulls[0].match, { unitName: 'UNION', type: 'CVN_72', coalition: 'own' });
  const ship = (id, unitName, shipType) => ({ id: `carrier:${id}`, type: 'carrier', carrierRadar: 'search', unitName, shipType, coalition: 3 });
  assert.equal(hullConfig.radarIsHull(hulls, 'CVN-72', ship(1, 'UNION', 'CVN_72'), null, { ownCoalition: 3 }), true);
  assert.equal(hullConfig.radarIsHull(hulls, 'CVN-72', ship(2, 'TARAWA', 'LHA_Tarawa'), null, { ownCoalition: 3 }), false);
});

test('the sun: noon over Syria in June is day, local midnight is night, and an unknown position is unknown', () => {
  const noon = Date.UTC(2026, 5, 1, 9, 0); // ~12:00 local at 36E
  const midnight = Date.UTC(2026, 5, 1, 21, 0);
  assert.ok(solarElevationDeg(35, 36, noon) > 60);
  assert.equal(isNight(35, 36, noon), false);
  assert.equal(isNight(35, 36, midnight), true);
  assert.equal(isNight(null, 36, noon), null);
});
