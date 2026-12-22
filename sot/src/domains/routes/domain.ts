// The routes domain (docs/wip/DES-STEREO.md §4): item stereo, the squadron's canned routes, one record per name
// (KEMER1). Only app admin sends it (record-ops.ts); a website editor would add sourcedcs-web as a sender. A put has no
// rule beyond the record's check, a delete none beyond the 404. crc-sync follows it and files a DD1801 from a record.

import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { validateStereoRoute } from './validate.ts';

export const ROUTES_DOMAIN = 'routes';
export const STEREO_ITEM = 'stereo';

export function createRoutesDomain(): Domain {
  const stereo = createRecordItem({
    table: createRecordTable('sot_routes', 'stereo'),
    notFound: 'Stereo route not found',
    exists: 'Stereo route already exists',
    validateRecord: validateStereoRoute,
  });
  return { name: ROUTES_DOMAIN, items: { [STEREO_ITEM]: stereo } };
}
