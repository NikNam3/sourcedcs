// Per-operation senders (ItemDef.ops and opSenders, registry.ts): the start-up check that an item's two lists agree,
// and the send-time check that the app may send the op it sent. An item without them is checked at item level only
// (auth/senders.ts).

import { topicOf, type DomainRegistry, type ItemDef } from './registry.ts';

// Throws, naming the topic and the op, when an item's ops and opSenders disagree, or an op names an app that is no
// sender of the item (it would be refused at item level first) or names no app at all.
export function checkOpSenders(registry: DomainRegistry): void {
  for (const domain of registry.domains) {
    for (const [item, def] of Object.entries(domain.items)) checkItem(topicOf(domain.name, item), def);
  }
}

function checkItem(topic: string, def: ItemDef): void {
  const { ops, opSenders } = def;
  if (ops === undefined && opSenders === undefined) return;
  if (ops === undefined || opSenders === undefined) throw new Error(`${topic}: ops and opSenders come together`);
  for (const op of Object.keys(opSenders)) {
    if (!ops.includes(op)) throw new Error(`${topic}: opSenders names op ${op}, which is not one of its ops`);
  }
  for (const op of ops) {
    const apps = Object.hasOwn(opSenders, op) ? opSenders[op] : undefined;
    if (apps === undefined) throw new Error(`${topic}: op ${op} has no opSenders entry`);
    if (apps.size === 0) throw new Error(`${topic}: op ${op} has no sender`);
    for (const app of apps) {
      if (!def.senders.has(app)) {
        throw new Error(`${topic}: op ${op} names app ${app}, which is not a sender of the item`);
      }
    }
  }
}

// The 403 error for an app that may not send the validated value's op, or null when it may (or the item has no
// opSenders). A validated op opSenders does not list is a bug in the item, which checkOpSenders keeps from starting.
export function opRefusal(def: ItemDef, topic: string, app: string, value: unknown): string | null {
  const { opSenders } = def;
  if (opSenders === undefined) return null;
  const op = typeof value === 'object' && value !== null ? (value as { op?: unknown }).op : undefined;
  const apps = typeof op === 'string' && Object.hasOwn(opSenders, op) ? opSenders[op] : undefined;
  if (apps === undefined)
    throw new Error(`${topic}: validate accepted op ${String(op)}, which opSenders does not list`);
  return apps.has(app) ? null : `app ${app} may not send ${String(op)} to ${topic}`;
}
