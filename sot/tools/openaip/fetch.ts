// The one place that calls openAIP (docs/wip/DES-OPENAIP.md §2). Run by hand on the maintainer's machine, never in the
// sot container (the key is not there):
//   node --env-file=<the repo's .env> tools/openaip/fetch.ts --theater Syria --out <dir> [--since <ISO time>]
//     [--countries EG,GR]  only these of the theater's countries
//     [--go --max-requests <n>]
// Without --go it prints the requests it would send and sends nothing. With --go it sends them one at a time, never
// more than --max-requests (no default), and never one again: no retry. The first page of each country follows; a
// further page only while the cap allows. It stops at the first refused or unreadable answer, or at the first answer
// that shows a filter was not applied (requests.ts readPage). What came is written to <dir>/<theater>-<UTC>.json,
// marked `complete: false` with the reason when it stopped early, so no credit spent is lost. The key comes from
// OPENAIP_API_KEY and is never printed. Exit 0 done (or only listed), 1 stopped early (the file says why), 2 nothing sent.

import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cacheFileName,
  CENTER_TYPES,
  FIELDS,
  firstRequests,
  KEY_HEADER,
  rateHeaders,
  readPage,
  requestFor,
  type Page,
  type Request,
} from './requests.ts';

const USAGE =
  'usage: node --env-file=<.env> tools/openaip/fetch.ts --theater <name> --out <dir> [--since <ISO time>] [--countries <CC,CC>] [--go --max-requests <n>]';

const TIMEOUT_MS = 60_000;

export type Args = {
  theater: string;
  out: string;
  since?: string;
  countries?: string[];
  go: boolean;
  maxRequests?: number;
};
export type Deps = {
  env: Record<string, string | undefined>;
  fetch: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
  now: () => Date;
  exists: (path: string) => boolean;
  write: (path: string, text: string) => void;
  say: (line: string) => void;
};

export class UsageError extends Error {}

export function parseArgs(argv: readonly string[]): Args {
  const value = (flag: string): string | undefined => {
    const at = argv.indexOf(flag);
    if (at < 0) return undefined;
    const next = argv[at + 1];
    if (next === undefined || next.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    return next;
  };
  const known = new Set(['--theater', '--out', '--since', '--countries', '--go', '--max-requests']);
  const unknown = argv.filter((a) => a.startsWith('--') && !known.has(a));
  if (unknown.length > 0) throw new UsageError(`unknown ${unknown.join(' ')}`);
  const theater = value('--theater');
  const out = value('--out');
  if (theater === undefined || out === undefined) throw new UsageError('--theater and --out are needed');
  const since = value('--since');
  if (since !== undefined && Number.isNaN(Date.parse(since))) throw new UsageError(`--since ${since} is no time`);
  const list = value('--countries');
  const countries = list?.split(',').map((c) => c.trim().toUpperCase());
  if (countries !== undefined && (countries.length === 0 || !countries.every((c) => /^[A-Z]{2}$/.test(c))))
    throw new UsageError(`--countries ${String(list)} is not a list of two-letter country codes`);
  const max = value('--max-requests');
  const maxRequests = max === undefined ? undefined : Number(max);
  if (maxRequests !== undefined && (!Number.isInteger(maxRequests) || maxRequests < 1))
    throw new UsageError('--max-requests must be a whole number of at least 1');
  const go = argv.includes('--go');
  if (go && maxRequests === undefined) throw new UsageError('--go needs --max-requests');
  return {
    theater,
    out,
    go,
    ...(since === undefined ? {} : { since: new Date(since).toISOString() }),
    ...(countries === undefined ? {} : { countries }),
    ...(maxRequests === undefined ? {} : { maxRequests }),
  };
}

type Fetched = { country: string; page: Page };
type Stop = { reason: string; request: Request };

/** Sends `first`, and each country's further pages while the cap allows; stops at the first problem. */
async function send(first: Request[], args: Args, key: string, deps: Deps) {
  const pages: Fetched[] = [];
  let sent = 0;
  let rate: Record<string, string> = {};
  const queue = [...first];
  for (let request = queue.shift(); request !== undefined; request = queue.shift()) {
    if (sent >= (args.maxRequests ?? 0))
      return { pages, sent, rate, stop: { reason: 'the request cap was reached', request } };
    sent += 1;
    deps.say(`GET ${request.country} page ${String(request.page)}`);
    let response: Response;
    try {
      response = await deps.fetch(request.url, {
        headers: { [KEY_HEADER]: key, accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      return { pages, sent, rate, stop: { reason: `no answer: ${(err as Error).message}`, request } };
    }
    rate = rateHeaders(response.headers);
    if (!response.ok) return { pages, sent, rate, stop: { reason: `HTTP ${String(response.status)}`, request } };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { pages, sent, rate, stop: { reason: 'the answer is not JSON', request } };
    }
    const read = readPage(body, request);
    if ('problem' in read) return { pages, sent, rate, stop: { reason: read.problem, request } };
    pages.push({ country: request.country, page: read.page });
    if (read.page.page < read.page.totalPages) queue.unshift(requestFor(request.country, request.page + 1, args.since));
  }
  return { pages, sent, rate, stop: null as Stop | null };
}

/** The file's contents: everything the converter needs, and where it came from. */
function fileOf(
  args: Args,
  at: Date,
  asked: Request[],
  pages: Fetched[],
  sent: number,
  rate: Record<string, string>,
  stop: Stop | null,
) {
  return {
    source: 'openAIP',
    attribution: 'Airspace data from openAIP, https://www.openaip.net',
    licence: 'CC BY-NC 4.0',
    fetchedAt: at.toISOString(),
    theater: args.theater,
    query: {
      countries: asked.map((r) => r.country),
      types: CENTER_TYPES,
      fields: FIELDS,
      ...(args.since === undefined ? {} : { updatedAfter: args.since }),
    },
    complete: stop === null,
    ...(stop === null
      ? {}
      : { stoppedBecause: `${stop.request.country} page ${String(stop.request.page)}: ${stop.reason}` }),
    requestsSent: sent,
    rateHeaders: rate,
    pages: pages.map(({ country, page }) => ({ country, ...page })),
  };
}

/** @returns the exit code (see the head of this file) */
export async function run(argv: readonly string[], deps: Deps): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    deps.say(`${err.message}\n${USAGE}`);
    return 2;
  }
  const first = firstRequests(args.theater, args.since, args.countries);
  if (first === null) {
    deps.say(`no country list for theater ${args.theater}, or a country not on it (requests.ts THEATER_COUNTRIES)`);
    return 2;
  }
  deps.say(`${String(first.length)} requests, one per country; a country with more than one page asks for more:`);
  for (const r of first) deps.say(`  ${r.country}  ${r.url}`);
  if (!args.go) {
    deps.say('nothing sent: add --go --max-requests <n> to send them');
    return 0;
  }
  const key = deps.env['OPENAIP_API_KEY'];
  if (key === undefined || key === '') {
    deps.say('OPENAIP_API_KEY is not set: run with node --env-file=<the .env that holds it>');
    return 2;
  }
  if (!deps.exists(args.out)) {
    deps.say(`--out ${args.out} does not exist`);
    return 2;
  }
  if ((args.maxRequests ?? 0) < first.length) {
    deps.say(
      `--max-requests ${String(args.maxRequests)} is fewer than the ${String(first.length)} first pages: nothing sent`,
    );
    return 2;
  }
  const at = deps.now();
  const path = join(args.out, cacheFileName(args.theater, at));
  if (deps.exists(path)) {
    deps.say(`${path} exists: nothing sent`);
    return 2;
  }
  const { pages, sent, rate, stop } = await send(first, args, key, deps);
  deps.write(path, `${JSON.stringify(fileOf(args, at, first, pages, sent, rate, stop), null, 2)}\n`);
  for (const { country, page } of pages)
    deps.say(`  ${country} page ${String(page.page)}/${String(page.totalPages)}: ${String(page.items.length)} areas`);
  deps.say(`${String(sent)} requests sent; rate headers: ${JSON.stringify(rate)}`);
  deps.say(`written: ${path}`);
  if (stop === null) return 0;
  deps.say(`stopped early at ${stop.request.country} page ${String(stop.request.page)}: ${stop.reason}`);
  return 1;
}

/** Run as a command, not imported by a test (Node 22 has no import.meta.main). */
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const deps: Deps = {
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    now: () => new Date(),
    exists: existsSync,
    write: (path, text) => {
      writeFileSync(path, text, { flag: 'wx' });
    },
    say: (line) => {
      process.stdout.write(`${line}\n`);
    },
  };
  process.exitCode = await run(process.argv.slice(2), deps);
}
