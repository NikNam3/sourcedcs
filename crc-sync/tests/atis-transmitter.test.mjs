// The ATIS transmitter (ADR 0189): a field's broadcast played on its UHF and optional VHF records at once, again 5 s after it
// has played, until the loop stops it. One SRS connection per field, whatever is played: DCS-gRPC's Transmit, used before,
// left one open for every broadcast. The SRS server is the in-memory one of crc-desktop's tests; every socket is counted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTransmitter } = require('../src/atis/transmitter.js');
const { transmitHz } = require('../src/atis/frequencies.js');
const { createAtisSpeech, SILENCE, PAUSE_FRAMES } = require('../src/atis/speech.js');
const { createRelaySrsClient } = require('../src/radio/relay-srs-client.js');
const { createSrsRouter } = require('../../crc-desktop/tests/helpers/srs-router.js');

test('transmitHz: UHF first, a VHF outside the VHF band skipped with its problem, one transmit when both are equal', () => {
  assert.deepEqual(transmitHz('LTAG', { uhf: 251.1, vhf: 122.1 }), { hz: [251100000, 122100000], problem: null });
  assert.deepEqual(transmitHz('LTAG', { uhf: null, vhf: 122.1 }), { hz: [], problem: null });
  assert.deepEqual(transmitHz('LTAG', { uhf: 251.1, vhf: 251.1 }).hz, [251100000]);
  const bad = transmitHz('LTAG', { uhf: 251.1, vhf: 300 });
  assert.deepEqual(bad.hz, [251100000]);
  assert.match(bad.problem, /LTAG\/ATIS-VHF/);
});

const FRAMES = Array.from({ length: 25 }, (_, i) => Buffer.from([i + 1])); // one second
const PLAY = { text: 'LTAG INFORMATION ALFA.', hz: [251100000, 122100000], position: { lat: 37, lon: 35.4, alt: 60 } };

function kit() {
  const s = { now: 0, sounds: { [PLAY.text]: FRAMES }, opened: 0, closed: 0, refuse: false, lines: [], warns: [], infos: [], timers: [] };
  const router = createSrsRouter();
  const net = { createConnection() {
    const socket = router.deps.net.createConnection();
    s.opened += 1;
    s.last = socket;
    socket.on('close', () => { s.closed += 1; });
    const write = socket.write;
    socket.write = (line) => { s.lines.push(JSON.parse(line)); write(line); };
    return socket;
  } };
  const timers = { setTimeout: (fn, ms) => { const x = { fn, at: s.now + ms }; s.timers.push(x); return x; },
    clearTimeout: (x) => { s.timers = s.timers.filter(t => t !== x); }, setInterval: () => 0, clearInterval() {} };
  const client = (o) => createRelaySrsClient({ host: 'srs.test', port: 5002, coalition: 2, deps: { ...router.deps, net, timers, now: () => s.now }, ...o });
  const heard = [];
  createRelaySrsClient({ host: 'srs.test', port: 5002, coalition: 2, name: 'pilot', deps: router.deps, onPacket: (p) => heard.push({ ...p, at: s.now }) })
    .setChannels(['122100:AM']);
  const tx = createTransmitter({ speech: { framesOf: (text) => s.sounds[text] ?? null }, createConnection: client, wallClock: { now: () => s.now },
    timers, log: { warn: (_m, d) => s.warns.push(d.error), info: (_m, d) => s.infos.push(d.field) } });
  /** `seconds` of the ATIS ticker, the timers and the server between its ticks. */
  function run(seconds, play, field = 'LTAG') {
    for (const end = s.now + seconds * 1000; s.now < end; s.now += 20) {
      if (play && s.now % 1000 === 0) tx.keep(field, play);
      for (const x of s.timers.filter(t => t.at <= s.now)) { timers.clearTimeout(x); x.fn(); }
      router.run();
    }
  }
  const stations = () => router.names().filter(n => n.endsWith('ATIS'));
  return { s, tx, run, heard, router, stations, open: () => s.opened - s.closed };
}

test('many broadcasts, a new letter and new frequencies: one connection; off the air: none', () => {
  const k = kit();
  k.run(60, PLAY);
  const plays = k.heard.length / FRAMES.length;
  assert.ok(plays >= 8, `${plays} broadcasts`);
  assert.deepEqual([k.s.opened, k.open(), k.stations()], [1, 1, ['LTAG ATIS']]);
  k.s.sounds.BRAVO = [Buffer.from([99])];
  k.run(20, { ...PLAY, text: 'BRAVO' });
  assert.deepEqual([...k.heard.at(-1).audio], [99]);
  k.run(20, { ...PLAY, text: 'BRAVO', hz: [251100000] });
  assert.deepEqual([k.s.opened, k.open()], [1, 1]);
  k.tx.stop('LTAG');
  k.run(1);
  assert.deepEqual([k.open(), k.stations()], [0, []]);
  assert.deepEqual(k.s.warns, []);
});

test('on and off the air again and again, also in mid-play: nothing stays open, nothing goes on playing', () => {
  const k = kit();
  for (let i = 0; i < 5; i += 1) {
    k.run(1.5, PLAY);
    k.tx.stop('LTAG');
    k.tx.stop('LTAG');
    const n = k.heard.length;
    k.run(2.5);
    assert.deepEqual([k.open(), k.heard.length], [0, n]);
  }
  assert.equal(k.s.opened, 5);
});

test('stopAll closes every field', () => {
  const k = kit();
  k.tx.keep('LTAG', PLAY);
  k.tx.keep('LTAF', { ...PLAY, hz: [252000000] });
  k.run(1);
  assert.deepEqual(k.stations().sort(), ['LTAF ATIS', 'LTAG ATIS']);
  k.tx.stopAll();
  k.run(1);
  assert.deepEqual([k.open(), k.stations()], [0, []]);
});

test('one packet on both frequencies, placed at the field, in real time; again 5 s after it has played', () => {
  const k = kit();
  k.run(10, PLAY);
  const [first] = k.heard;
  assert.deepEqual([first.frequencies, first.modulations, first.retransmissionCount], [[251100000, 122100000], [0, 0], 0]);
  assert.equal(first.guid, first.originalGuid);
  assert.deepEqual(k.s.lines[0].Client.LatLngPosition, { lat: 37, lng: 35.4, alt: 60 });
  const at = k.heard.map(p => p.at);
  assert.ok(at.slice(1, 25).every((t, i) => t - at[i] >= 40), 'a frame every 40 ms');
  assert.ok(at[25] - at[24] >= 5000 && at[25] - at[24] < 6200, `${at[25] - at[24]} ms between two plays`);
  assert.deepEqual(k.s.infos, ['LTAG']);
});

test('the connection lost in mid-play: warned once, the same station connects again and plays', () => {
  const k = kit();
  k.run(1.4, PLAY);
  const before = k.heard.length;
  assert.ok(before > 0 && before < 25, `${before} frames before the loss`);
  k.s.last.destroy();
  k.run(20.6, PLAY);
  assert.deepEqual(k.s.warns, ['the SRS connection was lost']);
  assert.ok(k.heard.length >= before + 25);
  assert.deepEqual([k.s.opened, k.open(), k.stations()], [2, 1, ['LTAG ATIS']]);
});

test('no sound yet, or no frequency: nothing is sent', () => {
  const k = kit();
  k.run(5, { ...PLAY, text: 'NOT MADE' });
  k.run(5, { ...PLAY, hz: [] }, 'LTAF');
  assert.deepEqual([k.heard, k.stations()], [[], ['LTAG ATIS']]);
});

test('the speech: line by line with a pause, each line made once; down, it is asked again', async () => {
  const asked = [];
  let isUp = false;
  const speech = createAtisSpeech({ piper: { isBusy: () => false, async speak({ text }) { asked.push(text); return isUp ? [Buffer.from(text)] : null; } } });
  const settle = () => new Promise(setImmediate);
  const said = (text) => speech.framesOf(text)?.filter(f => f !== SILENCE).map(String);
  assert.equal(said('LTAG INFORMATION ALFA.\nWIND CALM.'), undefined);
  await settle();
  assert.deepEqual(asked.splice(0), ['Ltag information alfa.']);
  isUp = true;
  said('LTAG INFORMATION ALFA.\nWIND CALM.');
  await settle();
  assert.deepEqual(said('LTAG INFORMATION ALFA.\nWIND CALM.'), ['Ltag information alfa.', 'Wind calm.']);
  assert.equal(speech.framesOf('LTAG INFORMATION ALFA.\nWIND CALM.').length, 2 + PAUSE_FRAMES);
  said('LTAG INFORMATION BRAVO.\nWIND CALM.');
  await settle();
  assert.deepEqual(asked, ['Ltag information alfa.', 'Wind calm.', 'Ltag information bravo.']);
});

test('nothing calls DCS-gRPC\'s SRS Transmit: each call leaves an SRS connection open inside DCS', () => {
  const src = path.join(import.meta.dirname, '../src');
  const users = fs.readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js') && /\.Transmit\(/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepEqual(users, []);
});
