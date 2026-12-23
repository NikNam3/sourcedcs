// The weather domain (V26-PLAN-4A step 2, ADR 0188): item cloud-presets, one record per DCS cloud preset, keyed by
// the preset's name. Only app admin sends it (record-ops.ts). The sim's weather (sim.weather) reads it to turn a
// mission's `clouds.preset` into layers; a preset with no record leaves the sky unknown, never guessed. The other items
// are the dynamic weather's documents (documents.ts).

import type { Db } from '../../db/db.ts';
import { createRecordItem, createRecordTable } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { createDocuments } from './documents.ts';
import { type CloudPreset, validatePreset } from './validate.ts';

export const WEATHER_DOMAIN = 'weather';
export const PRESETS_ITEM = 'cloud-presets';

export const presetsTable = createRecordTable('sot_weather', 'cloud_presets');

/** Every preset record, by name. */
export async function readPresets(db: Db): Promise<ReadonlyMap<string, CloudPreset>> {
  const rows = await presetsTable.all(db);
  return new Map(rows.map((row) => [row.key, row.record as CloudPreset]));
}

export function createWeatherDomain({ now = () => new Date() }: { now?: () => Date } = {}): Domain {
  const presets = createRecordItem({
    table: presetsTable,
    notFound: 'Cloud preset not found',
    exists: 'Cloud preset already exists',
    validateRecord: validatePreset,
  });
  return { name: WEATHER_DOMAIN, items: { [PRESETS_ITEM]: presets, ...createDocuments({ now, readPresets }) } };
}
