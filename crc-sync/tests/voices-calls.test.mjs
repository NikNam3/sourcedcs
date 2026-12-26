// The simulated pilots on the air (docs/adr/0196), over the real flight runtime: who is answered, what is dropped, and when a
// call may start. helpers/voices-kit.mjs has the Centers, their frequencies and the fakes; every readback is due 2 s after the
// entry. The calls a pilot makes unasked: voices-own-calls.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voicesKit } from './helpers/voices-kit.mjs';

const WEST = 'CTR_WEST', MID = 'CTR_MID', NORTH = 'CTR_NORTH';
const IN_WEST = { lat: 35, lon: 27 };
const ROUTE = ['WESTA', 'WESTB', 'MIDAA', 'MIDBB'];

/** A human at `pos` with one flight on the frequency, everything of the start said or gone. */
async function atWork(pos = WEST, options = {}) {
  const k = voicesKit(options);
  k.signOn(pos);
  const id = k.fly({ callsign: 'THY643', pos, route: ROUTE, at: IN_WEST });
  await k.pass(4);
  assert.deepEqual(k.texts(), [], 'a flight that is only there says nothing');
  const type = (text, on = id) => { const out = k.type(pos, on, text); assert.equal(out.ok, true, JSON.stringify(out.refusal)); };
  return { ...k, id, type };
}

test('an instruction is read back on the Position\'s frequency a few seconds later, once', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(1);
  assert.deepEqual(k.sent, []);
  await k.pass(9);
  assert.deepEqual(k.texts(), ['Climb and maintain flight level three seven zero, leaving flight level three five zero, turkish six four three.']);
  assert.deepEqual(k.heard(), [120300]);
  assert.deepEqual(k.sent.map(p => [p.audio.length, p.packetNumber, p.retransmissionCount]), [[1, 1, 0], [2, 2, 0], [1, 3, 0]]);
  assert.ok(k.sent.every(p => p.guid === k.conns[0].guid && p.originalGuid === p.guid));
});

test('several instructions, on one line or typed while the pilot thinks, are one call', async () => {
  const k = await atWork();
  k.type('H090 370');
  await k.pass(1);
  k.type('S280');
  await k.pass(6);
  assert.deepEqual(k.texts().slice(-1), ['Fly heading zero niner zero, climb and maintain flight level three seven zero, leaving flight level three five zero, maintain two eight zero knots, turkish six four three.']);
  assert.equal(k.heard().length, 1);
});

test('shot down before it is said, and after: the pilot is silent', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(1);
  k.vanish(k.id);
  await k.pass(10);
  k.type('390');
  k.type(`FC ${MID}`);
  k.signOn(MID);
  await k.pass(20);
  assert.deepEqual(k.sent, []);
});

test('undone before it is said: silence; undone in part: the rest', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(1);
  assert.equal(k.undo(WEST, k.id).ok, true);
  await k.pass(6);
  assert.deepEqual(k.sent, []);
  k.type('H090');
  k.type('370');
  assert.equal(k.undo(WEST, k.id).ok, true);
  await k.pass(6);
  assert.equal(k.texts().at(-1), 'Fly heading zero niner zero, turkish six four three.');
  assert.equal(k.heard().length, 1);
});

test('replaced before it is said: only the new one; given again as it was: said again', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(1);
  k.type('390');
  await k.pass(6);
  assert.equal(k.texts().at(-1), 'Climb and maintain flight level three niner zero, leaving flight level three five zero, turkish six four three.');
  assert.equal(k.heard().length, 1);
  k.type('390');
  await k.pass(6);
  assert.equal(k.heard().length, 2);
  k.type('410');
  k.type('390');
  await k.pass(6);
  assert.match(k.texts().at(-1), /flight level three niner zero/, 'back to the old altitude is an instruction too');
  assert.equal(k.heard().length, 3);
});

test('nobody human there: silence, also for a call that waited when they signed off', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(1);
  k.signOff(WEST);
  await k.pass(30);
  assert.deepEqual(k.sent, []);
});

test('sign-off in mid-call: the call on the air is finished', async () => {
  const k = await atWork();
  k.piper.frames = Array.from({ length: 50 }, () => Buffer.from([7])); // two seconds
  k.type('370');
  let isOff = false;
  await k.pass(6, () => { if (k.sent.length && !isOff) { assert.ok(k.sent.length < 50); k.signOff(WEST); isOff = true; } });
  assert.equal(k.sent.length, 50);
});

test('a player\'s flight has a voice of its own: silence', async () => {
  const k = await atWork();
  const player = k.fly({ callsign: 'UZI11', pos: WEST, route: ROUTE, at: { lat: 34, lon: 27 }, player: true });
  await k.pass(4);
  k.type('370', player);
  await k.pass(6);
  assert.deepEqual(k.texts(), []);
});

test('civil on VHF, military on UHF, one band only on that one, none at all silent and logged once', async (t) => {
  await t.test('military', async () => {
    const k = await atWork();
    const reach = k.fly({ callsign: 'RCH342', pos: WEST, route: ROUTE, at: { lat: 34, lon: 27 }, aircraft: { type: 'C17', wake: 'H', military: true } });
    await k.pass(3);
    k.type('370');
    k.type('390', reach);
    await k.pass(6);
    assert.deepEqual(k.heard(), [120300, 251000]);
    const [civil, military] = k.asked;
    assert.deepEqual([civil.model, military.model], ['en_US-l2arctic-medium', 'en_US-libritts_r-medium']);
    assert.deepEqual([civil.speed, military.speed], [k.settings.civil.speed, k.settings.military.speed]);
    assert.deepEqual([civil.sound, military.sound], ['plain', 'hard']);
    assert.ok(k.settings.military.speakers.includes(military.speaker), 'one of the speakers chosen for the military');
    assert.match(military.text, /reach three four two heavy\.$/);
    k.type('410');
    await k.pass(6);
    assert.equal(k.asked[2].speaker, civil.speaker, 'a flight keeps its voice');
    assert.notEqual(military.speaker, civil.speaker);
  });
  await t.test('one band', async () => {
    const k = await atWork(WEST, { frequencies: { CTR_WEST: [251.0], CTR_MID: [], CTR_EAST: [], CTR_NORTH: [] } });
    k.type('370');
    await k.pass(6);
    assert.deepEqual(k.heard(), [251000]);
  });
  await t.test('none', async () => {
    const k = await atWork(WEST, { frequencies: { CTR_WEST: [], CTR_MID: [], CTR_EAST: [], CTR_NORTH: [] } });
    k.type('370');
    await k.pass(4);
    k.type('390');
    await k.pass(6);
    assert.deepEqual([k.texts(), k.sent, k.warned('no frequency').length], [[], [], 1]);
  });
});

test('a call waits for a gap on its frequency; another frequency is not held up', async () => {
  const k = await atWork();
  k.signOn(NORTH, WEST);
  k.type('370');
  await k.pass(6, () => k.conns[0].hear(120300));
  assert.deepEqual(k.sent, []);
  await k.pass(1);
  assert.deepEqual(k.sent, [], 'one second of quiet is no gap');
  await k.pass(2);
  assert.equal(k.heard().length, 1);
});

test('two calls on one frequency go one after the other with a gap between', async () => {
  const k = await atWork();
  const other = k.fly({ callsign: 'MEA9', pos: WEST, route: ROUTE, at: { lat: 34, lon: 27 } });
  await k.pass(2);
  k.piper.frames = Array.from({ length: 25 }, () => Buffer.from([7])); // one second
  k.type('370');
  k.type('370', other);
  const starts = [];
  await k.pass(12, () => { if (k.sent.length && (starts.length === 0 || k.sent.length > 25 && starts.length === 1)) starts.push(k.t.wall); });
  assert.equal(k.sent.length, 50);
  assert.ok(starts[1] - starts[0] >= 2500, `${starts[1] - starts[0]} ms`);
  assert.match(k.texts()[1], /cedar jet niner/);
});

test('a stall while a call goes out moves the rest of it back, nothing is sent in a burst', async () => {
  const k = await atWork();
  k.piper.frames = Array.from({ length: 50 }, (_, i) => Buffer.from([i]));
  const at = [];
  const send = k.sent.push.bind(k.sent);
  k.sent.push = (p) => { at.push(k.t.wall); return send(p); };
  k.type('370');
  await k.pass(3);
  assert.ok(at.length > 5 && at.length < 45, `${at.length} sent before the stall`);
  k.t.wall += 700;
  k.voices.tick();
  k.stall();
  await k.pass(5);
  assert.equal(at.length, 50);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 40, `frame ${i} came ${at[i] - at[i - 1]} ms after the one before`);
});

test('no gap for a minute: the call is given up, logged once', async () => {
  const k = await atWork();
  k.type('370');
  await k.pass(70, () => k.conns[0].hear(120300));
  await k.pass(5);
  assert.deepEqual([k.sent, k.warned('given up').length], [[], 1]);
});

test('text to speech down: silent, logged once, back when it answers', async () => {
  const k = await atWork();
  k.piper.isUp = false;
  k.type('370');
  await k.pass(4);
  k.type('390');
  await k.pass(4);
  assert.deepEqual([k.sent, k.warned('no text to speech').length], [[], 1]);
  assert.equal(k.record(k.id).facts.vertical.values.alt, 390, 'the flight flies on');
  k.piper.isUp = true;
  k.type('410');
  await k.pass(6);
  assert.deepEqual([k.heard().length, k.warned('answers again').length], [1, 1]);
});

test('SRS down: nothing is sent and nothing waits for ever', async () => {
  const k = await atWork();
  k.conns.forEach(c => { c.isUp = false; });
  k.type('370');
  await k.pass(70);
  k.conns.forEach(c => { c.isUp = true; });
  await k.pass(5);
  assert.deepEqual(k.sent, []);
});

/** The aircraft climbs 6,000 ft a minute from `fromFt`, whatever its strip says: call it every quarter second. */
function climbing(k, id, fromFt) {
  const start = k.t.wall;
  return () => { k.acOf(id).levelFt = fromFt + (k.t.wall - start) / 10; };
}

test('a readback while the aircraft reaches the altitude: its words stay, and its sound is made once', async () => {
  const k = await atWork();
  k.piper.takesMs = 5000;
  const climb = climbing(k, k.id, 36_500);
  climb();
  await k.pass(1);
  k.type('370');
  await k.pass(12, climb);
  assert.deepEqual(k.texts(), ['Climb and maintain flight level three seven zero, turkish six four three.']);
  assert.equal(k.heard().length, 1);
});

test('a crossing: read back when it can be made, "unable" when not, and that text stands still', async () => {
  const far = await atWork();
  far.type('240 @WESTB'); // 140 NM ahead
  await far.pass(4);
  assert.deepEqual(far.texts(), ['Cross westb at flight level two four zero, turkish six four three.']);
  const near = await atWork();
  near.piper.takesMs = 5000;
  near.type('240 @WESTA'); // 49 NM ahead, 6 minutes: made
  near.type('150 @WESTA'); // 20,000 ft down in them: too much
  await near.pass(12);
  assert.deepEqual(near.texts(), ['Unable to cross westa at flight level one five zero, turkish six four three.']);
  assert.equal(near.heard().length, 1);
});

test('a crossing where the flight is not going: unable', async () => {
  const k = await atWork();
  k.type('240 @EASTA');
  await k.pass(4);
  assert.deepEqual(k.texts(), ['Unable to cross easta at flight level two four zero, turkish six four three.']);
});
