// A window is added also when the server has tidied the air plan up in between (ship/once-more.js): seen live on 2026-12-28, the recovery of an event was missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAdding, sendAdding } from '../app/public/js/panels/ship/once-more.js';

const OK = { ok: true }, STALE = { ok: false, refusal: { code: 'STALE_FACT' } }, NO = { ok: false, refusal: { code: 'BAD_ARGS' } };
async function sent(...acks) {
  let n = 0, waits = 0;
  const ack = await sendAdding(async () => acks[Math.min(n++, acks.length - 1)], async () => { waits += 1; });
  return { ack, n, waits };
}

test('based on what was there before: sent again, and no more than four times', async () => {
  assert.deepEqual(await sent(STALE, OK), { ack: OK, n: 2, waits: 1 });
  assert.deepEqual(await sent(STALE), { ack: STALE, n: 4, waits: 3 });
});

test('taken, refused for another reason, or without an answer: once', async () => {
  for (const ack of [OK, NO, null]) assert.deepEqual(await sent(ack), { ack, n: 1, waits: 0 });
});

test('only what adds a window: a change or a closing was meant for what the controller saw', () => {
  assert.ok(isAdding('WIN LAUNCH 1200 E1') && isAdding('WIN RECOVERY'));
  for (const text of ['CHG W2 T1', 'X WIN W2', 'CLOSE W2', 'WINDOW']) assert.equal(isAdding(text), false, text);
});
