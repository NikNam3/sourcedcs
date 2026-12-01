// The frequencies domain (DES-SSOT-P05-FREQ §4): item all, the published station frequencies (airfields, ships,
// Center, the SFA pool), keyed <owner>/<service>. Apps crc-sync and admin send it (record-ops.ts). The SOT stamps
// each put: setAt is mission time (in-game Zulu, ADR 0079) from its own sim clock when that is OK, else wall time
// marked setAtClock WALL (ADR 0168); setBy is the change's actor.

import type { Actor } from '../../auth/actor.ts';
import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { type Frequency, type StoredFrequency, validateFrequency } from './validate.ts';

export const FREQUENCIES_DOMAIN = 'frequencies';
export const ALL_ITEM = 'all';

const SENDERS: ReadonlySet<string> = new Set(['crc-sync', 'admin']);

export const frequenciesTable = createRecordTable('sot_frequencies', 'frequencies');

export type FrequenciesDeps = {
  /** The sim clock's Zulu in epoch ms, null when it has no OK answer. */
  zuluNow: () => number | null;
  /** The wall clock, when the sim has no time. */
  now: () => Date;
};

function stampOf({ zuluNow, now }: FrequenciesDeps) {
  return (record: Frequency, { actor }: { actor: Actor }): StoredFrequency => {
    const setBy = actor.name ?? actor.sub;
    const zulu = zuluNow();
    if (zulu !== null) return { mhz: record.mhz, setAt: new Date(zulu).toISOString(), setBy };
    return { mhz: record.mhz, setAt: now().toISOString(), setBy, setAtClock: 'WALL' };
  };
}

export function createFrequenciesDomain(deps: FrequenciesDeps): Domain {
  const all = createRecordItem<Frequency, StoredFrequency>({
    table: frequenciesTable,
    senders: SENDERS,
    notFound: 'Frequency not found',
    exists: 'Frequency already exists',
    validateRecord: validateFrequency,
    stamp: stampOf(deps),
  });
  return { name: FREQUENCIES_DOMAIN, items: { [ALL_ITEM]: all } };
}
