// A DD1801 plan's status (DES-STATE-MODEL §5.2 plan, §5.9; H211): the SOT files a plan `submitted`, and crc-sync,
// the only sender of the status op, moves it on. ACTIVE on the first IFR clearance, CLOSED on landing at a towered
// field, CANCELLED when the pilot's cancel is received (AIM 5-1-15), PURGED when it was never activated (AIM 5-1-13).
// Only a submitted or active plan holds its callsign (migration 0002).

export const PLAN_OPS = ['file', 'amend', 'delete', 'status'] as const;

export type SentStatus = 'active' | 'closed' | 'cancelled' | 'purged';

// The statuses a status op may send, and the one each may follow.
const FOLLOWS: Readonly<Record<SentStatus, string>> = {
  active: 'submitted',
  purged: 'submitted',
  closed: 'active',
  cancelled: 'active',
};

export const SENT_STATUSES = Object.keys(FOLLOWS) as readonly SentStatus[];

export function isSentStatus(value: unknown): value is SentStatus {
  return typeof value === 'string' && Object.hasOwn(FOLLOWS, value);
}

export function canFollow(next: SentStatus, current: string): boolean {
  return FOLLOWS[next] === current;
}
