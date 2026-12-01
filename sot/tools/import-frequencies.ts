// The one-shot import of prod's station frequencies into frequencies.all (DES-SSOT-P05-FREQ §7). On the server, once,
// from copies of crc-sync's two state files and the shipped Incirlik facility file:
//   docker compose exec sot node tools/import-frequencies.ts --efsp <efsp-frequencies.json> --apt <apt-config.json>
//     --facility <efsp-facility-incirlik.json> [--resume]
// It maps every row through PROD_ROWS and the SFA and ATIS rules below, and sends each record { mhz } as app admin
// through the HTTP API (expect 'absent'), so the domain's rules check it and the SOT stamps it. The environment is
// sot-http.ts's.
// Before anything is sent: a row the mapping does not name, or a value that is not a number, stops the tool (exit 2,
// naming every one). Without --resume the item must be empty (exit 2 otherwise). With --resume a stored record is kept
// when its mhz is the files' for that key; any other stored record refuses (exit 2, naming the key). Then it puts the
// records not yet stored, one at a time, and stops at the first refusal (exit 1, naming the key). At the end it prints
// the count (exit 0).

import { readFileSync } from 'node:fs';

import { describeRefusal, readConnection, readItem, sendChange, UsageError, type Connection } from './sot-http.ts';

const USAGE =
  'usage: node tools/import-frequencies.ts [--resume] --efsp <file> --apt <file> --facility <incirlik facility file>';

const DOMAIN = 'frequencies';
const ITEM = 'all';

/** Prod's Position rows, `<facility>/<Position>/<label>`, to their keys. CENTER's `LTFA` is a typo (human, §8). */
const PROD_ROWS: Readonly<Record<string, string>> = {
  'INCIRLIK/GC/GND': 'LTAG/GND',
  'INCIRLIK/LC/TWR': 'LTAG/TWR',
  'INCIRLIK/AP/RAPCON': 'LTAG/RAPCON',
  'INCIRLIK/PAR/PAR': 'LTAG/PAR',
  'INCIRLIK/CD/CD': 'LTAG/CD',
  'INCIRLIK/OPS/OPS': 'LTAG/OPS',
  'CENTER/CTR/LTFA': 'LTAA/CTR',
  'CARRIER/CV_MARSHAL/MRSHL': 'CVN-72/MRSHL',
  'CARRIER/CV_PRIFLY/PFLY': 'CVN-72/PFLY',
  'CARRIER/CV_APP1/APP1': 'CVN-72/APP1',
  'CARRIER/CV_APP2/APP2': 'CVN-72/APP2',
  'CARRIER/CV_DEP/DEP': 'CVN-72/DEP',
};

/** The owner of a Facility's SFA pool: Rack `freq-<n>` is `<owner>/SFA-<n>`. */
const SFA_OWNERS: Readonly<Record<string, string>> = { INCIRLIK: 'LTAG' };
const RACK_ID = /^freq-([1-9][0-9]*)$/;

/** apt-config's fields, per ICAO: a frequency string, '' for none. */
const ATIS_FIELDS: readonly (readonly [string, string])[] = [
  ['freq', 'ATIS'],
  ['vhfFreq', 'ATIS-VHF'],
];
const MHZ_TEXT = /^[0-9]+(\.[0-9]+)?$/;

/** Thrown when nothing may be sent (the files or the stored records): exit 2. */
class Refused extends Error {}

type Entry = { key: string; mhz: number };
type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(path: string): Obj {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObj(parsed)) throw new Refused(`${path}: not a JSON object`);
  return parsed;
}

/** Collects the records and every fault, so one run names them all. */
class Collector {
  readonly entries: Entry[] = [];
  readonly faults: string[] = [];

  add(where: string, key: string, mhz: unknown): void {
    if (typeof mhz !== 'number') this.faults.push(`${where}: mhz is not a number`);
    else if (this.entries.some((e) => e.key === key)) this.faults.push(`${where}: ${key} is given twice`);
    else this.entries.push({ key, mhz });
  }

  /** `{ <id>: <object> }`, faulting anything that is not an object. */
  objects(where: string, value: unknown): [string, Obj][] {
    if (value === undefined) return [];
    if (!isObj(value)) {
      this.faults.push(`${where}: not an object`);
      return [];
    }
    return Object.entries(value).flatMap(([id, inner]): [string, Obj][] => {
      if (isObj(inner)) return [[id, inner]];
      this.faults.push(`${where} ${id}: not an object`);
      return [];
    });
  }
}

function positionRows(c: Collector, facilityId: string, positions: unknown): void {
  for (const [positionId, labels] of c.objects(`${facilityId} positions`, positions)) {
    for (const [label, entry] of c.objects(`${facilityId}/${positionId}`, labels)) {
      const row = `${facilityId}/${positionId}/${label}`;
      const key = PROD_ROWS[row];
      if (key === undefined) c.faults.push(`${row}: not in the mapping`);
      else c.add(row, key, entry['mhz']);
    }
  }
}

function sfaKey(owner: string, rackId: string): string | null {
  const n = RACK_ID.exec(rackId)?.[1];
  return n === undefined ? null : `${owner}/SFA-${n}`;
}

/** The facility file's pool, each Rack's value the state file's override, else the shipped mhz; then added Racks. */
function sfaRows(c: Collector, facility: Obj, efspFacilities: Obj): void {
  const facilityId = facility['facility'];
  const pool = isObj(facility['singleFrequencyApproach']) ? facility['singleFrequencyApproach']['pool'] : undefined;
  if (typeof facilityId !== 'string' || !Array.isArray(pool)) {
    c.faults.push('facility file: no facility id or singleFrequencyApproach.pool');
    return;
  }
  const owner = SFA_OWNERS[facilityId];
  if (owner === undefined) {
    c.faults.push(`facility file ${facilityId}: no SFA owner in the mapping`);
    return;
  }
  const state = isObj(efspFacilities[facilityId]) ? efspFacilities[facilityId] : {};
  const overrides = Object.fromEntries(c.objects(`${facilityId} sfa`, state['sfa']));
  const added = isObj(state['added']) ? c.objects(`${facilityId} added sfa`, state['added']['sfa']) : [];
  const shipped = new Set<string>();
  for (const rack of pool) {
    const rackId = isObj(rack) && typeof rack['rackId'] === 'string' ? rack['rackId'] : String(rack);
    const key = isObj(rack) ? sfaKey(owner, rackId) : null;
    if (key === null || !isObj(rack)) {
      c.faults.push(`facility file ${facilityId} SFA ${rackId}: not in the mapping`);
      continue;
    }
    shipped.add(rackId);
    c.add(`${facilityId} SFA ${rackId}`, key, (overrides[rackId] ?? rack)['mhz']);
  }
  for (const rackId of Object.keys(overrides)) {
    if (!shipped.has(rackId)) c.faults.push(`${facilityId} SFA ${rackId}: not in the mapping`);
  }
  for (const [rackId, entry] of added) {
    const key = shipped.has(rackId) ? null : sfaKey(owner, rackId);
    if (key === null) c.faults.push(`${facilityId} added SFA ${rackId}: not in the mapping`);
    else c.add(`${facilityId} added SFA ${rackId}`, key, entry['mhz']);
  }
}

function efspRows(c: Collector, efsp: Obj, facility: Obj): void {
  for (const name of Object.keys(efsp)) {
    if (name !== 'facilities' && name !== 'persistedWallAt') c.faults.push(`efsp file ${name}: not in the mapping`);
  }
  const facilities = isObj(efsp['facilities']) ? efsp['facilities'] : {};
  const sfaFacility = facility['facility'];
  for (const [facilityId, f] of c.objects('efsp facilities', efsp['facilities'])) {
    for (const name of Object.keys(f)) {
      if (name !== 'positions' && name !== 'added' && name !== 'sfa')
        c.faults.push(`${facilityId} ${name}: not in the mapping`);
    }
    positionRows(c, facilityId, f['positions']);
    const added = isObj(f['added']) ? f['added'] : {};
    for (const name of Object.keys(added)) {
      if (name !== 'positions' && name !== 'sfa') c.faults.push(`${facilityId} added ${name}: not in the mapping`);
    }
    positionRows(c, facilityId, added['positions']);
    if (facilityId !== sfaFacility && (f['sfa'] !== undefined || added['sfa'] !== undefined)) {
      c.faults.push(`${facilityId} SFA: not in the mapping (the facility file is ${String(sfaFacility)})`);
    }
  }
  sfaRows(c, facility, facilities);
}

function aptRows(c: Collector, apt: Obj): void {
  for (const [icao, config] of c.objects('apt-config', apt)) {
    for (const [field, service] of ATIS_FIELDS) {
      const text = config[field];
      if (text === undefined || text === '') continue;
      const where = `apt-config ${icao}.${field}`;
      if (typeof text !== 'string' || !MHZ_TEXT.test(text)) c.faults.push(`${where}: not a frequency`);
      else c.add(where, `${icao}/${service}`, Number(text));
    }
  }
}

/** Every record the files give, or Refused naming every row the mapping does not take. */
function frequencyRecords(efsp: Obj, apt: Obj, facility: Obj): Entry[] {
  const c = new Collector();
  efspRows(c, efsp, facility);
  aptRows(c, apt);
  if (c.faults.length > 0) throw new Refused([...c.faults, 'nothing sent: fix the mapping or the files'].join('\n'));
  return c.entries;
}

async function recordsToSend(conn: Connection, entries: Entry[], resume: boolean): Promise<Entry[]> {
  const answer = await readItem(conn, DOMAIN, ITEM);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${DOMAIN}/${ITEM} did not answer OK with a list`);
  }
  const stored = answer['value'] as { key: string; record: Obj }[];
  if (!resume) {
    if (stored.length === 0) return entries;
    throw new Refused(
      `${DOMAIN}.${ITEM} already holds records (${String(stored.length)})\n` +
        'nothing sent: the import runs only into an empty item (--resume continues a stopped one)',
    );
  }
  const inFiles = new Map(entries.map((e) => [e.key, e.mhz]));
  const faults: string[] = [];
  for (const { key, record } of stored) {
    const mhz = inFiles.get(key);
    if (mhz === undefined) faults.push(`${DOMAIN}.${ITEM} ${key}: stored, but not in the files`);
    else if (record['mhz'] !== mhz)
      faults.push(`${DOMAIN}.${ITEM} ${key}: stored ${String(record['mhz'])}, the files give ${String(mhz)}`);
  }
  if (faults.length > 0) {
    throw new Refused([...faults, 'nothing sent: --resume keeps only records equal to the files'].join('\n'));
  }
  const held = new Set(stored.map((s) => s.key));
  return entries.filter((e) => !held.has(e.key));
}

function parseArgs(args: string[]): { resume: boolean; efsp: string; apt: string; facility: string } {
  const paths: Record<string, string> = {};
  let resume = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = args[i + 1];
    if (arg === '--resume') resume = true;
    else if ((arg === '--efsp' || arg === '--apt' || arg === '--facility') && value !== undefined && !(arg in paths)) {
      paths[arg] = value;
      i++;
    } else throw new UsageError(USAGE);
  }
  const { '--efsp': efsp, '--apt': apt, '--facility': facility } = paths;
  if (efsp === undefined || apt === undefined || facility === undefined) throw new UsageError(USAGE);
  return { resume, efsp, apt, facility };
}

async function main(args: string[]): Promise<void> {
  const { resume, efsp, apt, facility } = parseArgs(args);
  const conn = readConnection(process.env);
  // Read and map before anything is sent, so a broken or unmapped file sends nothing.
  const entries = frequencyRecords(readJson(efsp), readJson(apt), readJson(facility));
  for (const { key, mhz } of await recordsToSend(conn, entries, resume)) {
    const sent = await sendChange(conn, DOMAIN, ITEM, { op: 'put', key, record: { mhz }, expect: 'absent' });
    if (!sent.ok) {
      console.error(`${DOMAIN}.${ITEM} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`${DOMAIN}.${ITEM} ${String(entries.length)}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof Refused ? 2 : 1;
}
