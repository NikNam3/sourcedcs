// The airfields domain (DES-SSOT-P05 §5.1): item all, one record per DCS airfield, keyed by <theater>/<dcsId>.
// Only app admin sends it (record-ops.ts). Its cross-record rules are in rules.ts.

import { createRecordItem } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { airfieldRules } from './rules.ts';
import { airfieldsTable } from './table.ts';
import { validateAirfield } from './validate.ts';

export const AIRFIELDS_DOMAIN = 'airfields';
export const ALL_ITEM = 'all';

export function createAirfieldsDomain(): Domain {
  const all = createRecordItem({
    table: airfieldsTable,
    notFound: 'Airfield not found',
    exists: 'Airfield already exists',
    validateRecord: validateAirfield,
    rules: airfieldRules,
  });
  return { name: AIRFIELDS_DOMAIN, items: { [ALL_ITEM]: all } };
}
