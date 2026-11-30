import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { createRequire } from 'module';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';
import { fakeWs } from './helpers/ws.mjs';
import crcLog from '../src/log.js';

/* docs/adr/0085: the theater's facts on the server, on the wire, and on the
 * client. The client half (crc-desktop/app/public/js/magnetic.js) is loaded
 * here as-is, so the parity checks run against the file the app ships. */

const { TheaterContext } = await import('../src/theater-context.js');
const { loadTheatersFile: loadTheaters } = await import('./helpers/reference-answers.mjs');
const M = await import('../src/magnetic.js');

// The client is ES modules (ESM-1): magnetic.js imports sync.js, which assigns config.js's globals at load, so the
// browser-ish globals go in first.
await import('../../crc-desktop/tests/helpers/client-env.mjs');
const client = await import('../../crc-desktop/app/public/js/magnetic.js');

const THEATERS = loadTheaters(path.join(import.meta.dirname, '../../refdata/theaters.json'));
const JAN_2026 = Date.UTC(2026, 0, 15, 10);

function clock(ms = JAN_2026, source = 'MISSION') {
  return { ms, source, now() { return this.ms; } };
}

// A Syria mission's airfields, roughly: Incirlik, Damascus, Ramat David, Larnaca.
const SYRIA = {
  theatre: 'Syria',
  airports: [
    { name: 'Incirlik', lat: 37.00, lon: 35.43 },
    { name: 'Damascus', lat: 33.41, lon: 36.52 },
    { name: 'Ramat David', lat: 32.67, lon: 35.18 },
    { name: 'Larnaca', lat: 34.88, lon: 33.63 },
  ],
};

function syria(c = clock()) {
  const ctx = new TheaterContext({ theaters: THEATERS, clock: c });
  ctx.setMission(SYRIA);
  return ctx;
}

// ── server ───────────────────────────────────────────────────────────────

test('transition altitude comes from the theater', () => {
  assert.equal(syria().transitionAltFt(), 10000);
});

// DES-SSOT rule 4 (D10): no hardcoded default. Unknown is null, and the wire says so.
test('no theater: transitionAltFt is null', () => {
  const ctx = new TheaterContext({ theaters: THEATERS, clock: clock() });
  assert.equal(ctx.transitionAltFt(), null);
  assert.equal(ctx.wireBody().transitionAltFt, null);
  ctx.setMission({ theatre: 'NoSuchMap', airports: [] });
  assert.equal(ctx.transitionAltFt(), null, 'a theater the table does not list');
});

test('an OK theaters answer without the loaded theater: one log line per theater name; a NONE answer logs nothing here', (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  let answer = { state: 'OK', asOf: 't1', value: [] };
  const ctx = new TheaterContext({ theaters: THEATERS, answer: () => answer, clock: clock() });
  const lines = () => cap.records.filter((r) => /^no theater data for /.test(r.message)).map((r) => r.message.split(':')[0]);
  ctx.setMission({ theatre: 'NoSuchMap', airports: [] });
  ctx.transitionAltFt(); ctx.convergenceAt(35, 36); ctx.setMission({ theatre: 'NoSuchMap', airports: [] });
  assert.deepEqual(lines(), ['no theater data for NoSuchMap']);
  ctx.setMission(SYRIA);
  assert.equal(ctx.transitionAltFt(), 10000);
  ctx.setMission({ theatre: 'OtherMap', airports: [] });
  assert.deepEqual(lines(), ['no theater data for NoSuchMap', 'no theater data for OtherMap']);
  answer = { state: 'NONE', reason: 'UNREACHABLE' };
  ctx.setMission({ theatre: 'ThirdMap', airports: [] });
  ctx.transitionAltFt();
  assert.equal(lines().length, 2, 'the reader logs a NONE answer itself');
});

test('a typed magnetic value becomes true with the model at that position and mission date, and back', () => {
  const ctx = syria();
  const v = M.variationAt(37, 35.43, Math.floor(JAN_2026 / 86400000) * 86400000);
  assert.ok(Math.abs(ctx.variationAt(37, 35.43) - v) < 1e-12);
  const t = ctx.magneticToTrue(50, 37, 35.43);
  assert.ok(Math.abs(t - (50 + v)) < 1e-9);
  assert.ok(Math.abs(ctx.trueToMagnetic(t, 37, 35.43) - 50) < 1e-9);
});

test('a DCS grid course → magnetic goes through convergence, then variation; unknown projection → null', () => {
  const ctx = syria();
  const [lat, lon] = [37, 35.43];
  const want = M.normDeg(90 + M.convergenceAt(lat, lon, THEATERS.Syria) - ctx.variationAt(lat, lon));
  assert.ok(Math.abs(ctx.gridToMagnetic(90, lat, lon) - want) < 1e-9);
  const afg = new TheaterContext({ theaters: THEATERS, clock: clock() });
  afg.setMission({ theatre: 'Afghanistan', airports: [{ lat: 34, lon: 66 }] });
  assert.equal(afg.gridToMagnetic(90, 34, 66), null, 'Afghanistan has no sourced central meridian (docs/wip/THEATERS.md)');
});

test('the theater override reaches every conversion', () => {
  const theaters = { ...THEATERS, Syria: { ...THEATERS.Syria, magneticVariation: { fixedDeg: 4 } } };
  const ctx = new TheaterContext({ theaters, clock: clock() });
  ctx.setMission(SYRIA);
  assert.equal(ctx.variationAt(33, 36), 4);
  assert.equal(ctx.magneticToTrue(90, 33, 36), 94);
  const body = ctx.wireBody();
  assert.equal(body.magnetic.source, 'FIXED');
  assert.equal(body.magnetic.fixedDeg, 4);
});

test('the date moves variation: a new mission day, or the first mission sample after the wall clock, is a change', () => {
  const c = clock(JAN_2026, 'WALL');
  const ctx = syria(c);
  assert.equal(ctx.noteClock(), false, 'nothing changed');
  c.source = 'MISSION';
  assert.equal(ctx.noteClock(), true);
  c.ms += 3600e3;
  assert.equal(ctx.noteClock(), false, 'same day');
  c.ms += 86400e3;
  assert.equal(ctx.noteClock(), true);
  c.ms = Date.UTC(2016, 5, 1);
  assert.equal(ctx.noteClock(), true);
  assert.equal(ctx.wireBody().magnetic.modelDateValid, false);
});

// ── the wire ─────────────────────────────────────────────────────────────

function hubWith(theater) {
  return new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), theater });
}

const THEATER_KEYS = ['version', 'type', 'theatre', 'transitionAltFt', 'dateMs', 'dateSource', 'magnetic', 'convergence'].sort();

test('`theater` goes out on connect with exactly its keys — its own message, not a field of game-time', () => {
  const hub = hubWith(syria());
  const ws = fakeWs();
  hub._onConnect(ws, { crcUser: { name: 'c1' } });
  const msg = ws.sent.find(m => m.type === 'theater');
  assert.ok(msg, 'no theater message on connect');
  assert.deepEqual(Object.keys(msg).sort(), THEATER_KEYS);
  assert.deepEqual(Object.keys(msg.magnetic).sort(), ['fixedDeg', 'grid', 'modelDateValid', 'source']);
  assert.deepEqual(Object.keys(msg.convergence), ['tmCentralMeridianDeg']);
  assert.equal(msg.theatre, 'Syria');
  assert.equal(msg.transitionAltFt, 10000);
  assert.equal(msg.convergence.tmCentralMeridianDeg, 39);
  const gt = ws.sent.find(m => m.type === 'game-time');
  assert.deepEqual(Object.keys(gt).sort(), ['reason', 'source', 'type', 'version', 'zuluMs'], 'game-time carries only the clock');
  assert.equal(ws.sent.some(m => m.type === 'theater-settings'), false, 'the old message is gone');
});

test('the grid covers every airfield with room to spare, and stays small', () => {
  const { grid } = syria().wireBody().magnetic;
  for (const a of SYRIA.airports) {
    assert.ok(a.lat >= grid.latMin + 2 && a.lat <= grid.latMin + (grid.rows - 1) * grid.stepDeg - 2, a.name);
    assert.ok(a.lon >= grid.lonMin + 2 && a.lon <= grid.lonMin + (grid.cols - 1) * grid.stepDeg - 2, a.name);
  }
  assert.equal(grid.deg.length, grid.rows * grid.cols);
  assert.ok(JSON.stringify(grid).length < 4000, 'a few hundred numbers, not thousands');
});

test('no mission yet: no grid, and the client says unknown rather than guessing', () => {
  const ctx = new TheaterContext({ theaters: THEATERS, clock: clock() });
  const body = ctx.wireBody();
  assert.equal(body.theatre, null);
  assert.equal(body.magnetic.grid, null);
  client.applyTheaterFacts(body);
  assert.equal(client.toMagneticDisplay(90, 35, 36), null);
  assert.equal(client.magneticText(90, 35, 36), '---');
});

test('`theaterSettingsSet` is no longer a message: nothing changes and nothing is broadcast', () => {
  const ctx = syria();
  const hub = hubWith(ctx);
  const ws = fakeWs();
  hub._wss = { clients: [ws] };
  hub._onMessage(ws, { controllerId: 'c1', lastSent: new Map(), labelRevs: new Map() },
    JSON.stringify({ type: 'theaterSettingsSet', transitionAltFt: 5000, hdgCorrection: 7 }));
  assert.deepEqual(ws.sent, []);
  assert.equal(ctx.transitionAltFt(), 10000);
});

test('broadcastTheater sends the current body to everyone', () => {
  const hub = hubWith(syria());
  const ws = fakeWs();
  hub._wss = { clients: [ws] };
  hub.broadcastTheater();
  assert.equal(ws.sent.length, 1);
  assert.equal(ws.sent[0].type, 'theater');
});

// ── client parity ────────────────────────────────────────────────────────

test('convergence parity: the client\'s gridConvergenceDeg equals the server\'s convergenceAt, theater by theater', () => {
  for (const [name, entry] of Object.entries(THEATERS)) {
    const ctx = new TheaterContext({ theaters: THEATERS, clock: clock() });
    ctx.setMission({ theatre: name, airports: [] });
    client.applyTheaterFacts(ctx.wireBody());
    for (const [lat, lon] of [[33, 30], [35.5, 36.2], [-51.7, -59], [68, 33], [36, -115], [49.2, -0.5], [13.4, 144.8]]) {
      const s = M.convergenceAt(lat, lon, entry);
      const c = client.gridConvergenceDeg(lat, lon);
      if (s == null) assert.equal(c, null, `${name} ${lat},${lon}`);
      else assert.ok(Math.abs(s - c) < 1e-12, `${name} ${lat},${lon}: ${s} vs ${c}`);
    }
  }
});

test('variation parity: the client reads the server\'s model to within 0.05° anywhere over the airfields', () => {
  const ctx = syria();
  client.applyTheaterFacts(ctx.wireBody());
  let worst = 0;
  for (let lat = 32.5; lat <= 37.5; lat += 0.37) {
    for (let lon = 33.3; lon <= 37; lon += 0.41) {
      worst = Math.max(worst, Math.abs(client.magneticVariationAt(lat, lon) - ctx.variationAt(lat, lon)));
    }
  }
  assert.ok(worst < 0.05, `worst ${worst}`);
});

test('toMagneticDisplay rounds the server\'s true→magnetic, and shows 0 as 000', () => {
  const ctx = syria();
  client.applyTheaterFacts(ctx.wireBody());
  for (const deg of [0, 5, 90, 181.4, 359.9]) {
    const server = ctx.trueToMagnetic(deg, 35, 36);
    const shown = client.toMagneticDisplay(deg, 35, 36);
    const d = Math.abs(((shown - server + 540) % 360) - 180);
    assert.ok(d <= 0.55, `${deg}: ${shown} vs ${server}`);
  }
  const v = client.magneticVariationAt(35, 36);
  assert.equal(client.magneticText(v, 35, 36), '000');
  assert.ok(client.toMagneticDisplay(90) != null, 'no position: the theater centre');
});

// ── wind (decisions.md H76) ──────────────────────────────────────────────

test('airfield wind: magnetic for tower/ATIS, true for METAR-style text, both whole degrees', () => {
  const ctx = syria();
  const [lat, lon] = [37.0, 35.43];
  const v = ctx.variationAt(lat, lon);
  const w = ctx.windFrom(270, lat, lon);
  assert.equal(w.windFromTrue, 270);
  assert.equal(w.windFromMagnetic, Math.round(270 - v), 'about 265 over Incirlik');
  assert.notEqual(w.windFromMagnetic, w.windFromTrue);
  assert.equal(ctx.windFrom(2, lat, lon).windFromMagnetic, Math.round(362 - v) % 360, 'wraps through north');
  assert.deepEqual(ctx.windFrom(null, lat, lon), { windFromTrue: null, windFromMagnetic: null });
});

test('airfield wind with no variation known: magnetic is null, never the true value relabelled', () => {
  const ctx = new TheaterContext({ theaters: THEATERS, clock: { now: () => NaN, source: 'WALL' } });
  const w = ctx.windFrom(270, 37, 35);
  assert.equal(w.windFromTrue, 270);
  assert.equal(w.windFromMagnetic, null);
});

test('/api/apt-weather sends the wind in both named frames and never the raw windFrom', async () => {
  const fs = await import('fs');
  const src = fs.readFileSync(path.join(import.meta.dirname, '../src/app/http-routes.js'), 'utf8');
  const route = src.slice(src.indexOf("app.get('/api/apt-weather'"), src.indexOf('\n  });\n', src.indexOf("app.get('/api/apt-weather'")));
  assert.match(route, /const \{ windFrom, \.\.\.rest \} = w;/);
  assert.match(route, /\.\.\.theaterContext\.windFrom\(windFrom, airport\.lat, airport\.lon\)/);
});

// Moved from theater-parity.test.mjs when refdata/theaters.json became the one copy of the projection constants.
test('convergence spot checks at miztoyaml dcs_to_latlon points of the added theaters (sign and size)', () => {
  // lat/lon from tools/miztoyaml/projection.py's dcs_to_latlon at the map point named
  const cases = [
    ['TheChannel', 50.8751, 1.5875, -1.4125 * Math.sin(50.8751 * Math.PI / 180)], // west of 3E: negative
    ['Kola', 68.0, 22.5, 1.5 * Math.sin(68 * Math.PI / 180)],                     // east of 21E: positive
    ['GermanyCW', 50.4551, 14.1588, -6.8412 * Math.sin(50.4551 * Math.PI / 180)],
  ];
  for (const [name, lat, lon, want] of cases) {
    const g = M.convergenceAt(lat, lon, THEATERS[name]);
    assert.ok(Math.abs(g - want) < 1e-9, name);
  }
  assert.ok(M.convergenceAt(50.4551, 14.1588, THEATERS.GermanyCW) < -5);
});

test('theaters without a citable projection stay absent rather than guessed', () => {
  for (const n of ['MarianaIslandsWWII', 'Afghanistan', 'Iraq']) {
    assert.equal(THEATERS[n].tmCentralMeridianDeg, undefined, n);
  }
});
