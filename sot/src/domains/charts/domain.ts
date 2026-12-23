// The charts domain (docs/adr/0202): item all, what a map draws and nobody works with: the published airspace no Position
// owns, the airways, an airfield's traced surface. Only app admin sends it, through tools/import-charts.ts. No rule reads a
// chart: what decides anything (a sector, an area that becomes hot) is an airspace, and a chart may not name one (the tool
// checks). crc-sync follows it and hands it to the clients.

import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { validateChart } from './validate.ts';

export const CHARTS_DOMAIN = 'charts';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // a country's airways, or an airfield traced to the metre

export function createChartsDomain(): Domain {
  const all = createRecordItem({
    table: createRecordTable('sot_charts', 'charts'),
    notFound: 'Chart not found',
    exists: 'Chart already exists',
    validateRecord: validateChart,
  });
  return { name: CHARTS_DOMAIN, items: { all: { ...all, maxBodyBytes: MAX_BODY_BYTES } } };
}
