// Who may write an item: each item names the set of app ids that are its senders (DES-SSOT §4).

export type Senders = ReadonlyMap<string /* item */, ReadonlySet<string /* app id */>>;

export function canSend(senders: Senders, item: string, app: string): boolean {
  return senders.get(item)?.has(app) === true;
}
