// The points domain (docs/adr/0192): item published, the waypoints of the real AIRAC cycle, one record per name. Only app
// admin sends it (record-ops.ts), through tools/import-points.ts. A put has no rule beyond the record's check, a delete
// none beyond the 404. crc-sync follows it and lets routes use the names.

import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { validatePublishedPoint } from './validate.ts';

export const POINTS_DOMAIN = 'points';
export const PUBLISHED_ITEM = 'published';

export function createPointsDomain(): Domain {
  const published = createRecordItem({
    table: createRecordTable('sot_points', 'published'),
    notFound: 'Published point not found',
    exists: 'Published point already exists',
    validateRecord: validatePublishedPoint,
  });
  return { name: POINTS_DOMAIN, items: { [PUBLISHED_ITEM]: published } };
}
