// A filed plan from a ship posts at that ship's departure controller (docs/adr/0222) and makes a flight record, no ship aircraft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { planKit, plan, answer, flightsNamed } from './helpers/plan-link-kit.mjs';
import { files, carrierWithArea } from './helpers/facsfac-kit.mjs';
import { twoShips, carrierFile } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createPlanRouting } = require('../src/flight-runtime/plans/routing.js');
const { createShipTest } = require('../src/flight-runtime/plans/ship-departure.js');

const navalTypes = JSON.parse(fs.readFileSync(new URL('../config/naval-types.json', import.meta.url), 'utf8'));
const fromShip = createShipTest({ navalTypes, missionShips: () => ['UNION'] });
const directoryOf = (...ships) => createDirectory(files(...ships).map(config => ({ config })));
const routingOf = (...ships) => createPlanRouting(directoryOf(...ships), { fromShip });
const from = (dep, over = {}) => plan({ depAerodrome: 'ZZZZ', otherInfo: `DEP/${dep} DOF/261208`, ...over });
const kit = () => planKit({ directory: directoryOf(carrierWithArea()), routing: { fromShip }, roles: carrierFile().positionRoles });
const at = (r, dep) => r.routePlan(from(dep))?.positionId ?? null;

test('her hull number, name and DCS type find her; the target is her departure controller', () => {
  const r = routingOf(carrierWithArea());
  for (const dep of ['CVN72', 'CVN-72', 'CVN_72', 'USS ABRAHAM LINCOLN', 'ABRAHAM LINCOLN']) assert.equal(at(r, dep), 'CV_DEP', dep);
  assert.deepEqual(r.routePlan(from('CVN72')), { facilityId: 'CARRIER', positionId: 'CV_DEP', pickup: false, leadMin: 45, purgeMin: 120 });
});

test('no route: another ship, a mission unit whose ship is not known', () => {
  const r = routingOf(carrierWithArea());
  for (const dep of ['CVN71', 'USS THEODORE ROOSEVELT', 'STENNIS', 'UNION']) assert.equal(at(r, dep), null, dep);
});

test('two ships: each plan at the ship it names', () => {
  const r = routingOf(...twoShips());
  assert.deepEqual([at(r, 'CVN72'), at(r, 'CVN71')], ['CV_DEP', 'CV_DEP_71']);
});

test('a ship without a departure controller: the Air Boss; two of the role are no target', () => {
  const none = carrierFile();
  none.ships.CVN72.positions = none.ships.CVN72.positions.filter(p => p !== 'CV_DEP');
  assert.equal(at(routingOf(none), 'CVN72'), 'CV_PRIFLY');
  const two = carrierFile();
  two.positionRoles.CV_HANDLER = two.positionRoles.CV_DEP;
  assert.equal(at(routingOf(two), 'CVN72'), null);
});

test('it posts HELD there with a beacon and its plan FILED, as an ordinary flight; no ship aircraft', () => {
  const { store, link, logs } = kit();
  link.onPlans(answer(from('CVN72', { aircraftId: 'UNION11' }), from('CVN71', { id: 18, aircraftId: 'UNION12' })));
  link.tick();
  const [f, ...more] = flightsNamed(store, 'UNION11');
  assert.equal(more.length, 0);
  assert.deepEqual([f.facts.control.state, f.facts.control.values.holder, f.facts.plan.state, f.facts.surface.state], ['HELD', 'CV_DEP', 'FILED', 'PARKED']);
  assert.ok(f.beacon);
  assert.equal(link.planTargetOf(f.id), 'CV_DEP');
  assert.deepEqual(Object.keys(store.world().shipAircraft), []);
  assert.deepEqual(flightsNamed(store, 'UNION12'), []);
  assert.deepEqual(logs.filter(l => /from a ship/.test(l[1])).map(l => l[2]), [{ planId: '18' }]);
});

test('a plan gone, or filed again from the airfield, leaves the ship', () => {
  const { store, link } = kit();
  link.onPlans(answer(from('CVN72')));
  const first = flightsNamed(store, 'VIPER11')[0].id;
  link.onPlans(answer(plan({ depAerodrome: 'OLKA', amendedAt: '2026-12-08T11:50:00.000Z' })));
  assert.deepEqual(store.world().flights[first].life, { state: 'ENDED', reason: 'REROUTED' });
  assert.equal(flightsNamed(store, 'VIPER11').find(f => f.life.state === 'ACTIVE').facts.control.values.holder, 'CTR');
});
