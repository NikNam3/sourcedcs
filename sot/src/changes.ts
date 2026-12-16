// The change pipeline: one change an app sends to one item. The sender check, the validation and, for an item with
// per-operation senders, the op's sender check (op-senders.ts) come first and write nothing; then one transaction
// takes the topic's next seq, applies the change, records its event and audit row, and trims the topic's events to
// the last EVENTS_KEPT. A domain may refuse inside that transaction by throwing a DomainRefusal: it rolls back and
// the sender gets its 400, 404 or 409, unlogged. A database error propagates to the caller.
// Only after the commit is the change published to the stream hub; a failing publish is logged and the send still
// succeeds (it is committed, and a stream that missed it sees the gap on its next change or reconnect).

import type { Actor } from './auth/actor.ts';
import { canSend } from './auth/senders.ts';
import type { Db } from './db/db.ts';
import { DomainRefusal, type Conflict } from './domain-refusal.ts';
import { opRefusal } from './domains/op-senders.ts';
import { topicOf, type ApplyOutcome, type ItemDef } from './domains/registry.ts';
import { describeError } from './error-log.ts';
import type { Hub } from './stream/hub.ts';

export const EVENTS_KEPT = 1000;

export type ChangeArgs = {
  domain: string;
  item: string;
  def: ItemDef;
  app: string;
  actor: Actor;
  body: unknown;
  hub: Pick<Hub, 'publish'>;
};
export type ChangeResult =
  | { status: 200; seq: number; result?: unknown }
  | { status: 400 | 403 | 404 | 409; error: string; detail?: string; conflict?: Conflict };

export async function submitChange(db: Db, args: ChangeArgs): Promise<ChangeResult> {
  const topic = topicOf(args.domain, args.item);
  if (!canSend(new Map([[topic, args.def.senders]]), topic, args.app)) {
    return { status: 403, error: `app ${args.app} is not a sender of ${topic}` };
  }
  const checked = args.def.validate(args.body);
  if (!checked.ok) return { status: 400, error: 'invalid body', detail: checked.detail };
  const { value } = checked;
  const refused = opRefusal(args.def, topic, args.app, value);
  if (refused !== null) return { status: 403, error: refused };

  try {
    const recorded = await recordChange(db, {
      topic,
      app: args.app,
      actor: args.actor,
      body: value,
      apply: (tx) => args.def.apply(tx, value, { actor: args.actor }),
      hub: args.hub,
    });
    return { status: 200, ...recorded };
  } catch (error) {
    if (!(error instanceof DomainRefusal)) throw error;
    const refusal = { status: error.status, error: error.error };
    return error.conflict === undefined ? refusal : { ...refusal, conflict: error.conflict };
  }
}

export type RecordArgs = {
  topic: string;
  app: string;
  actor: Actor;
  body: unknown;
  apply: (tx: Db) => Promise<ApplyOutcome>;
  hub: Pick<Hub, 'publish'>;
};

// Steps 3 and 4 of the pipeline, with no sender check and no validation: submitChange calls it after both, and the
// SOT calls it directly for its own changes (app sot). A DomainRefusal from apply rolls back and is rethrown.
// The result is only there when apply gave one.
export async function recordChange(db: Db, args: RecordArgs): Promise<{ seq: number; result?: unknown }> {
  const { topic } = args;
  const committed = await db.transaction(async (tx) => {
    // The row lock serialises every change to the topic, so each gets the next seq exactly once.
    await tx.query('insert into sot_core.topics (topic) values ($1) on conflict (topic) do nothing', [topic]);
    const { rows } = await tx.query<{ seq: unknown }>('select seq from sot_core.topics where topic = $1 for update', [
      topic,
    ]);
    const row = rows[0];
    if (row === undefined) throw new Error(`topic ${topic} has no row after its upsert`);
    const newSeq = Number(row.seq) + 1;
    const outcome = await args.apply(tx);
    const payload = outcome.payload ?? null;
    await tx.query('insert into sot_core.events (topic, seq, payload) values ($1, $2, $3::jsonb)', [
      topic,
      newSeq,
      JSON.stringify(payload),
    ]);
    await tx.query('update sot_core.topics set seq = $2 where topic = $1', [topic, newSeq]);
    await tx.query(
      'insert into sot_core.audit (app, actor_sub, actor_name, item, change) values ($1, $2, $3, $4, $5::jsonb)',
      [args.app, args.actor.sub, args.actor.name, topic, JSON.stringify({ body: args.body })],
    );
    await tx.query('delete from sot_core.events where topic = $1 and seq <= $2', [topic, newSeq - EVENTS_KEPT]);
    return { seq: newSeq, payload, result: outcome.result };
  });
  try {
    args.hub.publish(topic, committed.seq, committed.payload);
  } catch (error) {
    console.error(`publishing ${topic} seq ${String(committed.seq)} failed: ${describeError(error)}`);
  }
  return committed.result === undefined ? { seq: committed.seq } : { seq: committed.seq, result: committed.result };
}
