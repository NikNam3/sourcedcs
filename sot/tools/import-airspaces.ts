// The one-shot import of prod's airspaces into airspaces.all (DES-SSOT-P05-AIRSPACE §7). On the server, once, from a
// copy of crc-sync's Board snapshot:
//   docker compose exec -T sot node tools/import-airspaces.ts --list --board <efsp-board.json> > codes.json
//   docker compose exec sot node tools/import-airspaces.ts --board <efsp-board.json> --codes codes.json [--resume]
// --list sends nothing: it prints a code for every area (stdout, the codes file to check: a "?" needs one, null leaves
// the area out) and what changes on the way (stderr). The environment is sot-http.ts's.
// The import sends each record as app admin through the HTTP API (expect 'absent'), an area after the ones it excludes.
// Before anything is sent: a code or a value that is not settled stops it (exit 2, naming every one). Without --resume
// the item must be empty (exit 2 otherwise). With --resume a stored record is kept when it is the files'; any other
// refuses (exit 2). It stops at the first refusal of the SOT (exit 1), and prints the count at the end (exit 0).

import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { airspaceKey, type Airspace } from '../src/domains/airspaces/validate.ts';
import { checkCodes, suggestCodes, type Codes } from './airspaces/codes.ts';
import { convertArea } from './airspaces/convert.ts';
import { areaKey, isObj, readAreas, type Obj, type SourceArea } from './airspaces/read-board.ts';
import { describeRefusal, readConnection, readItem, sendChange, UsageError, type Connection } from './sot-http.ts';

const USAGE =
  'usage: node tools/import-airspaces.ts --list --board <efsp-board.json> > codes.json\n' +
  '       node tools/import-airspaces.ts --board <efsp-board.json> --codes <codes.json> [--resume]';

const DOMAIN = 'airspaces';
const ITEM = 'all';

/** Thrown when nothing may be sent (the files or the stored records): exit 2. */
class Refused extends Error {}

type Row = { key: string; record: Obj };
type Args = { board: string; resume: boolean; codes: string | null };

async function readRows(conn: Connection, domain: string): Promise<Row[]> {
  const answer = await readItem(conn, domain, ITEM);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${domain}/${ITEM} did not answer OK with a list`);
  }
  return answer['value'] as Row[];
}

async function transitionAltitudes(conn: Connection): Promise<ReadonlyMap<string, number>> {
  const rows = await readRows(conn, 'theaters');
  return new Map(rows.map(({ key, record }) => [key, record['transitionAltFt'] as number]));
}

function convertAll(areas: readonly SourceArea[], codes: Codes, altitudes: ReadonlyMap<string, number>) {
  const converted = areas.map((area) => ({ area, ...convertArea(area, codes, altitudes.get(area.theater)) }));
  return {
    records: converted.flatMap(({ area, record }) => (record === null ? [] : [{ from: areaKey(area), record }])),
    notes: converted.flatMap((c) => c.notes),
    faults: converted.flatMap((c) => c.faults),
  };
}

/** A theater's names are unique in the SOT, and were not on the Board. */
function nameFaults(records: readonly { from: string; record: Airspace }[]): string[] {
  const holders = new Map<string, string>();
  return records.flatMap(({ from, record }) => {
    const name = `${record.theater}/${record.name.toLowerCase()}`;
    const holder = holders.get(name);
    holders.set(name, from);
    return holder === undefined ? [] : [`${holder}, ${from}: the same name ${record.name}`];
  });
}

const keyOf = (record: Airspace) => airspaceKey(record.theater, record.airspaceId);

/** The records in an order the SOT takes: an area after the ones it excludes. */
function inOrder(records: readonly Airspace[]): Airspace[] {
  const placed = new Set<string>();
  const ordered: Airspace[] = [];
  let waiting = [...records];
  while (waiting.length > 0) {
    const ready = waiting.filter(
      (r) => r.kind !== 'JURISDICTION' || r.excludes.every((code) => placed.has(airspaceKey(r.theater, code))),
    );
    if (ready.length === 0) {
      throw new Refused(`${waiting.map(keyOf).join(', ')}: exclude each other, or no area\nnothing sent`);
    }
    for (const record of ready) placed.add(keyOf(record));
    ordered.push(...ready);
    waiting = waiting.filter((r) => !ready.includes(r));
  }
  return ordered;
}

function isSameRecord(stored: Obj, record: Airspace): boolean {
  const { origin, handSet } = stored; // the SOT's own two
  return isDeepStrictEqual(stored, { ...record, origin, handSet });
}

/** The records not yet stored, or Refused when what is stored is not a stopped run of these files. */
async function recordsToSend(conn: Connection, records: Airspace[], resume: boolean): Promise<Airspace[]> {
  const stored = await readRows(conn, DOMAIN);
  if (!resume && stored.length > 0) {
    throw new Refused(
      `${DOMAIN}.${ITEM} already holds records (${String(stored.length)})\n` +
        'nothing sent: the import runs only into an empty item (--resume continues a stopped one)',
    );
  }
  const faults = stored.flatMap(({ key, record }) => {
    const mine = records.find((r) => keyOf(r) === key);
    if (mine === undefined) return [`${key}: stored, but not in the files`];
    return isSameRecord(record, mine) ? [] : [`${key}: stored, but not as the files give it`];
  });
  if (faults.length > 0) {
    throw new Refused([...faults, 'nothing sent: --resume keeps only records equal to the files'].join('\n'));
  }
  const held = new Set(stored.map((row) => row.key));
  return records.filter((record) => !held.has(keyOf(record)));
}

async function list(conn: Connection, { board }: Args): Promise<void> {
  const { areas, notes } = readAreas(board);
  const codes = suggestCodes(areas);
  const converted = convertAll(areas, codes, await transitionAltitudes(conn));
  console.log(JSON.stringify(Object.fromEntries(codes), null, 2));
  for (const line of [...converted.notes, ...notes, ...converted.faults]) console.error(line);
}

async function load(conn: Connection, { board, resume }: Args, codesPath: string): Promise<void> {
  const { areas } = readAreas(board);
  const file: unknown = JSON.parse(readFileSync(codesPath, 'utf8'));
  if (!isObj(file)) throw new Refused(`${codesPath}: not a JSON object`);
  const { codes, faults } = checkCodes(file, areas);
  const converted = convertAll(areas, codes, await transitionAltitudes(conn));
  faults.push(...converted.faults, ...nameFaults(converted.records));
  if (faults.length > 0) throw new Refused([...faults, 'nothing sent: settle these first'].join('\n'));
  const records = inOrder(converted.records.map(({ record }) => record));
  for (const record of await recordsToSend(conn, records, resume)) {
    const key = keyOf(record);
    const sent = await sendChange(conn, DOMAIN, ITEM, { op: 'put', key, record, expect: 'absent' });
    if (!sent.ok) {
      console.error(`${DOMAIN}.${ITEM} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`${DOMAIN}.${ITEM} ${String(records.length)}`);
}

function parseArgs(args: string[]): Args {
  const flags = new Set<string>();
  const paths: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    const value = args[i + 1];
    if (arg === '--list' || arg === '--resume') flags.add(arg);
    else if ((arg === '--board' || arg === '--codes') && value !== undefined && !value.startsWith('--')) {
      paths[arg] = value;
      i++;
    } else throw new UsageError(USAGE);
  }
  const { '--board': board, '--codes': codes = null } = paths;
  const isList = flags.has('--list');
  if (board === undefined || isList === (codes !== null) || (isList && flags.has('--resume'))) {
    throw new UsageError(USAGE);
  }
  return { board, resume: flags.has('--resume'), codes };
}

try {
  const args = parseArgs(process.argv.slice(2));
  const conn = readConnection(process.env);
  await (args.codes === null ? list(conn, args) : load(conn, args, args.codes));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof Refused ? 2 : 1;
}
