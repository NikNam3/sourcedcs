// The one-shot import of refdata/ into the SOT (DES-SSOT-P05 §5.3, §6 step 2). On the server, once, after the deploy:
//   docker compose exec sot node tools/import-reference.ts /refdata
// It sends every record as app admin through the HTTP API, so each goes through its domain's rules; it never writes
// the database. The environment is sot-http.ts's.
// It first reads all six items and refuses (exit 2, nothing sent) if any already holds a record. With --resume (after
// an import that stopped part way) an item that holds records is accepted when every stored record deep-equals the
// file's record for that key; any other stored record refuses (exit 2, naming the key, nothing sent). Then it puts the
// records not yet stored, one at a time, item by item in reference-records.ts's order, and stops at the first refusal:
// nothing after it is sent, and it prints the item, the key and the error (exit 1). At the end it prints each item's
// count (exit 0).

import { isDeepStrictEqual } from 'node:util';

import { readConnection, readItem, sendChange, describeRefusal, UsageError, type Connection } from './sot-http.ts';
import { readReferenceRecords, REFERENCE_ITEMS, type ReferenceRecord } from './reference-records.ts';

const USAGE = 'usage: node tools/import-reference.ts [--resume] <refdata-dir>';

/** Thrown when an item holds records the import may not keep: it sends nothing and exits 2. */
class NotEmpty extends Error {}

type Stored = { key: string; record: unknown };

async function readStored(conn: Connection, domain: string, item: string): Promise<Stored[]> {
  const answer = await readItem(conn, domain, item);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${domain}/${item} did not answer OK with a list`);
  }
  return answer['value'] as Stored[];
}

/**
 * The records still to send. Without resume every item must be empty; with it, every stored record must be the file's.
 * Throws NotEmpty, listing every item or key at fault, before anything is sent.
 */
async function recordsToSend(
  conn: Connection,
  records: ReferenceRecord[],
  resume: boolean,
): Promise<ReferenceRecord[]> {
  const faults: string[] = [];
  const toSend: ReferenceRecord[] = [];
  for (const [domain, item] of REFERENCE_ITEMS) {
    const ofItem = records.filter((r) => r.domain === domain && r.item === item);
    const stored = await readStored(conn, domain, item);
    if (!resume) {
      if (stored.length > 0) faults.push(`${domain}.${item} already holds records (${String(stored.length)})`);
      toSend.push(...ofItem);
      continue;
    }
    const inFile = new Map(ofItem.map((r) => [r.key, r.record]));
    for (const { key, record } of stored) {
      if (!inFile.has(key)) faults.push(`${domain}.${item} ${key}: stored, but not in the files`);
      else if (!isDeepStrictEqual(record, inFile.get(key)))
        faults.push(`${domain}.${item} ${key}: stored record differs from the file's`);
    }
    const held = new Set(stored.map((s) => s.key));
    toSend.push(...ofItem.filter((r) => !held.has(r.key)));
  }
  if (faults.length > 0) {
    const why = resume
      ? 'nothing sent: --resume keeps only records equal to the files'
      : 'nothing sent: the import runs only into empty domains (--resume continues a stopped one)';
    throw new NotEmpty([...faults, why].join('\n'));
  }
  return toSend;
}

async function main(args: string[]): Promise<void> {
  const resume = args[0] === '--resume';
  const [dir, ...rest] = resume ? args.slice(1) : args;
  if (dir === undefined || rest.length > 0) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  // Read before anything is sent, so a broken file sends nothing either.
  const records = readReferenceRecords(dir);
  const toSend = await recordsToSend(conn, records, resume);
  for (const { domain, item, key, record } of toSend) {
    const sent = await sendChange(conn, domain, item, { op: 'put', key, record });
    if (!sent.ok) {
      console.error(`${domain}.${item} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  for (const [domain, item] of REFERENCE_ITEMS) {
    const n = records.filter((r) => r.domain === domain && r.item === item).length;
    console.log(`${domain}.${item} ${String(n)}`);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof NotEmpty ? 2 : 1;
}
