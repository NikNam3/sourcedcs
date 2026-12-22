// A SOT on PGlite for the tests of the hand tools (import-airspaces.ts, import-outlines.ts, import-cloud-presets.ts): the app listening on a free
// port with app admin's key, theater Syria stored, a tool run as a child process against it, and the item read and
// changed over HTTP as the tool would.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { createApp } from '../../src/app.ts';
import { migrate } from '../../src/db/migrate.ts';
import { createPgliteDb } from '../../src/db/pglite.ts';
import { servedRegistry } from '../../src/domains/served.ts';
import { BASE_ENV } from './env.ts';

const run = promisify(execFile);

export type Obj = Record<string, unknown>;
export type Row = { key: string; record: Obj };
export type Result = { code: number; stdout: string; stderr: string };
export type ToolSot = {
  /** The tool at `path` with `args`, against this SOT, or against `at` (a stand-in in front of it). */
  tool: (path: string, args: string[], at?: string) => Promise<Result>;
  url: string;
  stored: (domain?: string, item?: string) => Promise<Row[]>;
  /** One change to `<domain>/<item>` (default `all`) as app admin; the HTTP status. */
  send: (domain: string, change: Obj, item?: string) => Promise<number>;
  /** `value` as a JSON file in a directory removed afterwards; its path. */
  write: (value: unknown) => string;
};

export async function withToolSot(fn: (sot: ToolSot) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  const dir = mkdtempSync(join(tmpdir(), 'tool-sot-'));
  let server: Server | undefined;
  let files = 0;
  try {
    await migrate(db);
    const registry = servedRegistry({ name: 'sim', items: {} }, () => new Date('2026-12-16T12:00:00.000Z'));
    server = createApp({ env: { ...BASE_ENV, SOT_KEY_ADMIN: 'adm' }, db, registry }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const headers = {
      authorization: 'Bearer adm',
      'content-type': 'application/json',
      'x-sot-actor': JSON.stringify({ sub: null, name: 'tool test' }),
    };
    const sot: ToolSot = {
      url,
      tool: async (path, args, at = url) => {
        const env = { ...process.env, SOT_URL: at, SOT_KEY_ADMIN: 'adm', SOT_ACTOR_NAME: 'tool test' };
        try {
          return { code: 0, ...(await run(process.execPath, [path, ...args], { env })) };
        } catch (error) {
          const { code, stdout, stderr } = error as Result;
          return { code, stdout, stderr };
        }
      },
      stored: async (domain = 'airspaces', item = 'all') => {
        const response = await fetch(`${url}/v1/${domain}/${item}`, { headers });
        return ((await response.json()) as { value: Row[] }).value;
      },
      send: async (domain, change, item = 'all') => {
        const response = await fetch(`${url}/v1/${domain}/${item}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(change),
        });
        return response.status;
      },
      write: (value) => {
        const path = join(dir, `${String(files++)}.json`);
        writeFileSync(path, JSON.stringify(value));
        return path;
      },
    };
    const syria = { op: 'put', key: 'Syria', record: { utcOffsetHours: 3, transitionAltFt: 10000 } };
    assert.equal(await sot.send('theaters', syria), 200);
    await fn(sot);
  } finally {
    server?.closeAllConnections();
    server?.close();
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
