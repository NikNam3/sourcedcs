import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/* The human-run surface sampler (tools/terrain/surface-core.js): DCS's land.getSurfaceType over a small lat/lon box, the
 * raw material a field's taxiway centrelines are traced from (STATE-MODEL-PLAN-S4-ALERTS open point B). */

const { sampleSurface, parseBox } = await import('../tools/terrain/surface-core.js');
const { surfaceLua, parseSurface } = await import('../tools/terrain/lua.js');

const BOX = { latMin: 36.99, lonMin: 35.41, latMax: 36.991, lonMax: 35.412 };
const quiet = () => {};
const noSleep = async () => {};

/** A fake Eval: runs the surface Lua's grid in JS, paved (5) on a band of latitude, land (1) elsewhere. */
function fakeSurfaceDcs({ theatre = 'Syria', typeAt = (lat) => (lat > 36.9905 ? 5 : 1), failFirst = 0 } = {}) {
  let fails = failFirst;
  const calls = [];
  const evalLua = async (lua) => {
    calls.push(lua);
    if (fails > 0) { fails -= 1; throw new Error('deadline exceeded'); }
    const [, lat0, lon0, dlat, dlon] = /local LAT0, LON0, DLAT, DLON = (\S+), (\S+), (\S+), (\S+)/.exec(lua).map(Number);
    const [, r0, nr, nc] = /local R0, NR, NC = (\d+), (\d+), (\d+)/.exec(lua).map(Number);
    let s = '';
    for (let r = r0; r < r0 + nr; r++) for (let c = 0; c < nc; c++) s += String(typeAt(lat0 + r * dlat, lon0 + c * dlon));
    return { theatre, r0, rows: nr, cols: nc, ms: 1, t: s };
  };
  return { evalLua, calls };
}

test('surface lua: asks land.getSurfaceType per point and packs one digit each', () => {
  const lua = surfaceLua({ latMin: 36, lonMin: 35, latStep: 0.0001, lonStep: 0.0001, cols: 7 }, 3, 2);
  assert.match(lua, /land\.getSurfaceType/);
  assert.match(lua, /coord\.LLtoLO/);
  assert.match(lua, /local R0, NR, NC = 3, 2, 7/);
});

test('surface parser: strict on rows, count, theater and digits', () => {
  const want = { theater: 'Syria', row0: 0, rows: 1, cols: 3 };
  assert.equal(parseSurface({ theatre: 'Syria', r0: 0, rows: 1, cols: 3, t: '151' }, want), '151');
  assert.throws(() => parseSurface({ theatre: 'Syria', r0: 0, rows: 1, cols: 3, t: '15' }, want), /expected 3/);
  assert.throws(() => parseSurface({ theatre: 'Syria', r0: 0, rows: 1, cols: 3, t: '1x5' }, want), /not a surface type/);
  assert.throws(() => parseSurface({ theatre: 'Caucasus', r0: 0, rows: 1, cols: 3, t: '151' }, want), /stopped/);
  assert.throws(() => parseSurface({ theatre: 'Syria', r0: 1, rows: 1, cols: 3, t: '151' }, want), /asked rows/);
});

test('--box: four numbers, south-west then north-east', () => {
  assert.deepEqual(parseBox('36.985,35.40,37.02,35.455'), { latMin: 36.985, lonMin: 35.4, latMax: 37.02, lonMax: 35.455 });
  assert.throws(() => parseBox('37.02,35.40,36.985,35.455'), /south-west/);
  assert.throws(() => parseBox('1,2,3'), /four numbers/);
});

test('sample: the whole box in chunks of whole rows, retried, written as one strict file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terrain-surface-'));
  const out = path.join(dir, 'LTAG-surface.json');
  const dcs = fakeSurfaceDcs({ failFirst: 1 });
  const res = await sampleSurface({
    evalLua: dcs.evalLua, theater: 'Syria', box: BOX, spacingM: 20, chunkPoints: 20, pauseMs: 1, retryBaseMs: 1,
    out, sleep: noSleep, print: quiet,
  });
  const file = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(file.format, 'dcs-surface-1');
  assert.equal(file.theater, 'Syria');
  assert.equal(file.types.length, file.rows * file.cols);
  assert.equal(res.rows, file.rows);
  assert.ok(file.rows > 2 && file.cols > 2);
  assert.ok(dcs.calls.length > 2, 'more than one chunk');
  // the band: the first row is land, the last row paved
  assert.equal(file.types.slice(0, file.cols), '1'.repeat(file.cols));
  assert.equal(file.types.slice(-file.cols), '5'.repeat(file.cols));
});

test('sample: refuses a theater DCS is not running, and an existing output file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terrain-surface-'));
  const out = path.join(dir, 's.json');
  await assert.rejects(sampleSurface({
    evalLua: fakeSurfaceDcs({ theatre: 'Caucasus' }).evalLua, theater: 'Syria', box: BOX, spacingM: 20, out, sleep: noSleep, print: quiet,
  }), /Caucasus/);
  assert.equal(fs.existsSync(out), false);
  fs.writeFileSync(out, '{}');
  await assert.rejects(sampleSurface({
    evalLua: fakeSurfaceDcs().evalLua, theater: 'Syria', box: BOX, spacingM: 20, out, sleep: noSleep, print: quiet,
  }), /already exists/);
});

test('cli: surface needs --box and --out, and no --extent', async () => {
  const { main } = await import('../tools/terrain/cli.js');
  await assert.rejects(main(['surface', '--theater', 'Syria', '--out', 'x.json'], {}), /--box/);
  await assert.rejects(main(['surface', '--theater', 'Syria', '--box', '36.98,35.40,37.02,35.45'], {}), /--out/);
});
