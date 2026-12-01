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
  validate(body: unknown): { ok: true; value: unknown } | { ok: false; detail: string };
  // Writes the domain row(s). It may throw a DomainRefusal (domain-refusal.ts) to refuse the change.
  apply(tx: Db, value: unknown, ctx: ApplyContext): Promise<ApplyOutcome>;
  read(db: Db): Promise<Answer<unknown>>; // the item's current answer
};

export type Domain = { name: string; items: Readonly<Record<string, ItemDef>> };

export type DomainRegistry = { domains: readonly Domain[] };

export function topicOf(domain: string, item: string): string {
  return `${domain}.${item}`;
}
