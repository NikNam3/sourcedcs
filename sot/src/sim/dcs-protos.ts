// The DCS link's pure helpers: where the DCS-gRPC protos are, loading a service client from them, the reconnect
// backoff and Eval's double-encoded json.

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';

import type { FingerprintFields } from './fingerprint.ts';

export type ClientCtor<C> = new (address: string, credentials: grpc.ChannelCredentials, options: object) => C;

const SOT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;

/** The DCS-gRPC protos: DCS_GRPC_PROTO_PATH, else <sot root>/../dcs-grpc-protos (the image copies them there). */
export function dcsProtoRoot(env: Record<string, string | undefined>): string {
  const dir = env['DCS_GRPC_PROTO_PATH'];
  return dir === undefined || dir === '' ? join(SOT_ROOT, '..', 'dcs-grpc-protos') : dir;
}

// The wait before reconnect attempt n (0 first): 1 s doubling to the cap, jittered to 50-100 % and never below 1 s.
export function backoffMs(n: number, random: () => number, capMs = BACKOFF_CAP_MS): number {
  const nominal = Math.min(capMs, BACKOFF_BASE_MS * 2 ** Math.min(n, 30));
  return Math.max(BACKOFF_BASE_MS, Math.round(nominal * (0.5 + random() / 2)));
}

/** The client constructor of one service in a proto file; a missing file or service throws. */
export function ctor<C>(protoRoot: string, file: string, path: string[]): ClientCtor<C> {
  const def = protoLoader.loadSync(join(protoRoot, file), { keepCase: true, includeDirs: [protoRoot] });
  let node: unknown = grpc.loadPackageDefinition(def);
  for (const key of path) node = (node as Record<string, unknown>)[key];
  if (typeof node !== 'function') throw new Error(`${file} has no service ${path.join('.')}`);
  return node as ClientCtor<C>;
}

// Eval answers the JSON of what the Lua returned; net.lua2json returned a JSON string, so it is parsed twice.
export function parseFields(json: string | undefined): FingerprintFields | null {
  if (json === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(JSON.parse(json) as string);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
