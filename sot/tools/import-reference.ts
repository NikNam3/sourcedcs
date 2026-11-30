// The one-shot import of refdata/ into the SOT (DES-SSOT-P05 §5.3, §6 step 2). On the server, once, after the deploy:
//   docker compose exec sot node tools/import-reference.ts /refdata
// It sends every record as app admin through the HTTP API, so each goes through its domain's rules; it never writes
// the database. The environment is sot-http.ts's.
// It first reads all six items and refuses (exit 2, nothing sent) if any already holds a record. Then it puts the
// records item by item in reference-records.ts's order, at most IN_FLIGHT at once within an item, and stops at the
// first refusal: nothing new is sent after it, and it prints the item, the key and the error (exit 1). At the end it
// prints each item's count (exit 0).

import { readConnection, readItem, sendChange, describeRefusal, UsageError, type Connection } from './sot-http.ts';
import { readReferenceRecords, REFERENCE_ITEMS, type ReferenceRecord } from './reference-records.ts';

const USAGE = 'usage: node tools/import-reference.ts <refdata-dir>';
// One item's puts in flight at once. The SOT still applies them one by one (one transaction each).
const IN_FLIGHT = 8;

/** Thrown when an item already holds records: the import sends nothing and exits 2. */
class NotEmpty extends Error {}

async function assertEmpty(conn: Connection): Promise<void> {
  const held: string[] = [];
  for (const [domain, item] of REFERENCE_ITEMS) {
    const answer = await readItem(conn, domain, item);
    if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
      throw new Error(`GET ${domain}/${item} did not answer OK with a list`);
    }
    const n = answer['value'].length;
    if (n > 0) held.push(`${domain}.${item} already holds records (${String(n)})`);
  }
  if (held.length > 0) {
    throw new NotEmpty([...held, 'nothing sent: the import runs only into empty domains'].join('\n'));
  }
}

/** The first refusal, as the line to print. */
type Refused = { line: string };

/**
 * Puts one item's records, at most IN_FLIGHT at once. After a refusal no new record is sent; the ones already in flight
 * finish. Returns the first refusal, or null when every record went in.
 */
async function sendItem(conn: Connection, records: ReferenceRecord[]): Promise<Refused | null> {
  // One object the workers share: a plain `let` would read as never changed inside the loop.
  const run: { next: number; refused: Refused | null } = { next: 0, refused: null };
  async function worker(): Promise<void> {
    while (run.refused === null && run.next < records.length) {
      const { domain, item, key, record } = records[run.next++] as ReferenceRecord;
      const sent = await sendChange(conn, domain, item, { op: 'put', key, record });
      if (!sent.ok) run.refused ??= { line: `${domain}.${item} ${key}: ${describeRefusal(sent)}` };
    }
  }
  await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, records.length) }, worker));
  return run.refused;
}

async function main(args: string[]): Promise<void> {
  const [dir, ...rest] = args;
  if (dir === undefined || rest.length > 0) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  // Read before anything is sent, so a broken file sends nothing either.
  const records = readReferenceRecords(dir);
  await assertEmpty(conn);
  const counts: string[] = [];
  for (const [domain, item] of REFERENCE_ITEMS) {
    const ofItem = records.filter((r) => r.domain === domain && r.item === item);
    const refused = await sendItem(conn, ofItem);
    if (refused !== null) {
      console.error(refused.line);
      process.exitCode = 1;
      return;
    }
    counts.push(`${domain}.${item} ${String(ofItem.length)}`);
  }
  for (const line of counts) console.log(line);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof NotEmpty ? 2 : 1;
}
