// A frequency's key and record checks (DES-SSOT-P05-FREQ §4). The key is <owner>/<service>: the owner an airfield
// ICAO or a hull id, the service ADR 0138's label rule in upper case; no cross-check against airfields. A sender
// sends { mhz } only: setAt, setBy and setAtClock are the SOT's (domain.ts).

import { channelProblem } from './channel.ts';

export type Frequency = { mhz: number };
export type StoredFrequency = { mhz: number; setAt: string; setBy: string | null; setAtClock?: 'WALL' };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const KEY = /^[A-Z0-9-]{2,12}\/[A-Z0-9-]{1,12}$/;

export function validateFrequency(key: string, record: Record<string, unknown>): Checked<Frequency> {
  if (!KEY.test(key)) {
    return {
      ok: false,
      detail: 'key must be <owner>/<service>: owner 2 to 12, service 1 to 12 characters of A-Z, 0-9, -',
    };
  }
  const extra = Object.keys(record).find((name) => name !== 'mhz');
  if (extra !== undefined) return { ok: false, detail: `record has an unknown key ${extra}: a sender sends mhz only` };
  const { mhz } = record;
  if (typeof mhz !== 'number') return { ok: false, detail: 'mhz must be a number' };
  const problem = channelProblem(mhz);
  return problem === null ? { ok: true, value: { mhz } } : { ok: false, detail: problem };
}
