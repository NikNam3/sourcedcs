// The Center areas of a theater, built by tools/fir_outlines (DES-OPENAIP §4, H308, H309), into airspaces.all. Run by
// hand inside the sot container, outside a mission:
//   docker compose exec -T sot node tools/import-outlines.ts --file <fir-outlines-<theater>.json> --replace <code>
//   docker compose exec -T sot node tools/import-outlines.ts --file ... --replace <code> --go [--resume]
// Without --go it sends nothing: it checks everything the SOT would and prints what --go would do. With --go it first
// deletes the --replace areas (the ones they take over from: the SOT refuses an area sharing their volume; a code that is
// in the file too is a new version of that area, and one stored as the file gives it already stays), then puts every area of the file as app admin (expect 'absent'), an area after the ones it excludes. The areas are hand
// records (origin HAND): the file was cut and simplified as a whole, so a later openAIP fetch is a rebuild, never a merge.
// Before anything is sent: a record the SOT would refuse, a code that is stored already (without --resume, or stored
// differently with it), an exclude that names no area, or two areas sharing volume stops it (exit 2, naming every one).
// It stops at the first refusal of the SOT (exit 1). The environment is sot-http.ts's.

import { readFileSync } from 'node:fs';

import { findSharedVolume } from '../src/domains/airspaces/shared-volume.ts';
import { airspaceKey, validateAirspace, type Airspace, type Jurisdiction } from '../src/domains/airspaces/validate.ts';
import { inOrder, isSameRecord, keyOf, readRows, type Obj, type Row } from './airspaces/sending.ts';
import { describeRefusal, readConnection, sendChange, UsageError, type Connection } from './sot-http.ts';

const USAGE = 'usage: node tools/import-outlines.ts --file <fir-outlines file> [--replace <code>]... [--go [--resume]]';
const DOMAIN = 'airspaces';
const ITEM = 'all';

/** Nothing may be sent: exit 2. */
class Refused extends Error {}

type Args = { file: string; replace: string[]; go: boolean; resume: boolean };
type Plan = { theater: string; deletes: string[]; puts: Airspace[]; kept: number };

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { file: '', replace: [], go: false, resume: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const value = argv[i + 1];
    if (arg === '--go') args.go = true;
    else if (arg === '--resume') args.resume = true;
    else if ((arg === '--file' || arg === '--replace') && value !== undefined && !value.startsWith('--')) {
      if (arg === '--file') args.file = value;
      else args.replace.push(value);
      i++;
    } else throw new UsageError(USAGE);
  }
  if (args.file === '' || (args.resume && !args.go)) throw new UsageError(USAGE);
  return args;
}

function readFile(path: string): { theater: string; records: Airspace[] } {
  const file = JSON.parse(readFileSync(path, 'utf8')) as { theater?: unknown; areas?: { record?: Obj }[] };
  if (typeof file.theater !== 'string' || !Array.isArray(file.areas)) {
    throw new Refused(`${path}: not a FIR outlines file (theater, areas)`);
  }
  const faults: string[] = [];
  const records = file.areas.flatMap(({ record = {} }) => {
    const key = airspaceKey(String(record['theater']), String(record['airspaceId']));
    const checked = validateAirspace(key, record);
    if (!checked.ok) faults.push(`${key}: ${checked.detail}`);
    else if (checked.value.theater !== file.theater) faults.push(`${key}: not of theater ${String(file.theater)}`);
    return checked.ok ? [checked.value] : [];
  });
  if (faults.length > 0)
    throw new Refused([...faults, 'nothing sent: the file has records the SOT refuses'].join('\n'));
  return { theater: file.theater, records };
}

/** What --go would do, or Refused naming everything that stops it. */
function planOf(args: Args, theater: string, records: Airspace[], rows: Row[]): Plan {
  const faults: string[] = [];
  const stored = new Map(rows.map((row) => [row.key, row.record]));
  const isDone = (key: string): boolean => {
    const [held, record] = [stored.get(key), records.find((r) => keyOf(r) === key)];
    return held !== undefined && record !== undefined && isSameRecord(held, record);
  };
  const toReplace = args.replace.map((code) => airspaceKey(theater, code));
  const replaced = new Set(toReplace.filter((key) => !isDone(key)));
  for (const key of replaced) {
    if (!stored.has(key) && !args.resume) faults.push(`${key}: to replace, but not stored`);
  }
  const puts = records.filter((record) => {
    const held = stored.get(keyOf(record));
    if (held === undefined || replaced.has(keyOf(record))) return true;
    if (!args.resume && !toReplace.includes(keyOf(record)))
      faults.push(`${keyOf(record)}: stored already (--resume continues a stopped run)`);
    else if (!isSameRecord(held, record)) faults.push(`${keyOf(record)}: stored, but not as the file gives it`);
    return false;
  });
  const staying = rows.filter((row) => !replaced.has(row.key));
  const after = [
    ...staying.flatMap(({ key, record }) => {
      const plain = Object.fromEntries(
        Object.entries(record).filter(([name]) => name !== 'origin' && name !== 'handSet'),
      );
      const checked = validateAirspace(key, plain);
      return checked.ok ? [checked.value] : [];
    }),
    ...puts,
  ];
  const known = new Set(after.map(keyOf));
  for (const record of puts) {
    if (record.kind !== 'JURISDICTION') continue;
    for (const code of record.excludes) {
      if (!known.has(airspaceKey(theater, code))) faults.push(`${keyOf(record)}: excludes ${code}, which is no area`);
    }
  }
  const order = inOrder(puts, new Set(staying.map((row) => row.key)));
  if (!order.ok) faults.push(`${order.stuck.join(', ')}: exclude each other`);
  const jurisdictions = after.filter((a): a is Jurisdiction => a.kind === 'JURISDICTION' && a.theater === theater);
  const shared = findSharedVolume(jurisdictions);
  if (shared !== null) faults.push(`${shared.join(' and ')} would share volume`);
  if (faults.length > 0) throw new Refused([...faults, 'nothing sent: settle these first'].join('\n'));
  const deletes = [...replaced].filter((key) => stored.has(key));
  return { theater, deletes, puts: order.ok ? order.records : [], kept: records.length - puts.length };
}

async function send(conn: Connection, plan: Plan): Promise<boolean> {
  const changes = [
    ...plan.deletes.map((key) => ({ op: 'delete', key })),
    ...plan.puts.map((record) => ({ op: 'put', key: keyOf(record), record, expect: 'absent' })),
  ];
  for (const change of changes) {
    const sent = await sendChange(conn, DOMAIN, ITEM, change);
    if (!sent.ok) {
      console.error(`${DOMAIN}.${ITEM} ${change.op} ${change.key}: ${describeRefusal(sent)}`);
      return false;
    }
  }
  return true;
}

try {
  const args = parseArgs(process.argv.slice(2));
  const conn = readConnection(process.env);
  const { theater, records } = readFile(args.file);
  const plan = planOf(args, theater, records, await readRows(conn, DOMAIN, ITEM));
  for (const key of plan.deletes) console.log(`delete ${key}`);
  for (const record of plan.puts) console.log(`put    ${keyOf(record)}`);
  if (plan.kept > 0) console.log(`kept   ${String(plan.kept)} stored already as the file gives them`);
  if (!args.go) console.log('nothing sent (--go sends it)');
  else if (await send(conn, plan))
    console.log(`${DOMAIN}.${ITEM} ${String(plan.puts.length)} put, ${String(plan.deletes.length)} deleted`);
  else process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof Refused ? 2 : 1;
}
