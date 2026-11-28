// The domain registry: every domain the SOT serves and, per item, who may send it, how a change is checked and
// written, and how the item is read. One topic per item, named <domain>.<item>.

import type { Answer } from '../answer.ts';
import type { Db } from '../db/db.ts';

export type ItemDef = {
  senders: ReadonlySet<string>; // app ids allowed to send changes
  validate(body: unknown): { ok: true; value: unknown } | { ok: false; detail: string };
  apply(tx: Db, value: unknown): Promise<unknown>; // writes the domain row(s), returns the event payload
  read(db: Db): Promise<Answer<unknown>>; // the item's current answer
};

export type Domain = { name: string; items: Readonly<Record<string, ItemDef>> };

export type DomainRegistry = { domains: readonly Domain[] };

export function topicOf(domain: string, item: string): string {
  return `${domain}.${item}`;
}
