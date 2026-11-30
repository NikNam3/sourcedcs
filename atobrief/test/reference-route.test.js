'use strict';
// /refdata/v1 is answered from the SOT (docs/wip/DES-SSOT-P05.md section 5.4). The fake SOT holds what the import
// makes of refdata/, so each answer must equal today's file, the browser's input (public/js/app.js, loadout.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const express = require('express');
const { createReferenceRouter } = require('../reference-route');

const REFDATA = path.resolve(__dirname, '..', '..', 'refdata');
const readFile = (rel) => {
  const data = JSON.parse(fs.readFileSync(path.join(REFDATA, rel), 'utf8'));
  delete data._comment;
  return data;
};
const SAM_FILE = readFile('sam-systems.json');
const CODES_FILE = readFile('weapons/short-codes.json');

const ok = (value, extra = {}) => ({ state: 'OK', value, asOf: '2026-11-30T10:00:00.000Z', ...extra });

// The SOT's rows, in a different order from the file, with a unit of another kind. The real SOT keeps records in
// JSONB, which reorders their keys, so the answers are compared by value, not byte for byte.
function sotRows() {
  const units = SAM_FILE.systems.map((s, i) => ({ key: `SAM/${s.shortName}`, record: { kind: 'SAM', ...s, priority: i } }));
  units.reverse();
  units.splice(2, 0, { key: 'SHIP/CVN_71', record: { kind: 'SHIP', name: 'CVN-71', priority: -1 } });
  const codes = Object.entries(CODES_FILE.codes).map(([key, record]) => ({ key, record }));
  const dcsNames = Object.entries(CODES_FILE.byDcsName).map(([key, record]) => ({ key, record }));
  return { 'units.all': units, 'weapons.codes': codes, 'weapons.dcs-names': dcsNames };
}

function fakeSot(answers) {
  return { get: async (domain, item) => answers[`${domain}.${item}`] ?? { state: 'NONE', reason: 'UNKNOWN_ITEM' } };
}

function okAnswers() {
  const rows = sotRows();
  return Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, ok(v)]));
}

async function serve(getSot, fn) {
  const app = express();
  app.use('/refdata/v1', createReferenceRouter({ getSot }));
  const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    await fn((p) => fetch(`http://127.0.0.1:${srv.address().port}${p}`));
  } finally {
    srv.close();
  }
}

test('sam-systems.json equals the file: SAM units only, in priority order, without kind and priority', async () => {
  await serve(() => fakeSot(okAnswers()), async (get) => {
    const res = await get('/refdata/v1/sam-systems.json');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.equal(res.headers.get('x-sot-as-of'), null);
    assert.deepEqual(await res.json(), SAM_FILE);
  });
});

test('weapons/short-codes.json equals the file: codes and byDcsName', async () => {
  await serve(() => fakeSot(okAnswers()), async (get) => {
    const res = await get('/refdata/v1/weapons/short-codes.json');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, CODES_FILE);
    assert.deepEqual(Object.keys(body), ['schemaVersion', 'codes', 'byDcsName']);
  });
});

test('the browser builds the same tables from the answers as from the files', async () => {
  // The parse of public/js/app.js loadSamTable and public/js/loadout.js loadWeaponTable.
  const samDb = (data) => Object.fromEntries(data.systems.map((s) => [s.shortName, { range_nm: s.rangeNm, max_alt_ft: s.maxAltFt }]));
  const weaponDb = (data) => Object.fromEntries(Object.entries(data.codes).map(([c, w]) => [c, { name: w.name, full: w.full, cat: w.cat }]));
  await serve(() => fakeSot(okAnswers()), async (get) => {
    assert.deepEqual(samDb(await (await get('/refdata/v1/sam-systems.json')).json()), samDb(SAM_FILE));
    assert.deepEqual(weaponDb(await (await get('/refdata/v1/weapons/short-codes.json')).json()), weaponDb(CODES_FILE));
  });
});

test('an old answer is served with X-SOT-As-Of, the oldest of the answers it used', async () => {
  const answers = okAnswers();
  answers['units.all'] = ok(answers['units.all'].value, { asOf: '2026-11-29T08:00:00.000Z', old: true });
  answers['weapons.codes'] = ok(answers['weapons.codes'].value, { asOf: '2026-11-29T09:00:00.000Z', old: true });
  answers['weapons.dcs-names'] = ok(answers['weapons.dcs-names'].value, { asOf: '2026-11-29T07:00:00.000Z', old: true });
  await serve(() => fakeSot(answers), async (get) => {
    const sam = await get('/refdata/v1/sam-systems.json');
    assert.equal(sam.status, 200);
    assert.equal(sam.headers.get('x-sot-as-of'), '2026-11-29T08:00:00.000Z');
    assert.deepEqual(await sam.json(), SAM_FILE);
    const codes = await get('/refdata/v1/weapons/short-codes.json');
    assert.equal(codes.status, 200);
    assert.equal(codes.headers.get('x-sot-as-of'), '2026-11-29T07:00:00.000Z');
  });
});

test('no answer is 503 reference data unavailable', async () => {
  const unavailable = async (res) => {
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'reference data unavailable' });
  };
  await serve(() => fakeSot({}), async (get) => {
    await unavailable(await get('/refdata/v1/sam-systems.json'));
    await unavailable(await get('/refdata/v1/weapons/short-codes.json'));
  });
  const oneMissing = okAnswers();
  oneMissing['weapons.dcs-names'] = { state: 'NONE', reason: 'UNREACHABLE' };
  await serve(() => fakeSot(oneMissing), async (get) => {
    await unavailable(await get('/refdata/v1/weapons/short-codes.json'));
  });
  const throws = { get: async () => { throw new Error('boom'); } };
  await serve(() => throws, async (get) => {
    await unavailable(await get('/refdata/v1/sam-systems.json'));
  });
});

test('no SOT configured is 503', async () => {
  await serve(() => null, async (get) => {
    const res = await get('/refdata/v1/sam-systems.json');
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'reference data unavailable' });
  });
});

test('every other path under /refdata/v1 is 404', async () => {
  await serve(() => fakeSot(okAnswers()), async (get) => {
    for (const p of ['/refdata/v1/', '/refdata/v1/airfields/Syria.json', '/refdata/v1/theaters.json',
      '/refdata/v1/package.json', '/refdata/v1/schema/sam-systems.schema.json', '/refdata/v1/weapons/clsid-names.json',
      '/refdata/v1/weapons/../sam-systems.json.bak', '/refdata/v1/sam-systems.json/x']) {
      assert.equal((await get(p)).status, 404, p);
    }
  });
});

test('the server answers 503 at /refdata/v1 when its SOT cannot be reached', async () => {
  const sot = require('../sot');
  const saved = { url: process.env.ATOBRIEF_SOT_URL, key: process.env.SOT_KEY_ATOBRIEF };
  process.env.ATOBRIEF_SOT_URL = 'http://127.0.0.1:1';
  process.env.SOT_KEY_ATOBRIEF = 'test-key';
  sot.setSotForTest(undefined);
  const { app } = require('../server');
  const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/refdata/v1/sam-systems.json`);
    assert.equal(res.status, 503);
  } finally {
    srv.close();
    sot.setSotForTest(undefined);
    for (const [k, v] of [['ATOBRIEF_SOT_URL', saved.url], ['SOT_KEY_ATOBRIEF', saved.key]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('atobrief starts and listens with the SOT down and no refdata directory', async () => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', ATOBRIEF_SOT_URL: 'http://127.0.0.1:1', SOT_KEY_ATOBRIEF: 'test-key',
      REFDATA_DIR: path.join(__dirname, 'no-such-refdata'), LOG_LEVEL: 'info' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  try {
    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no listen line in 10 s: ${out}`)), 10000);
      const onData = (d) => {
        out += d;
        if (/listening on/.test(out)) { clearTimeout(timer); resolve(null); }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('exit', (code) => { clearTimeout(timer); resolve(code); });
    });
    assert.equal(exitCode, null, `exited: ${out}`);
  } finally {
    child.kill();
  }
});
