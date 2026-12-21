import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/* Which runways of a field depend on each other (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X converging-runway logic):
 * two runways that cross, or whose extended centrelines meet within CONVERGE_M of both. */

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { runwayLayout, CONVERGE_M } = require('../src/alerts/runway-layout.js');

const FIX = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (n) => ({ config: JSON.parse(fs.readFileSync(path.join(FIX, `efsp-facility-${n}.json`), 'utf8')) });
const directory = createDirectory([read('incirlik'), read('konya'), read('center')]);

test('the Konya fixture: 05/23 and 18/36 cross, so each depends on the other', () => {
  const l = runwayLayout('LTAN', directory.fieldLayout('LTAN'));
  assert.deepEqual(l.runways.map(r => [r.id, r.widthM.toFixed(1)]), [['05/23', '45.1'], ['18/36', '29.9']]);
  assert.deepEqual([...l.dependent.get('05/23')], ['18/36']);
  assert.deepEqual([...l.dependent.get('18/36')], ['05/23']);
  assert.deepEqual(l.runways[0].ends.map(e => e.end), ['LTAN/05', 'LTAN/23']);
});

test('one runway depends on nothing; extended centrelines meeting far away do not count', () => {
  assert.equal(runwayLayout('LTAG', directory.fieldLayout('LTAG')).dependent.get('05/23').size, 0);
  assert.ok(CONVERGE_M >= 1000);
  const far = { runways: [
    { id: '09/27', widthFt: 100, ends: { '09': { threshold: { lat: 37, lon: 35 }, headingTrue: 90 }, '27': { threshold: { lat: 37, lon: 35.03 }, headingTrue: 270 } } },
    { id: '18/36', widthFt: 100, ends: { '18': { threshold: { lat: 37.2, lon: 35.1 }, headingTrue: 180 }, '36': { threshold: { lat: 37.17, lon: 35.1 }, headingTrue: 0 } } },
  ], taxiways: [] };
  assert.equal(runwayLayout('X', far).dependent.get('09/27').size, 0, 'the centrelines meet ~20 km from 18/36');
  const near = structuredClone(far);
  near.runways[1].ends['18'].threshold = { lat: 37.03, lon: 35.035 };
  near.runways[1].ends['36'].threshold = { lat: 37.005, lon: 35.035 };
  assert.deepEqual([...runwayLayout('X', near).dependent.get('09/27')], ['18/36'], 'converging: 18/36 ends ~500 m off 09/27\'s extended centreline');
});
