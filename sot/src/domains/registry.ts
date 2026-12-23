// The domain registry: every domain the SOT serves and, per item, who may send it, how a change is checked and
// written, and how the item is read. One topic per item, named <domain>.<item>.

import type { Answer } from '../answer.ts';
import type { Actor } from '../auth/actor.ts';
import type { Db } from '../db/db.ts';

// What an apply hands back: the event's payload and, optionally, a result for the sender only (a new record's id).
export type ApplyOutcome = { payload: unknown; result?: unknown };

// What an apply knows of the change besides its value: who sent it (a domain may stamp it on the record).
export type ApplyContext = { actor: Actor };

export type ItemDef = {
  senders: ReadonlySet<string>; // app ids allowed to send changes
  // Per-operation senders, optional and always together: `ops` names every op the item's validate accepts (the
  // validated value's `op`), `opSenders` the apps of `senders` that may send each one. A send of an op by an app
  // outside its set is refused 403 after validate (changes.ts); start-up refuses an item whose two lists disagree
  // (op-senders.ts, checked in served.ts).
  ops?: readonly string[];
  opSenders?: Readonly<Record<string, ReadonlySet<string>>>;
  validate(body: unknown): { ok: true; value: unknown } | { ok: false; detail: string };
  // Writes the domain row(s). It may throw a DomainRefusal (domain-refusal.ts) to refuse the change.
  apply(tx: Db, value: unknown, ctx: ApplyContext): Promise<ApplyOutcome>;
  read(db: Db): Promise<Answer<unknown>>; // the item's current answer
  maxBodyBytes?: number; // the largest change it takes; express's 100 KB unless it says otherwise (routes/domains.ts)
};

export type Domain = { name: string; items: Readonly<Record<string, ItemDef>> };

export type DomainRegistry = { domains: readonly Domain[] };

export function topicOf(domain: string, item: string): string {
  return `${domain}.${item}`;
}
