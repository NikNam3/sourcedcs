// The new Position ids of Ankara's sectors (docs/adr/0206, amended 2026-12-26: LTAA15U is LTAA15U) in the records that name
// them: the owners and the controlling and using Positions of airspaces.all, and the keys of frequencies.all
// (LTAA/15U is LTAA/15U). Run once by hand inside the sot container, after the crc-sync with the new ids is up:
//   docker compose exec -T sot node tools/rename-sectors.ts
//   docker compose exec -T -e SOT_ACTOR_NAME=<name> sot node tools/rename-sectors.ts --go [--back]
// Without --go it only lists what it would do. It reads what is stored now, so an edited area or frequency keeps its edit.
// An area is changed in place, and only in the version read; a frequency is put under its new key before the old one
// goes. A new key that is stored already with another value stops it before anything is sent (exit 2). It stops at the
// SOT's first refusal (exit 1); the same command again does the rest. --back is the way back, to the old ids.

import { readRows, type Obj, type Row } from './airspaces/sending.ts';
import { describeRefusal, readConnection, sendChange, UsageError } from './sot-http.ts';

const USAGE = 'usage: node tools/rename-sectors.ts [--go] [--back]';
const NUMBER = '((?:[1-9]|1\\d|2[01])[LMU])';
const FORWARD = { position: new RegExp(`^S${NUMBER}$`), id: 'LTAA$1', key: new RegExp(`^LTAA/S${NUMBER}(-UHF)?$`) };
const BACK = { position: new RegExp(`^LTAA${NUMBER}$`), id: 'S$1', key: new RegExp(`^LTAA/${NUMBER}(-UHF)?$`) };

type Change = { domain: string; body: Obj; says: string };

const rename = (value: unknown, way: typeof FORWARD): unknown =>
  typeof value === 'string' ? value.replace(way.position, way.id) : value;

function areaChanges(rows: (Row & { version?: number })[], way: typeof FORWARD): Change[] {
  return rows.flatMap(({ key, version, record }) => {
    const renamed: Obj = Object.fromEntries(
      Object.entries(record).filter(([name]) => name !== 'origin' && name !== 'handSet'),
    );
    const before = JSON.stringify(renamed);
    for (const field of ['controllingPositionId', 'usingPositionId']) {
      if (field in record) renamed[field] = rename(record[field], way);
    }
    const owners = record['ownerPositionIds'];
    if (Array.isArray(owners)) renamed['ownerPositionIds'] = owners.map((owner) => rename(owner, way));
    if (JSON.stringify(renamed) === before) return [];
    if (version === undefined) throw new Error(`${key}: the SOT gave no version`);
    const body = { op: 'put', key, record: renamed, expect: { version } };
    return [{ domain: 'airspaces', body, says: `area ${key}` }];
  });
}

function frequencyChanges(rows: Row[], way: typeof FORWARD, isBack: boolean): Change[] {
  const stored = new Map(rows.map(({ key, record }) => [key, record['mhz']]));
  const taken: string[] = [];
  const changes = rows.flatMap(({ key, record: { mhz } }): Change[] => {
    if (!way.key.test(key)) return [];
    const to = key.replace(way.key, isBack ? 'LTAA/S$1$2' : 'LTAA/$1$2');
    const says = `frequency ${key} -> ${to} ${String(mhz)}`;
    if (stored.has(to) && stored.get(to) !== mhz)
      taken.push(`${to}: stored already as ${String(stored.get(to))}, ${says}`);
    const put = { domain: 'frequencies', body: { op: 'put', key: to, record: { mhz }, expect: 'absent' }, says };
    const drop = { domain: 'frequencies', body: { op: 'delete', key }, says: `drop ${key}` };
    return stored.has(to) ? [drop] : [put, drop];
  });
  if (taken.length > 0) throw new UsageError([...taken, 'nothing sent'].join('\n'));
  return changes;
}

async function main(argv: readonly string[]): Promise<void> {
  if (argv.some((arg) => arg !== '--go' && arg !== '--back')) throw new UsageError(USAGE);
  const isBack = argv.includes('--back');
  const way = isBack ? BACK : FORWARD;
  const conn = readConnection(process.env);
  const areas = areaChanges(await readRows(conn, 'airspaces'), way);
  const frequencies = frequencyChanges(await readRows(conn, 'frequencies'), way, isBack);
  const changes = [...areas, ...frequencies];
  for (const { says } of changes) console.log(says);
  console.log(`${String(areas.length)} areas, ${String(frequencies.length)} changes to frequencies`);
  if (!argv.includes('--go')) {
    console.log('nothing sent: --go sends it');
    return;
  }
  for (const { domain, body, says } of changes) {
    const sent = await sendChange(conn, domain, 'all', body);
    if (!sent.ok) {
      console.error(`${says}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`sent ${String(changes.length)}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
