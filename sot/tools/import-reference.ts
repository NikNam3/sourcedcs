// The one-shot import of refdata/ into the SOT (DES-SSOT-P05 §5.3, §6 step 2). On the server, once, after the deploy:
//   docker compose exec sot node tools/import-reference.ts /refdata
// It sends every record as app admin through the HTTP API, so each goes through its domain's rules; it never writes
// the database. The environment is sot-http.ts's.
// It first reads all six items and refuses (exit 2, nothing sent) if any already holds a record. Then it puts the
// records in reference-records.ts's order and stops at the first refusal, printing the item, the key and the error
// (exit 1). At the end it prints each item's count (exit 0).

import { readConnection, readItem, sendChange, describeRefusal, UsageError, type Connection } from './sot-http.ts';
import { readReferenceRecords, REFERENCE_ITEMS } from './reference-records.ts';

const USAGE = 'usage: node tools/import-reference.ts <refdata-dir>';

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

async function main(args: string[]): Promise<void> {
  const [dir, ...rest] = args;
  if (dir === undefined || rest.length > 0) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  // Read before anything is sent, so a broken file sends nothing either.
  const records = readReferenceRecords(dir);
  await assertEmpty(conn);
  const counts = new Map(REFERENCE_ITEMS.map(([domain, item]) => [`${domain}.${item}`, 0]));
  for (const { domain, item, key, record } of records) {
    const sent = await sendChange(conn, domain, item, { op: 'put', key, record });
    const topic = `${domain}.${item}`;
    if (!sent.ok) {
      console.error(`${topic} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  for (const [topic, n] of counts) console.log(`${topic} ${String(n)}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError || error instanceof NotEmpty ? 2 : 1;
}
