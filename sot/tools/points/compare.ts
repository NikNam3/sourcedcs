// What a cycle's file changes in the published points the SOT holds (docs/adr/0193). Pure. Only the records of the file's
// own source are compared: a name another source holds stays with it. A record that differs in its cycle alone is
// unchanged, so `cycle` says when a point last changed. Every list is in name order.

import { projectionAt } from '../../src/domains/airspaces/plane.ts';
import type { PublishedPoint } from '../../src/domains/points/validate.ts';

/** A read AIP document, each point as the record the SOT would store. */
export type PointsFile = { source: string; cycle: string; points: ReadonlyMap<string, PublishedPoint> };
export type StoredPoint = { key: string; record: PublishedPoint };

type Put = { key: string; record: PublishedPoint };
type Changed = Put & { fields: string[] };
export type Difference = {
  added: Put[];
  moved: (Changed & { nm: number })[];
  changed: Changed[];
  removed: string[];
  heldElsewhere: { key: string; source: string }[];
};

const FIELDS = ['boundary', 'navaid', 'entry', 'exit'] as const;

const byName = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : 1);

function distanceNm(from: PublishedPoint, to: PublishedPoint): number {
  const { x, y } = projectionAt([from.lat, from.lon]).to([to.lat, to.lon]);
  return Math.hypot(x, y);
}

/** The fields but the place that differ, in words: `entry null -> ODD`. */
function fieldsOf(from: PublishedPoint, to: PublishedPoint): string[] {
  // A point stored before there were navaids has no such field: null.
  const of = (point: PublishedPoint, name: (typeof FIELDS)[number]): unknown => point[name] ?? null;
  return FIELDS.filter((name) => of(from, name) !== of(to, name)).map(
    (name) => `${name} ${String(of(from, name))} -> ${String(of(to, name))}`,
  );
}

export function compare(file: PointsFile, stored: readonly StoredPoint[]): Difference {
  const held = new Map(stored.map(({ key, record }) => [key, record]));
  const difference: Difference = { added: [], moved: [], changed: [], removed: [], heldElsewhere: [] };
  for (const [key, record] of file.points) {
    const old = held.get(key);
    if (old === undefined) difference.added.push({ key, record });
    else if (old.source !== file.source) difference.heldElsewhere.push({ key, source: old.source });
    else {
      const fields = fieldsOf(old, record);
      const isMoved = old.lat !== record.lat || old.lon !== record.lon;
      if (isMoved) difference.moved.push({ key, record, fields, nm: distanceNm(old, record) });
      else if (fields.length > 0) difference.changed.push({ key, record, fields });
    }
  }
  for (const { key, record } of stored) {
    if (record.source === file.source && !file.points.has(key)) difference.removed.push(key);
  }
  for (const list of [difference.added, difference.moved, difference.changed, difference.heldElsewhere]) {
    list.sort(byName);
  }
  difference.removed.sort();
  return difference;
}
