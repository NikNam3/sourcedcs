// What the hand tools (send.ts, import-reference.ts) share: the connection they read from the environment and a
// plain fetch for one read or one change, as app admin. The SOT has no sot-client dependency, and the tools need none.
//   SOT_URL          where the SOT listens, default http://127.0.0.1:3100 (inside the sot container);
//   SOT_KEY_ADMIN    app admin's key, required;
//   SOT_ACTOR_NAME   the name in the audit row, default the OS user.

import { userInfo } from 'node:os';

export const DEFAULT_URL = 'http://127.0.0.1:3100';
const TIMEOUT_MS = 10_000;

export type Connection = { baseUrl: string; key: string; actor: string };

type Refused = { ok: false; status: number; error: string; detail?: string; conflict?: unknown };

export type Sent = { ok: true; seq: number } | Refused;

/** A wrong invocation: the tools print its message and exit 2. */
export class UsageError extends Error {}

export function readConnection(env: Record<string, string | undefined>): Connection {
  const key = env['SOT_KEY_ADMIN'] ?? '';
  if (key === '') throw new UsageError('SOT_KEY_ADMIN is not set');
  const url = env['SOT_URL'] ?? '';
  const actor = env['SOT_ACTOR_NAME'] ?? '';
  return {
    baseUrl: (url === '' ? DEFAULT_URL : url).replace(/\/+$/, ''),
    key,
    actor: actor === '' ? userInfo().username : actor,
  };
}

function itemUrl(conn: Connection, domain: string, item: string): string {
  return `${conn.baseUrl}/v1/${encodeURIComponent(domain)}/${encodeURIComponent(item)}`;
}

async function bodyOf(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // not JSON: reported below by status
  }
  return {};
}

/** The item's Answer as the SOT gives it. Anything but a 200 throws. */
export async function readItem(conn: Connection, domain: string, item: string): Promise<Record<string, unknown>> {
  const res = await fetch(itemUrl(conn, domain, item), {
    headers: { authorization: `Bearer ${conn.key}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await bodyOf(res);
  if (res.status !== 200) {
    const error = typeof body['error'] === 'string' ? body['error'] : 'no error text';
    throw new Error(`GET ${domain}/${item}: ${String(res.status)} ${error}`);
  }
  return body;
}

/** One change, sent for the actor { sub: null, name }. A refusal is returned, not thrown. */
export async function sendChange(conn: Connection, domain: string, item: string, change: unknown): Promise<Sent> {
  const res = await fetch(itemUrl(conn, domain, item), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${conn.key}`,
      'content-type': 'application/json',
      'x-sot-actor': JSON.stringify({ sub: null, name: conn.actor }),
    },
    body: JSON.stringify(change),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await bodyOf(res);
  if (res.status === 200 && typeof body['seq'] === 'number') return { ok: true, seq: body['seq'] };
  const error = typeof body['error'] === 'string' ? body['error'] : `HTTP ${String(res.status)}`;
  const refusal: Refused = { ok: false, status: res.status, error };
  if (typeof body['detail'] === 'string') refusal.detail = body['detail'];
  if (body['conflict'] !== undefined) refusal.conflict = body['conflict'];
  return refusal;
}

/** `<status> <error>[: <detail>][ <conflict as JSON>]`, the line the tools print for a refusal. */
export function describeRefusal(sent: Refused): string {
  const head = `${String(sent.status)} ${sent.error}`;
  const line = sent.detail === undefined ? head : `${head}: ${sent.detail}`;
  return sent.conflict === undefined ? line : `${line} ${JSON.stringify(sent.conflict)}`;
}
