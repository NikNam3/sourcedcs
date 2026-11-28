// The SOT's configuration, read from an injected env (never process.env at import time).

export type SotConfig = { port: number; databaseUrl: string; appKeys: ReadonlyMap<string, string> };

const DEFAULT_PORT = 3100;
const KEY_PREFIX = 'SOT_KEY_';

export function readConfig(env: Record<string, string | undefined>): SotConfig {
  const databaseUrl = env['SOT_DATABASE_URL'];
  if (databaseUrl === undefined || databaseUrl === '') {
    throw new Error('SOT_DATABASE_URL is not set');
  }
  return { port: readPort(env['PORT']), databaseUrl, appKeys: readAppKeys(env) };
}

function readPort(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT is not a port number: ${JSON.stringify(value)}`);
  }
  return port;
}

// Every non-empty SOT_KEY_<APP> defines app id <app>, lower-cased with _ as - (SOT_KEY_CRC_SYNC: crc-sync).
// There is no built-in app list: an app without a key cannot authenticate.
function readAppKeys(env: Record<string, string | undefined>): ReadonlyMap<string, string> {
  const appKeys = new Map<string, string>();
  for (const [name, key] of Object.entries(env)) {
    if (!name.startsWith(KEY_PREFIX) || key === undefined || key === '') continue;
    appKeys.set(name.slice(KEY_PREFIX.length).toLowerCase().replaceAll('_', '-'), key);
  }
  return appKeys;
}
