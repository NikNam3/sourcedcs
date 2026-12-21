// The DD1801 OPS files from a stereo route (docs/wip/DES-STEREO.md §5): an ordinary plan, IFR and military, the route,
// level and aerodromes from the record, the time real Zulu dated by DOF, filed by the controller's own account.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { stereoPlan } = await import('../src/flight-runtime/plans/file-stereo.js');

const KEMER1 = { route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' }, active: true, description: 'note' };
const USER = { sub: 'u-1', name: 'Viper' };
// The mission clock runs 3 h 10 min behind the wall clock.
const WALL = Date.UTC(2026, 11, 21, 18, 40);
const MISSION = Date.UTC(2026, 11, 21, 15, 30);

const plan = (over = {}) => stereoPlan(KEMER1, { callsign: 'VIPER11', aircraft: { count: 1, type: 'F16', wake: '' }, atMs: null,
  user: USER, wallNow: WALL, missionNow: MISSION, ...over });

test('the plan is IFR and military, with the record\'s route, level and aerodromes, never the stereo name', () => {
  const p = plan();
  assert.deepEqual({ ...p, submittedBy: undefined, depTime: undefined, otherInfo: undefined }, {
    aircraftId: 'VIPER11', flightRules: 'I', typeOfFlight: 'M', numAircraft: 1, aircraftType: 'F16', wtc: 'M',
    depAerodrome: 'LTAG', destAerodrome: 'LTAG', route: 'DCT KEMER DCT DAN LTAG', levelUnit: 'F', levelValue: '220',
    submittedBy: undefined, depTime: undefined, otherInfo: undefined,
  });
});

test('filed by the controller\'s account', () => {
  assert.deepEqual(plan().submittedBy, { sub: 'u-1', name: 'Viper' });
});

test('no time is now: the wall clock\'s time, dated by DOF', () => {
  const p = plan();
  assert.equal(p.depTime, '1840');
  assert.equal(p.otherInfo, 'DOF/261221');
});

test('a mission time is converted to real Zulu, and DOF names the real day', () => {
  // 2050 mission is 2050 + 3:10 = 0000 real, the next day.
  const p = plan({ atMs: Date.UTC(2026, 11, 21, 20, 50) });
  assert.equal(p.depTime, '0000');
  assert.equal(p.otherInfo, 'DOF/261222');
});

test('the count and a typed wake category are kept; with none typed, the type\'s own', () => {
  const p = plan({ aircraft: { count: 2, type: 'F16', wake: '' } });
  assert.equal(p.numAircraft, 2);
  assert.equal(p.wtc, 'M');
  assert.equal(plan({ aircraft: { count: 1, type: 'K35R', wake: 'H' } }).wtc, 'H');
  assert.equal(plan({ aircraft: { count: 1, type: 'ZZZ1', wake: '' } }).wtc, '', 'an unknown type gets none, never a guess');
});

// The SOT's own check of a filed plan (sot/src/domains/flight-plans/validate.ts) takes what crc-sync builds from each of
// the squadron's routes (the one copy of them, sot/tests/fixtures/routes/stereo-routes.json) unchanged, and the plan
// posts at its time: the body is never tried against a fake alone.
test('the SOT takes the plan of each shipped route unchanged, and its time reads back as filed', async () => {
  const { validateFlightPlanChange } = await import('../../sot/src/domains/flight-plans/validate.ts');
  const { realDepartureMs } = await import('../src/flight-runtime/plans/plan-time.js');
  const fs = await import('node:fs');
  const routes = JSON.parse(fs.readFileSync(new URL('../../sot/tests/fixtures/routes/stereo-routes.json', import.meta.url), 'utf8'));
  assert.equal(routes.length, 4);
  for (const { key, record } of routes) {
    const filed = stereoPlan(record, { callsign: 'VIPER11', aircraft: { count: 2, type: 'F16', wake: '' }, atMs: null, user: USER, wallNow: WALL, missionNow: MISSION });
    const checked = validateFlightPlanChange({ op: 'file', plan: filed });
    assert.equal(checked.ok, true, `${key}: ${checked.detail}`);
    for (const field of ['aircraftId', 'route', 'depAerodrome', 'destAerodrome', 'levelUnit', 'levelValue', 'depTime', 'otherInfo']) {
      assert.equal(checked.value.plan[field], filed[field], `${key}: ${field}`);
    }
    assert.equal(realDepartureMs(checked.value.plan), WALL, key);
  }
});
