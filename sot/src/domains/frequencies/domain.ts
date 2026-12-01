// The frequencies domain (DES-SSOT-P05-FREQ §4): item all, the published station frequencies (airfields, ships,
// Center, the SFA pool), keyed <owner>/<service>. Apps crc-sync and admin send it (record-ops.ts). The SOT stamps
// each put: setAt is always the wall clock, never the sim's (a published frequency outlives every mission, like a plan
// or a booking); setBy is the change's actor.

import type { Actor } from '../../auth/actor.ts';
import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { type Frequency, type StoredFrequency, validateFrequency } from './validate.ts';

export const FREQUENCIES_DOMAIN = 'frequencies';
export const ALL_ITEM = 'all';

const SENDERS: ReadonlySet<string> = new Set(['crc-sync', 'admin']);

export const frequenciesTable = createRecordTable('sot_frequencies', 'frequencies');

export type FrequenciesDeps = {
  /** The wall clock: every setAt is stamped from it. */
  now: () => Date;
};

function stampOf({ now }: FrequenciesDeps) {
  return (record: Frequency, { actor }: { actor: Actor }): StoredFrequency => ({
    mhz: record.mhz,
    setAt: now().toISOString(),
    setBy: actor.name ?? actor.sub,
  });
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
