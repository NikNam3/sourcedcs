// What the record imports share (import-reference.ts from refdata/, import-cloud-presets.ts from DCS's presets): the
// records still to send, and sending them one at a time. Records go in through the HTTP API as app admin, so each goes
// through its domain's rules; nothing writes the database.
// An import runs into empty items: any stored record refuses before anything is sent (NotEmpty, exit 2). With resume
// (after an import that stopped part way) an item that holds records is accepted when every stored record deep-equals
// the file's for that key; any other stored record refuses, naming the key. Sending stops at the first refusal of the
// SOT: nothing after it is sent, and the item, the key and the error are printed (exit 1).

import { isDeepStrictEqual } from 'node:util';

import { describeRefusal, readItem, sendChange, type Connection } from './sot-http.ts';

export type ItemRecord = { domain: string; item: string; key: string; record: Record<string, unknown> };

/** Thrown when an item holds records the import may not keep: it sends nothing and exits 2. */
export class NotEmpty extends Error {}

type Stored = { key: string; record: unknown };

async function readStored(conn: Connection, domain: string, item: string): Promise<Stored[]> {
  const answer = await readItem(conn, domain, item);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${domain}/${item} did not answer OK with a list`);
  }
  return answer['value'] as Stored[];
}

/**
 * The records still to send, item by item in `items`' order. Throws NotEmpty, listing every item or key at fault,
 * before anything is sent.
 */
export async function recordsToSend(
  conn: Connection,
  records: readonly ItemRecord[],
  items: readonly (readonly [string, string])[],
  resume: boolean,
): Promise<ItemRecord[]> {
  const faults: string[] = [];
  const toSend: ItemRecord[] = [];
  for (const [domain, item] of items) {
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

/** Puts each record in order; false (with the refusal printed and exit code 1) at the first the SOT refuses. */
export async function sendAll(conn: Connection, toSend: readonly ItemRecord[]): Promise<boolean> {
  for (const { domain, item, key, record } of toSend) {
    const sent = await sendChange(conn, domain, item, { op: 'put', key, record });
    if (!sent.ok) {
      console.error(`${domain}.${item} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return false;
    }
  }
  return true;
}
