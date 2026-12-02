// DES-ROLES §4.4 (docs/wip/ROLES-PLAN-S3.md Task 3): a CreateStrip names its Facility. There is no default: a call
// without one throws instead of sending a message crc-sync would have to guess the Board of.

import test from 'node:test';
import assert from 'node:assert/strict';

import './helpers/client-env.mjs';
import { freshGraph } from './helpers/fresh-graph.mjs';

test('sendEfspCreateStrip with no Facility throws', async () => {
  const ws = await freshGraph().import('panels/efsp/efsp-ws.js');
  const op = { kind: 'CreateStrip', bayId: 'gc-taxi-out', rackId: 'main' };
  assert.throws(() => ws.sendEfspCreateStrip('GC', op, undefined), /no Facility/);
  assert.throws(() => ws.sendEfspCreateStrip('GC', op, null), /no Facility/);
  assert.throws(() => ws.sendEfspCreateStrip('GC', op), /no Facility/);
});
