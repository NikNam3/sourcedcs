// The parts of the voices (docs/adr/0196) that need no strip: the text to speech over HTTP, the settings, how they are put
// together, and that they stay a hub that only reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bodyOf, voicesKit } from './helpers/voices-kit.mjs';

const require = createRequire(import.meta.url);
const { createPiper, framesOf } = require('../src/voices/piper.js');
const { speakerOf } = require('../src/voices/speaker.js');
const { loadVoiceSettings } = require('../src/voices/settings.js');
const { createVoicesWiring } = require('../src/app/voices-wiring.js');

const CALL = { text: 'Hello.', model: 'm', speaker: 3, speed: 1.1, sound: 'plain' };

async function server(t, answer) {
  const asked = [];
  const s = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    asked.push([req.method, req.url, JSON.parse(Buffer.concat(chunks))]);
    answer(res);
  });
  await new Promise((done) => { s.listen(0, '127.0.0.1', done); });
  t.after(() => s.close());
  return { asked, url: `http://127.0.0.1:${s.address().port}` };
}
function logged() {
  const lines = [];
  return { lines, log: { warn: (m, d) => lines.push(['warn', m, d]), info: (m) => lines.push(['info', m]) } };
}

test('text to speech: asks over HTTP, one at a time, and reads the frames', async (t) => {
  const frames = [Buffer.from([1, 2]), Buffer.alloc(300, 7)];
  const { url, asked } = await server(t, (res) => res.end(bodyOf(frames)));
  const piper = createPiper({ url, log: logged().log });
  const answer = piper.speak(CALL);
  assert.equal(piper.isBusy(), true);
  await assert.rejects(piper.speak(CALL), /one call at a time/);
  assert.deepEqual(await answer, frames);
  assert.equal(piper.isBusy(), false);
  assert.deepEqual(asked, [['POST', '/speak', CALL]]);
});

test('text to speech: refused, broken or gone is null, logged once until it answers', async (t) => {
  let answer = (res) => { res.statusCode = 400; res.end('no such model'); };
  const { url } = await server(t, (res) => answer(res));
  const { lines, log } = logged();
  const piper = createPiper({ url, log });
  assert.equal(await piper.speak(CALL), null);
  answer = (res) => res.end(Buffer.from([0, 9, 1]));
  assert.equal(await piper.speak(CALL), null);
  assert.deepEqual(lines.map(([l, m]) => [l, m]), [['warn', 'no text to speech, the pilots are silent']]);
  assert.match(lines[0][2].reason, /400: no such model/);
  answer = (res) => res.end(bodyOf([Buffer.from([1])]));
  assert.equal((await piper.speak(CALL)).length, 1);
  assert.deepEqual(lines.at(-1), ['info', 'the text to speech answers again']);
});

test('only whole frames are an answer', () => {
  for (const bad of [[], [0], [0, 2, 1], [0, 0]]) assert.throws(() => framesOf(Buffer.from(bad)));
});

test('a flight keeps its speaker: one of the list, every one of the list is used, and without a list any number', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `flight-${i}`);
  const list = [623, 238, 42];
  assert.deepEqual([...new Set(ids.map(id => speakerOf(id, list)))].sort(), [...list].sort());
  assert.deepEqual(ids.map(id => speakerOf(id, list)), ids.map(id => speakerOf(id, list)));
  assert.equal(new Set(ids.map(id => speakerOf(id, null))).size, ids.length);
});

test('settings: a copy in state/ changes what it names; a value that cannot be used stops start-up', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { CRCSYNC_STATE_DIR: dir };
  const withLayer = (layer) => { fs.writeFileSync(path.join(dir, 'voices.json'), JSON.stringify(layer)); return loadVoiceSettings({ env }); };
  const shipped = loadVoiceSettings({ env });
  const mine = withLayer({ military: { speed: 1.5 }, telephony: { ZZZ: 'Zebra' } });
  assert.deepEqual(mine.military, { ...shipped.military, speed: 1.5 });
  assert.deepEqual(withLayer({ military: { speakers: [7] } }).military, { ...shipped.military, speakers: [7] }, 'a list replaces the list');
  assert.equal(withLayer({ military: { speakers: null } }).military.speakers, null);
  assert.deepEqual([mine.telephony.ZZZ, mine.telephony.THY], ['Zebra', 'Turkish']);
  for (const [layer, key] of [[{ civil: { speed: 9 } }, /civil/], [{ civil: { band: 'FM' } }, /civil/], [{ civil: { sound: 'loud' } }, /civil/],
    [{ military: { speakers: [] } }, /military/], [{ military: { speakers: [1.5] } }, /military/], [{ military: { speakers: 623 } }, /military/],
    [{ readbackS: [4, 2] }, /readbackS/],
    [{ gapS: 0 }, /gapS/], [{ telephony: { THY: '' } }, /telephony/], [{ sped: 1 }, /unknown key "sped"/]]) {
    assert.throws(() => withLayer(layer), key);
  }
});

test('no URL: no voices and nothing read; a URL that is none stops start-up', () => {
  const none = createVoicesWiring({ env: {} });
  assert.deepEqual(none.tickers, []);
  none.stop();
  assert.throws(() => createVoicesWiring({ env: { CRCSYNC_PIPER_URL: 'piper' } }), /CRCSYNC_PIPER_URL/);
});

test('put together for createApp: one ticker, SRS only while a pilot is on a human\'s frequency', () => {
  const k = voicesKit();
  const channels = [];
  const conn = { guid: 'g', channels: () => channels.slice(), setChannels: (c) => channels.splice(0, channels.length, ...c), stop() {}, send: () => true, state: () => ({ connected: true, udpReady: true }) };
  const wired = createVoicesWiring({ env: { ...k.env, CRCSYNC_PIPER_URL: 'http://piper:5000' }, flight: k.flight, whoWorks: k.whoWorks,
    serviceFrequencies: { positionFrequencies: () => ({ CTR_WEST: [{ label: 'WEST', mhz: 120.3 }] }) }, theaterContext: { transitionAltFt: () => 10_000 }, ownCoalition: 3,
    missionClock: k.clock, wallClock: k.wallClock, createConnection: () => conn, fetch: async () => { throw new Error('not asked'); }, log: k.log });
  assert.deepEqual(wired.tickers.map(x => [x.name, x.periodMs]), [['voices', 250]]);
  k.fly({ callsign: 'THY643', pos: 'CTR_WEST', route: ['WESTA'], at: { lat: 35, lon: 27 } });
  k.run(3);
  wired.tickers[0].tick();
  assert.deepEqual(channels, []);
  k.signOn('CTR_WEST');
  wired.tickers[0].tick();
  assert.deepEqual(channels, ['120300:AM']);
  wired.stop();
});

test('the voices only read: no writer, no command, no clock or random number of their own; only their wiring requires them', () => {
  const src = path.join(import.meta.dirname, '../src');
  const code = (file) => fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const files = fs.readdirSync(path.join(src, 'voices')).map(f => path.join(src, 'voices', f));
  assert.ok(files.length >= 8);
  for (const f of files) assert.doesNotMatch(code(f), /\bstore\.(apply|enter|undo|view|bind)\b|\bcommands\b|Date\.now|new Date\(\)|Math\.random|setInterval/, f);
  const users = fs.readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js') && !f.startsWith('voices') && /require\('[^']*\/voices\//.test(code(path.join(src, f))));
  assert.deepEqual(users, [path.join('app', 'voices-wiring.js')]);
});
