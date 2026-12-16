// The airspaces domain (DES-SSOT-P05-AIRSPACE §5.1, ADR 0182): item all, one versioned record per airspace definition,
// keyed by <theater>/<airspaceId>. The website and app admin send it; crc-sync only reads it (H300). Whether an area is
// hot is not here: that is its running booking (domains/bookings).

import { createRecordItem } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { airspaceRules } from './rules.ts';
import { airspacesTable } from './table.ts';
import { validateAirspace, type Airspace, type StoredAirspace } from './validate.ts';

export const AIRSPACES_DOMAIN = 'airspaces';
export const ALL_ITEM = 'all';

const SENDERS: ReadonlySet<string> = new Set(['sourcedcs-web', 'admin']);

export function createAirspacesDomain({ now }: { now: () => Date }): Domain {
  const all = createRecordItem<Airspace, StoredAirspace>({
    table: airspacesTable,
    senders: SENDERS,
    notFound: 'Airspace not found',
    exists: 'Airspace already exists',
    validateRecord: validateAirspace,
    rules: (tx, op) => airspaceRules(tx, op, now()),
    // An import from openAIP will fill both; until then a person made every record.
    stamp: (record) => ({ ...record, origin: { from: 'HAND', id: null }, handSet: [] }),
  });
  return { name: AIRSPACES_DOMAIN, items: { [ALL_ITEM]: all } };
}
