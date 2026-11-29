// The UTC offset of each DCS theater, from refdata/theaters.json (local = Z + offset, keyed by the name
// DCS-gRPC's GetTheatre returns). The file is REFDATA_DIR/theaters.json, else <sot root>/../refdata/theaters.json.
// It is read once at start-up and never written. A missing, unreadable or malformed file is a start-up error
// that names the path: there is no empty table.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Env = Record<string, string | undefined>;

const SOT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function refdataDir(env: Env): string {
  const dir = env['REFDATA_DIR'];
  return dir === undefined || dir === '' ? join(SOT_ROOT, '..', 'refdata') : dir;
}

export function loadUtcOffsets(env: Env): ReadonlyMap<string, number> {
  const path = join(refdataDir(env), 'theaters.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`refdata ${path} cannot be read: ${reason}`, { cause: error });
  }
  const theaters = isRecord(parsed) ? parsed['theaters'] : undefined;
  if (!isRecord(theaters)) throw new Error(`refdata ${path} has no theaters object`);
  const offsets = new Map<string, number>();
  for (const [name, theater] of Object.entries(theaters)) {
    const offset = isRecord(theater) ? theater['utcOffsetHours'] : undefined;
    if (typeof offset !== 'number' || !Number.isFinite(offset)) {
      throw new Error(`refdata ${path}: theater ${name} has no numeric utcOffsetHours`);
    }
    offsets.set(name, offset);
  }
  return offsets;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
