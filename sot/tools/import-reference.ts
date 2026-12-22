// The one-shot import of refdata/ into the SOT (DES-SSOT-P05 §5.3, §6 step 2). On the server, once, after the deploy:
//   docker compose exec sot node tools/import-reference.ts /refdata
// It sends every record as app admin through the HTTP API, so each goes through its domain's rules; it never writes
// the database. The environment is sot-http.ts's.
// It first reads all six items and refuses if any already holds a record; --resume and the stop at the first refusal are
// record-import.ts's. Items go in reference-records.ts's order. At the end it prints each item's count (exit 0).

import { NotEmpty, recordsToSend, sendAll } from './record-import.ts';
import { readConnection, UsageError } from './sot-http.ts';
import { readReferenceRecords, REFERENCE_ITEMS } from './reference-records.ts';

const USAGE = 'usage: node tools/import-reference.ts [--resume] <refdata-dir>';

async function main(args: string[]): Promise<void> {
  const resume = args[0] === '--resume';
  const [dir, ...rest] = resume ? args.slice(1) : args;
  if (dir === undefined || rest.length > 0) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  // Read before anything is sent, so a broken file sends nothing either.
  const records = readReferenceRecords(dir);
  const toSend = await recordsToSend(conn, records, REFERENCE_ITEMS, resume);
  if (!(await sendAll(conn, toSend))) return;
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
