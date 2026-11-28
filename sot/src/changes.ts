// The change pipeline: one change an app sends to one item. The sender check and the validation come first and
// write nothing; then one transaction takes the topic's next seq, applies the change, records its event and
// audit row, and trims the topic's events to the last EVENTS_KEPT. A database error propagates to the caller.

import type { Actor } from './auth/actor.ts';
import { canSend } from './auth/senders.ts';
import type { Db } from './db/db.ts';
import { topicOf, type ItemDef } from './domains/registry.ts';

export const EVENTS_KEPT = 1000;

export type ChangeArgs = { domain: string; item: string; def: ItemDef; app: string; actor: Actor; body: unknown };
export type ChangeResult = { status: 200; seq: number } | { status: 400 | 403; error: string; detail?: string };

export async function submitChange(db: Db, args: ChangeArgs): Promise<ChangeResult> {
  const topic = topicOf(args.domain, args.item);
  if (!canSend(new Map([[topic, args.def.senders]]), topic, args.app)) {
    return { status: 403, error: `app ${args.app} is not a sender of ${topic}` };
  }
  const checked = args.def.validate(args.body);
  if (!checked.ok) return { status: 400, error: 'invalid body', detail: checked.detail };
  const { value } = checked;

  const seq = await db.transaction(async (tx) => {
    // The row lock serialises every change to the topic, so each gets the next seq exactly once.
    await tx.query('insert into sot_core.topics (topic) values ($1) on conflict (topic) do nothing', [topic]);
    const { rows } = await tx.query<{ seq: unknown }>('select seq from sot_core.topics where topic = $1 for update', [
      topic,
    ]);
    const row = rows[0];
    if (row === undefined) throw new Error(`topic ${topic} has no row after its upsert`);
    const newSeq = Number(row.seq) + 1;
    const payload = await args.def.apply(tx, value);
    await tx.query('insert into sot_core.events (topic, seq, payload) values ($1, $2, $3::jsonb)', [
      topic,
      newSeq,
      JSON.stringify(payload ?? null),
    ]);
    await tx.query('update sot_core.topics set seq = $2 where topic = $1', [topic, newSeq]);
    await tx.query(
      'insert into sot_core.audit (app, actor_sub, actor_name, item, change) values ($1, $2, $3, $4, $5::jsonb)',
      [args.app, args.actor.sub, args.actor.name, topic, JSON.stringify({ body: value })],
    );
    await tx.query('delete from sot_core.events where topic = $1 and seq <= $2', [topic, newSeq - EVENTS_KEPT]);
    return newSeq;
  });
  return { status: 200, seq };
}
