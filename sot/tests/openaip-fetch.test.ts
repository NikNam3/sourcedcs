// tools/openaip/fetch.ts against a fake openAIP (docs/wip/DES-OPENAIP.md §2): nothing is sent without --go, never more
// than --max-requests and never one twice, a further page only while the cap allows, a stop at the first refusal or at
// an answer that shows a filter was ignored, what came is written even when it stopped, and the key is never shown.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { run, parseArgs, UsageError, type Deps } from '../tools/openaip/fetch.ts';
import { cacheFileName, CENTER_TYPES, firstRequests, KEY_HEADER, requestFor } from '../tools/openaip/requests.ts';

const KEY = 'secret-key-123';
const NOW = new Date('2026-12-18T16:50:07.123Z');
const OUT = '/cache';
const FILE = '/cache/Syria-20261218T1650Z.json';
const SYRIA = ['TR', 'CY', 'LB', 'SY', 'IL', 'JO', 'IQ', 'EG', 'GR'];

type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
const area = (country: string, type = 26) => ({
  _id: `${country}-${String(type)}`,
  name: `${country} CTA`,
  type,
  country,
});
const page = (country: string, n = 1, of = 1, items = [area(country)]) => ({
  page: n,
  limit: 1000,
  totalCount: items.length,
  totalPages: of,
  items,
});

/** A fake openAIP: `answer(country, page)` per request; records what was asked and what was said. */
function harness(
  answer: (country: string, page: number) => Answer = (c) => ({ body: page(c) }),
  files: string[] = [OUT],
) {
  const asked: { url: URL; headers: Record<string, string> }[] = [];
  const said: string[] = [];
  const written = new Map<string, string>();
  const deps: Deps = {
    env: { OPENAIP_API_KEY: KEY },
    fetch: (url, init) => {
      const u = new URL(url);
      asked.push({ url: u, headers: init.headers });
      const a = answer(u.searchParams.get('country') ?? '', Number(u.searchParams.get('page')));
      return Promise.resolve(
        new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: a.headers ?? {} }),
      );
    },
    now: () => NOW,
    exists: (path) => files.includes(path) || written.has(path),
    write: (path, text) => {
      written.set(path, text);
    },
    say: (line) => {
      said.push(line);
    },
  };
  const file = () => JSON.parse(written.get(FILE) ?? 'null') as Record<string, unknown>;
  return {
    deps,
    asked,
    said,
    written,
    file,
    sent: () => asked.map((a) => `${a.url.searchParams.get('country') ?? ''}${a.url.searchParams.get('page') ?? ''}`),
  };
}
const go = (max: number, ...more: string[]) => [
  '--theater',
  'Syria',
  '--out',
  OUT,
  '--go',
  '--max-requests',
  String(max),
  ...more,
];

test('without --go it lists the nine requests and sends nothing', async () => {
  const h = harness();
  assert.equal(await run(['--theater', 'Syria', '--out', OUT], h.deps), 0);
  assert.deepEqual(h.asked, []);
  assert.equal(h.written.size, 0);
  for (const country of SYRIA)
    assert.ok(
      h.said.some((l) => l.includes(`country=${country}&`)),
      country,
    );
});

test("a request asks for one country's Center airspace and only the read fields, the key in the header alone", () => {
  const url = new URL(requestFor('TR', 2, '2026-12-01T00:00:00.000Z').url);
  assert.deepEqual(url.searchParams.getAll('type').map(Number), CENTER_TYPES);
  assert.deepEqual(
    [url.searchParams.get('country'), url.searchParams.get('page'), url.searchParams.get('limit')],
    ['TR', '2', '1000'],
  );
  assert.equal(url.searchParams.get('updatedAfter'), '2026-12-01T00:00:00.000Z');
  assert.ok(url.searchParams.get('fields')?.split(',').includes('geometry') === true);
  assert.equal(url.search.includes('key'), false);
  assert.deepEqual(
    firstRequests('Syria')?.map((r) => r.country),
    SYRIA,
  );
  assert.equal(firstRequests('Nevada'), null);
});

test('the arguments: --go needs a cap, and a wrong one is refused before anything', () => {
  for (const argv of [
    ['--theater', 'Syria'],
    ['--theater', 'Syria', '--out', OUT, '--go'],
    ['--theater', 'Syria', '--out', OUT, '--go', '--max-requests', '0'],
    ['--theater', 'Syria', '--out', OUT, '--since', 'yesterday'],
    ['--theater', 'Syria', '--out', OUT, '--all'],
  ])
    assert.throws(() => parseArgs(argv), UsageError, argv.join(' '));
});

test('nothing is sent with a cap below the first pages, without the key, without the folder, or over an old file', async () => {
  const cases: [string[], Partial<Deps>, string[]][] = [
    [go(8), {}, [OUT]],
    [go(9), { env: {} }, [OUT]],
    [go(9), {}, []],
    [go(9), {}, [OUT, FILE]],
  ];
  for (const [argv, over, files] of cases) {
    const h = harness(undefined, files);
    assert.equal(await run(argv, { ...h.deps, ...over }), 2, JSON.stringify(over));
    assert.deepEqual(h.asked, []);
    assert.equal(h.written.size, 0);
  }
});

test('all of it: one request per country, a further page while the cap allows, the file complete', async () => {
  const h = harness((c, n) => ({
    body: c === 'TR' ? page(c, n, 2) : page(c),
    headers: { 'x-ratelimit-remaining': '93' },
  }));
  assert.equal(await run(go(10), h.deps), 0);
  assert.deepEqual(h.sent(), ['TR1', 'TR2', 'CY1', 'LB1', 'SY1', 'IL1', 'JO1', 'IQ1', 'EG1', 'GR1']);
  assert.ok(h.asked.every((a) => a.headers[KEY_HEADER] === KEY));
  const file = h.file();
  assert.deepEqual(
    [file['complete'], file['requestsSent'], file['rateHeaders']],
    [true, 10, { 'x-ratelimit-remaining': '93' }],
  );
  assert.equal((file['pages'] as unknown[]).length, 10);
  assert.match(String(file['attribution']), /openaip\.net/);
});

test('the cap stops it, and what came is kept', async () => {
  const h = harness((c, n) => ({ body: c === 'TR' ? page(c, n, 2) : page(c) }));
  assert.equal(await run(go(9), h.deps), 1);
  assert.equal(h.sent().length, 9);
  const file = h.file();
  assert.equal(file['complete'], false);
  assert.match(String(file['stoppedBecause']), /^GR page 1: the request cap was reached$/);
});

test('a refusal stops it at once, with no retry, the rate headers kept', async () => {
  const h = harness((c) => (c === 'CY' ? { status: 429, headers: { 'retry-after': '3600' } } : { body: page(c) }));
  assert.equal(await run(go(9), h.deps), 1);
  assert.deepEqual(h.sent(), ['TR1', 'CY1']);
  assert.deepEqual(
    [h.file()['stoppedBecause'], h.file()['rateHeaders']],
    ['CY page 1: HTTP 429', { 'retry-after': '3600' }],
  );
});

test('an answer that shows a filter was ignored stops it before the next page', async () => {
  const unfiltered = (c: string) => ({ body: page(c, 1, 5, [area(c), area(c, 1)]) });
  const h = harness(unfiltered);
  assert.equal(await run(go(20), h.deps), 1);
  assert.deepEqual(h.sent(), ['TR1']);
  assert.match(String(h.file()['stoppedBecause']), /type filter was not applied/);
  const other = harness((c) => ({ body: page(c, 1, 1, [area('GR')]) }));
  assert.equal(await run(go(9), other.deps), 1);
  assert.match(String(other.file()['stoppedBecause']), /country filter was not applied/);
});

test('--countries fetches only those of the theater, so none is asked for twice', async () => {
  const h = harness();
  assert.equal(await run(go(2, '--countries', 'eg,GR'), h.deps), 0);
  assert.deepEqual(h.sent(), ['EG1', 'GR1']);
  assert.deepEqual((h.file()['query'] as Record<string, unknown>)['countries'], ['EG', 'GR']);
  for (const list of ['FR', 'EG,XX1']) assert.equal(await run(go(2, '--countries', list), harness().deps), 2, list);
});

test('the key is never said or written', async () => {
  const h = harness((c) => (c === 'LB' ? { status: 401 } : { body: page(c) }));
  await run(go(9), h.deps);
  assert.ok(!h.said.join('\n').includes(KEY));
  assert.ok(![...h.written.values()].join('\n').includes(KEY));
});

test('a fetch has its own file, by its UTC minute', () => {
  assert.equal(cacheFileName('Syria', NOW), 'Syria-20261218T1650Z.json');
});
