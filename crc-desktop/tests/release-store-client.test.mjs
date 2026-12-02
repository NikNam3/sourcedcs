/* DES-RELEASE-2 client lane (crc-sync docs/adr/0174): the release store mirror and its frames. */

import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';
import { freshGraph } from './helpers/fresh-graph.mjs';

const field = (modes) => ({ facilityId: 'INCIRLIK', airportIcao: 'LTAG', runwayEnds: ['05', '23'], modes,
  releasePositions: [{ facilityId: 'INCIRLIK', positionId: 'AP' }], towerPositions: [{ facilityId: 'INCIRLIK', positionId: 'LC' }] });
const req = (id, state = 'OPEN', extra = {}) => ({ flightDataId: id, rev: 1, state, requestedAt: 1, releasePositions: [{ facilityId: 'INCIRLIK', positionId: 'AP' }], flight: { acid: id }, answer: null, ...extra });

async function load() {
  const g = freshGraph();
  const store = await g.import('panels/efsp/release/release-store-client.js');
  store._resetReleaseStoreForTest();
  return { g, store };
}

test('a snapshot slice replaces everything and is no switch change', async () => {
  const { store } = await load();
  store.replaceReleases({ airfields: [field({ '05': 'AUTO', 23: 'ON_REQ' })], requests: [req('f1')] });
  assert.equal(store.getReleaseAirfield('INCIRLIK').modes['23'], 'ON_REQ');
  assert.equal(store.getReleaseRequest('f1').state, 'OPEN');
  assert.deepEqual(store.lastSwitchChanges(), []);
  store.replaceReleases(null);
  assert.deepEqual(store.getReleaseAirfields(), []);
  assert.deepEqual(store.getReleaseRequests(), []);
});

test('a delta updates and removes requests, and names the ends whose switch moved', async () => {
  const { store } = await load();
  store.replaceReleases({ airfields: [field({ '05': 'AUTO', 23: 'AUTO' })], requests: [req('f1'), req('f2')] });
  store.applyReleaseDelta({ requests: { updated: [req('f1', 'RELEASED')], gone: ['f2'] } });
  assert.equal(store.getReleaseRequest('f1').state, 'RELEASED');
  assert.equal(store.getReleaseRequest('f2'), null);
  assert.deepEqual(store.lastSwitchChanges(), [], 'no airfields, no switch moved');
  store.applyReleaseDelta({ airfields: [field({ '05': 'AUTO', 23: 'ON_REQ' })], requests: { updated: [], gone: [] } });
  assert.deepEqual(store.lastSwitchChanges(), [{ facilityId: 'INCIRLIK', airportIcao: 'LTAG', runwayEnd: '23', mode: 'ON_REQ' }]);
  store.applyReleaseDelta({ requests: { updated: [], gone: [] } });
  assert.deepEqual(store.lastSwitchChanges(), [], 'read once: the next delta has its own');
});

test('the releases store is the sixth synced store: its cursor is adopted from the snapshot and its frames', async () => {
  const g = freshGraph();
  const S = await g.import('panels/efsp/efsp-state.js');
  const reg = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/efsp/release/release-messages.js');
  S._resetEfspStateForTest();
  assert.ok(S.STORE_SYNC.some(d => d.key === 'releases' && d.seqKey === 'releaseSeq' && d.epochKey === 'releaseEpoch' && d.gapFromDeltas === false));
  S.applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], bays: [], releases: { airfields: [field({ '05': 'AUTO' })], requests: [req('f1')] },
    storeSeqs: { releases: 4 }, storeEpochs: { releases: 'r1' } });
  assert.deepEqual(S.getEfspStoreSync('releases'), { seq: 4, epoch: 'r1' });
  const store = await g.import('panels/efsp/release/release-store-client.js');
  assert.equal(store.getReleaseRequest('f1').state, 'OPEN');
  reg.dispatchEfspMessage({ version: 1, type: 'efsp-release-delta', releaseSeq: 5, releaseEpoch: 'r1', requests: { updated: [req('f1', 'HOLD')], gone: [] } });
  assert.deepEqual(S.getEfspStoreSync('releases'), { seq: 5, epoch: 'r1' });
  assert.equal(store.getReleaseRequest('f1').state, 'HOLD');
  assert.ok(reg.registeredEfspTypes().includes('efsp-release-ack'));
});
