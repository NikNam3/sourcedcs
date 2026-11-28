// The SOT's configuration, read from an injected env (never process.env at import time).

export type SotConfig = { port: number; databaseUrl: string; appKeys: ReadonlyMap<string, string> };

const DEFAULT_PORT = 3100;
const KEY_PREFIX = 'SOT_KEY_';

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): SotConfig {
  return { port: readPort(env), databaseUrl: readDatabaseUrl(env), appKeys: readAppKeys(env) };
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
function readAppKeys(env: Env): ReadonlyMap<string, string> {
  const appKeys = new Map<string, string>();
  for (const [name, key] of Object.entries(env)) {
    if (!name.startsWith(KEY_PREFIX) || key === undefined || key === '') continue;
    appKeys.set(name.slice(KEY_PREFIX.length).toLowerCase().replaceAll('_', '-'), key);
  }
  return appKeys;
}
