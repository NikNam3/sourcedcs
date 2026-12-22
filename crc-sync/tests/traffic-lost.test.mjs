// A flight whose aircraft is lost in DCS (docs/adr/0197): who ends its strip and when, and what must not end one. That the
// spawner does not count it: traffic-app.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dcsKit } from './helpers/dcs-kit.mjs';

const MINUTE = 60;
const MID = 'CTR_MID';

/** A flight in DCS, held by MID, the automatic Center at work. */
async function inDcs() {
  const k = dcsKit({ automatic: true });
  const id = k.fly({ pos: MID, route: ['EASTA', 'OUTER'], at: { lat: 35, lon: 31.5 } });
  assert.ok(await k.run(10 * MINUTE, () => k.inDcs()));
  await k.run(MINUTE);
  return { k, id, life: (kit = k) => kit.record(id)?.life ?? { state: 'ENDED' } };
}
const shootDown = (k) => k.ours.gone(k.dcs.kill('CRC-TEST1'));
const itemsOf = (k, id) => k.flight.store.items(id).filter(i => i.source === 'controller').length;

test('lost with the automatic Center: it does nothing more with the flight and ends the strip after five minutes', async () => {
  const { k, id, life } = await inDcs();
  shootDown(k);
  const before = itemsOf(k, id);
  await k.run(5 * MINUTE + 20);
  assert.deepEqual([life().state, itemsOf(k, id)], ['ACTIVE', before]);
  await k.run(20);
  assert.deepEqual([life().state, k.refusals()], ['ENDED', []]);
  await k.run(MINUTE);
  assert.deepEqual([k.orders('spawn'), k.trackOf()], [1, null]);
});

test('lost with a handoff open: nobody accepts it, and the holder\'s strip goes', async () => {
  const { k, id, life } = await inDcs();
  assert.ok(await k.run(40 * MINUTE, () => Boolean(k.offer(id))));
  shootDown(k);
  await k.run(MINUTE);
  assert.equal(k.record(id).facts.control.values.holder, MID);
  assert.ok(k.offer(id), 'not accepted, not withdrawn');
  await k.run(5 * MINUTE);
  assert.equal(life().state, 'ENDED');
});

test('lost with a human: it is theirs as long as they stay, over a restart too, then the automatic Center ends it', async () => {
  const { k, life } = await inDcs();
  k.signOn(MID);
  shootDown(k);
  await k.run(20 * MINUTE);
  assert.equal(life().state, 'ACTIVE');
  k.fleet.stop();
  const again = dcsKit({ automatic: true, dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  again.signOn(MID);
  await again.run(10 * MINUTE);
  assert.equal(life(again).state, 'ACTIVE');
  again.signOff(MID);
  await again.run(2 * MINUTE);
  assert.equal(life(again).state, 'ENDED');
});

for (const why of ['mission load', 'restart', 'link down', 'no airspace']) {
  test(`a target missing for another reason ends no strip: ${why}`, async () => {
    let { k, life } = await inDcs();
    if (why === 'mission load') { shootDown(k); k.trackStore.clear(); k.pilot.missionLoaded(); }
    if (why === 'link down') { shootDown(k); await k.run(5); k.link.up = false; }
    if (why === 'no airspace') { k.trackStore.clear(); k.sky.isKnown = false; }
    if (why === 'restart') { k.fleet.stop(); k = dcsKit({ automatic: true, dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs }); }
    await k.run(8 * MINUTE, undefined, { jumps: true });
    assert.equal(life(k).state, 'ACTIVE');
    k.sky.isKnown = true;
    k.link.up = true;
    await k.run(MINUTE, undefined, { jumps: true });
    assert.ok(k.trackOf(), 'it flies on');
  });
}
