// The theaters domain (DES-SSOT-P05 §5.1): item all, the fixed facts of each DCS theater, keyed by the name
// GetTheatre returns. Only app admin sends it (record-ops.ts). The SOT's own sim clock reads the UTC offsets from
// it (offsets.ts).

import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { validateTheater } from './validate.ts';

export const THEATERS_DOMAIN = 'theaters';
export const ALL_ITEM = 'all';

export const theatersTable = createRecordTable('sot_theaters', 'theaters');

// The cross-record rules, run in the change transaction with (tx, op). None yet: the airfields domain adds that a
// theater an airfield names cannot be deleted.
function theaterRules(): Promise<void> {
  return Promise.resolve();
}

export function createTheatersDomain(): Domain {
  const all = createRecordItem({
    table: theatersTable,
    notFound: 'Theater not found',
    validateRecord: validateTheater,
    rules: theaterRules,
  });
  return { name: THEATERS_DOMAIN, items: { [ALL_ITEM]: all } };
}
