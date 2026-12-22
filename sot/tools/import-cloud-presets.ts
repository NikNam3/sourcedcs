// The import of DCS's cloud presets into weather.cloud-presets (ADR 0188): the records in cloud-presets/shipped.json,
// which cloud-presets/from-clouds-lua.ts made from DCS's Config/Effects/clouds.lua. On the server, once, after the deploy:
//   docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-cloud-presets.ts
// It checks every record first (the domain's own check), and sends nothing if one fails (exit 2). Empty item only,
// --resume and the stop at the first refusal are record-import.ts's. A later change to one preset is a send.ts put.
// The environment is sot-http.ts's.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { validatePreset } from '../src/domains/weather/validate.ts';
import { NotEmpty, recordsToSend, sendAll, type ItemRecord } from './record-import.ts';
import { readConnection, UsageError } from './sot-http.ts';

const USAGE = 'usage: node tools/import-cloud-presets.ts [--resume] [<presets.json>]';
const SHIPPED = fileURLToPath(new URL('./cloud-presets/shipped.json', import.meta.url));
const ITEMS = [['weather', 'cloud-presets']] as const;

/** The file's records, or NotEmpty-style refusal (exit 2) naming every record its check refuses. */
function readPresets(path: string): ItemRecord[] {
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof file !== 'object' || file === null || Array.isArray(file))
    throw new UsageError(`${path}: not a JSON object`);
  const faults: string[] = [];
  const records = Object.entries(file as Record<string, unknown>).map(([key, record]) => {
    const checked = validatePreset(key, (record ?? {}) as Record<string, unknown>);
    if (!checked.ok) faults.push(`${key}: ${checked.detail}`);
    return { domain: 'weather', item: 'cloud-presets', key, record: record as Record<string, unknown> };
  });
  if (faults.length > 0) throw new UsageError([...faults, 'nothing sent'].join('\n'));
  return records;
}

async function main(args: string[]): Promise<void> {
  const resume = args[0] === '--resume';
  const [path = SHIPPED, ...rest] = resume ? args.slice(1) : args;
  if (rest.length > 0 || path.startsWith('--')) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  const records = readPresets(path);
  const toSend = await recordsToSend(conn, records, ITEMS, resume);
  if (!(await sendAll(conn, toSend))) return;
  console.log(`weather.cloud-presets ${String(records.length)}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof NotEmpty ? 2 : 1;
}
