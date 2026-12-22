// The SOT's configuration, read from an injected env (never process.env at import time).

import { isName } from './names.ts';

export type SotConfig = {
  port: number;
  databaseUrl: string;
  dcsHost: string;
  dcsToken: string | null;
  appKeys: ReadonlyMap<string, string>;
};

// The app id the SOT writes its own changes as (ADR 0167 §3). No SOT_KEY_* may define it.
export const SOT_APP_ID = 'sot';

const DEFAULT_PORT = 3100;
const KEY_PREFIX = 'SOT_KEY_';

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): SotConfig {
  return {
    port: readPort(env),
    databaseUrl: readDatabaseUrl(env),
    dcsHost: readDcsHost(env),
    dcsToken: readDcsToken(env),
    appKeys: readAppKeys(env),
  };
}

// The DCS-gRPC server the SOT reads the sim from, as host:port.
export function readDcsHost(env: Env): string {
  const host = env['SOT_DCS_GRPC_HOST'];
  if (host === undefined || host === '') throw new Error('SOT_DCS_GRPC_HOST is not set');
  return host;
}

// The DCS-gRPC login token (sim/dcs-token.ts), or null: a server without its `auth` setting needs none.
function readDcsToken(env: Env): string | null {
  const token = env['SOT_DCS_GRPC_TOKEN'];
  return token === undefined || token === '' ? null : token;
}

// server.ts needs these two before createApp (to build the Db and to listen); they are readConfig's own parsers.
export function readDatabaseUrl(env: Env): string {
  const databaseUrl = env['SOT_DATABASE_URL'];
  if (databaseUrl === undefined || databaseUrl === '') {
    throw new Error('SOT_DATABASE_URL is not set');
  }
  return databaseUrl;
}

export function readPort(env: Env): number {
  const value = env['PORT'];
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT is not a port number: ${JSON.stringify(value)}`);
  }
  return port;
}

// Every non-empty SOT_KEY_<APP> defines app id <app>, lower-cased with _ as - (SOT_KEY_CRC_SYNC: crc-sync).
// There is no built-in app list: an app without a key cannot authenticate.
// Start-up errors (each names the variables, never a key): a bare SOT_KEY_, an app id that is not a NAME
// (names.ts), the SOT's own app id, two variables for one app id, and two apps with the same key (the SOT tells apps apart by their key).
function readAppKeys(env: Env): ReadonlyMap<string, string> {
  const appKeys = new Map<string, string>();
  const variableOfApp = new Map<string, string>();
  const variableOfKey = new Map<string, string>();
  for (const [name, key] of Object.entries(env)) {
    if (!name.startsWith(KEY_PREFIX) || key === undefined || key === '') continue;
    const app = name.slice(KEY_PREFIX.length).toLowerCase().replaceAll('_', '-');
    if (app === '') throw new Error(`${name} names no app: use SOT_KEY_<APP>`);
    if (!isName(app)) {
      throw new Error(`${name} gives app id ${JSON.stringify(app)}, not a valid name: use SOT_KEY_<WORD>_<WORD>`);
    }
    if (app === SOT_APP_ID) throw new Error(`${name} names the SOT itself: app ${SOT_APP_ID} is reserved`);
    const sameApp = variableOfApp.get(app);
    if (sameApp !== undefined) throw new Error(`${sameApp} and ${name} both define app ${app}`);
    const sameKey = variableOfKey.get(key);
    if (sameKey !== undefined) throw new Error(`${sameKey} and ${name} have the same key: each app needs its own`);
    variableOfApp.set(app, name);
    variableOfKey.set(key, name);
    appKeys.set(app, key);
  }
  return appKeys;
}
