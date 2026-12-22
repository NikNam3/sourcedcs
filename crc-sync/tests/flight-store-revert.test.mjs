// The release revert's warning (H189, H190; STATE-MODEL-PLAN-S2 P5; questions.md Q33; mid-review R2 M9): Task 10's
// 1 Hz tick calls staffingChanged(), so a revert the engine refuses is warned once per end and refusal code, not every
// second; the mark clears when the revert passes or the end leaves REQUIRED. The engine's apply is wrapped before the
// store is loaded, so the test can make it refuse the revert (no shipped row refuses one today).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../src/flight/engine/apply.js');
const { refuse } = require('../src/flight/refusal.js');
const realApply = engine.apply;
const refusing = { code: null };
engine.apply = (world, input, ctx, deps) => (refusing.code && input.kind === 'revert'
  ? refuse(refusing.code, { detail: 'test' }) : realApply(world, input, ctx, deps));
const { storeKit, entry, ok, GRACE_MS } = await import('./helpers/flight-store-kit.mjs');

const warnings = (kit) => kit.logs.filter(l => l[0] === 'warn' && l[1] === 'release revert refused').map(l => [l[2].subject, l[2].refusal]);

test('a refused revert is warned once per end and code (mid-review R2 M9)', () => {
  const kit = storeKit();
  const store = kit.make();
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  kit.staffed.delete('AP');
  kit.t.wall += GRACE_MS;
  refusing.code = 'BAD_TRANSITION';
  for (let tick = 0; tick < 5; tick++) assert.deepStrictEqual(store.staffingChanged(), []);
  assert.deepStrictEqual(warnings(kit), [['LTAG/05', 'BAD_TRANSITION']], 'one warning over five ticks');
  refusing.code = 'BAD_ARGS';
  store.staffingChanged();
  store.staffingChanged();
  assert.deepStrictEqual(warnings(kit).length, 2, 'a new refusal code is warned again, once');
  // the end leaves REQUIRED (AP back, and sets it AUTO): the mark clears, a later refusal is warned again
  kit.staffed.add('AP');
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'AUTO' }));
  store.staffingChanged();
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  kit.staffed.delete('AP');
  store.staffingChanged();
  assert.deepStrictEqual(warnings(kit).length, 3);
  // the revert passes: the mark clears
  refusing.code = null;
  assert.equal(store.staffingChanged().length, 1);
  assert.equal(store.world().places['LTAG/05'].facts.releaseSwitch.state, 'AUTO');
});
