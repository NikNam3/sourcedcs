// tools/import-points.ts against the app on PGlite: it prints what a cycle would change, sends it with --go, never touches
// another source's points, and refuses a file that would remove too many. Names and places are invented.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { withToolSot, type Obj, type ToolSot } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/import-points.ts', import.meta.url));
const MADE_UP = fileURLToPath(new URL('../tools/points/made-up.json', import.meta.url));
const LIMIT = { timeout: 120_000 };
const P = { lat: 37.5, lon: 35.25, boundary: false, navaid: null, entry: null, exit: null };

const fileOf = (points: Record<string, Obj>, cycle = '2026-11-26'): Obj => ({ source: 'AIP-TR', cycle, points });
const stored = (sot: ToolSot) => sot.stored('points', 'published');
const send = (sot: ToolSot, file: Obj, ...flags: string[]) => sot.tool(TOOL, [sot.write(file), ...flags]);

/** Ten points, QQAAA to QQAAJ. */
const TEN = Object.fromEntries(Array.from('ABCDEFGHIJ', (letter, i) => [`QQAA${letter}`, { ...P, lat: 36 + i / 10 }]));
const without = (...names: string[]) =>
  Object.fromEntries(Object.entries(TEN).filter(([name]) => !names.includes(name)));

/** The SOT behind a server that answers 409 to a change of `key`. */
async function refusing(sot: ToolSot, key: string, fn: (url: string) => Promise<void>): Promise<void> {
  const server = createServer((req, res) => {
    void (async () => {
      let body = '';
      for await (const chunk of req) body += String(chunk);
      if (body !== '' && (JSON.parse(body) as { key: string }).key === key) {
        res.writeHead(409, { 'content-type': 'application/json' }).end('{"error":"not now"}');
        return;
      }
      const { authorization = '', 'x-sot-actor': actor = '' } = req.headers;
      const headers = { authorization, 'x-sot-actor': String(actor), 'content-type': 'application/json' };
      const answer = await fetch(`${sot.url}${req.url ?? ''}`, {
        method: req.method ?? 'GET',
        headers,
        ...(body === '' ? {} : { body }),
      });
      res.writeHead(answer.status, { 'content-type': 'application/json' }).end(await answer.text());
    })();
  }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    await fn(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('without --go it prints the difference and sends nothing', LIMIT, () =>
  withToolSot(async (sot) => {
    const result = await send(sot, fileOf({ QQAAB: P, QQAAA: P }));
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^added {2}QQAAA\nadded {2}QQAAB\n/);
    assert.match(result.stdout, /AIP-TR 2026-11-26: 2 added, 0 moved, 0 changed, 0 removed\nnothing sent/);
    assert.deepEqual(await stored(sot), []);
  }),
);

test('a first import puts every point', LIMIT, () =>
  withToolSot(async (sot) => {
    const result = await send(sot, fileOf(TEN), '--go');
    assert.equal(result.code, 0, result.stderr);
    const rows = await stored(sot);
    assert.equal(rows.length, 10);
    for (const { key, record } of rows) {
      assert.deepEqual(record, { ...TEN[key], source: 'AIP-TR', cycle: '2026-11-26' }, key);
    }
  }),
);

test('a second cycle: one moved, one new, one changed, one removed', LIMIT, () =>
  withToolSot(async (sot) => {
    assert.equal((await send(sot, fileOf(TEN), '--go')).code, 0);
    const next = {
      ...without('QQAAJ'),
      QQAAA: { ...P, lat: 36.05 },
      QQAAB: { ...TEN['QQAAB'], boundary: true, entry: 'ODD' },
      QQAAK: P,
    };
    const result = await send(sot, fileOf(next, '2026-12-24'), '--go');
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^added {2}QQAAK$/m);
    assert.match(result.stdout, /^moved {2}QQAAA 3\.0 NM$/m);
    assert.match(result.stdout, /^changed {2}QQAAB boundary false -> true, entry null -> ODD$/m);
    assert.match(result.stdout, /^removed {2}QQAAJ$/m);
    assert.match(result.stdout, /1 added, 1 moved, 1 changed, 1 removed\nsent 4 changes\n$/);
    const cycles = Object.fromEntries((await stored(sot)).map(({ key, record }) => [key, record['cycle']]));
    assert.equal(cycles['QQAAJ'], undefined);
    for (const name of ['QQAAA', 'QQAAB', 'QQAAK']) assert.equal(cycles[name], '2026-12-24', name);
    assert.equal(cycles['QQAAC'], '2026-11-26', 'untouched: it keeps the cycle it last changed in');
  }),
);

test('removing more than a fifth stops, and --allow-removals lets it through', LIMIT, () =>
  withToolSot(async (sot) => {
    assert.equal((await send(sot, fileOf(TEN), '--go')).code, 0);
    const three = fileOf(without('QQAAA', 'QQAAB', 'QQAAC'));
    const stopped = await send(sot, three, '--go');
    assert.equal(stopped.code, 2);
    assert.match(stopped.stderr, /3 of 10 .*--allow-removals/);
    assert.equal((await stored(sot)).length, 10);
    assert.equal((await send(sot, three, '--go', '--allow-removals')).code, 0);
    assert.equal((await stored(sot)).length, 7);

    assert.equal((await send(sot, fileOf(TEN), '--go')).code, 0);
    assert.equal((await send(sot, fileOf(without('QQAAA', 'QQAAB')), '--go')).code, 0, 'two of ten is a fifth');
    assert.equal((await stored(sot)).length, 8);
  }),
);

test("another source's points are never removed or replaced", LIMIT, () =>
  withToolSot(async (sot) => {
    const theirs = { ...P, lat: 40, source: 'AIP-XX', cycle: '2026-10-01' };
    for (const key of ['QQAAA', 'QQZZZ']) {
      assert.equal(await sot.send('points', { op: 'put', key, record: theirs }, 'published'), 200);
    }
    const result = await send(sot, fileOf(TEN), '--go');
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^QQAAA held by AIP-XX$/m);
    assert.doesNotMatch(result.stdout, /QQZZZ/);
    const rows = await stored(sot);
    assert.equal(rows.length, 11);
    for (const key of ['QQAAA', 'QQZZZ']) assert.deepEqual(rows.find((row) => row.key === key)?.record, theirs, key);
  }),
);

test('the first refusal stops it with exit 1, and a second run sends the rest', LIMIT, () =>
  withToolSot(async (sot) => {
    await refusing(sot, 'QQAAD', async (url) => {
      const result = await sot.tool(TOOL, [sot.write(fileOf(TEN)), '--go'], url);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /QQAAD: 409 not now/);
    });
    assert.deepEqual(
      (await stored(sot)).map((row) => row.key),
      ['QQAAA', 'QQAAB', 'QQAAC'],
    );
    const again = await send(sot, fileOf(TEN), '--go');
    assert.match(again.stdout, /7 added, 0 moved, 0 changed, 0 removed\nsent 7 changes\n$/);
    assert.equal((await stored(sot)).length, 10);
  }),
);

test('a file with a point the check refuses sends nothing', LIMIT, () =>
  withToolSot(async (sot) => {
    const result = await send(sot, fileOf({ ...TEN, QQAAK: { ...P, lat: 91 }, qq: P }), '--go');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^QQAAK: lat must/m);
    assert.match(result.stderr, /^qq: key must/m);
    assert.deepEqual(await stored(sot), []);
    assert.equal((await send(sot, { points: [] }, '--go')).code, 2);
  }),
);

test("the made-up points: every record passes the SOT's check and stays beside a real cycle", LIMIT, () =>
  withToolSot(async (sot) => {
    const { points } = JSON.parse(readFileSync(MADE_UP, 'utf8')) as { points: Record<string, Obj> };
    assert.equal((await send(sot, fileOf(TEN), '--go')).code, 0);
    const result = await sot.tool(TOOL, [MADE_UP, '--go']);
    assert.equal(result.code, 0, result.stderr);
    const rows = (await stored(sot)).filter(({ record }) => record['source'] === 'MADE-UP');
    assert.deepEqual(
      rows.map((row) => row.key),
      Object.keys(points).sort(),
    );
    assert.equal((await stored(sot)).length, 10 + rows.length);
  }),
);
