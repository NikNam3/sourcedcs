// The approaches domain (docs/adr/0215): item published, the instrument approach charts as data an aircraft can be flown by,
// one record per chart. Only app admin sends it (record-ops.ts), through tools/import-approaches.ts. A put has no rule
// beyond the record's check, a delete none beyond the 404. The SOT knows no runway, so whether a record leads to one is
// crc-sync's check, against its facility file. The drawn charts are another domain (charts): no rule reads those.

import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { validateApproach } from './validate.ts';

export const APPROACHES_DOMAIN = 'approaches';
export const PUBLISHED_ITEM = 'published';

export function createApproachesDomain(): Domain {
  const published = createRecordItem({
    table: createRecordTable('sot_approaches', 'published'),
    notFound: 'Approach not found',
    exists: 'Approach already exists',
    validateRecord: validateApproach,
  });
  return { name: APPROACHES_DOMAIN, items: { [PUBLISHED_ITEM]: published } };
}
