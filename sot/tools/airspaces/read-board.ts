// The areas the import moves: those on crc-sync's Board snapshot (state/efsp-board.json), then the shipped ones the
// Board was never given. One it was given and no longer holds was deleted on purpose and stays away.

import { readFileSync } from 'node:fs';

export type Obj = Record<string, unknown>;
/** `shipped`: the definition is a record of the SOT's form already (airspaces-shipped.json), not the Board's. */
export type SourceArea = { theater: string; id: string; definition: Obj; shipped: boolean };

const SHIPPED = new URL('../airspaces-shipped.json', import.meta.url);

export function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function areaKey(area: { theater: string; id: string }): string {
  return `${area.theater}/${area.id}`;
}

/** The ship an area moves with, else null. The SOT holds no moving area. */
export function carrierOf(area: SourceArea): string | null {
  const geometry = area.definition['geometry'];
  const centre = isObj(geometry) ? geometry['centre'] : undefined;
  return isObj(centre) && typeof centre['hullId'] === 'string' ? centre['hullId'] : null;
}

function objectsOf(value: unknown): [string, unknown][] {
  return isObj(value) ? Object.entries(value) : [];
}

function boardAreas(byTheater: unknown): SourceArea[] {
  return objectsOf(byTheater).flatMap(([theater, areas]) => {
    if (!Array.isArray(areas)) throw new Error(`the Board's areas of ${theater} are not a list`);
    return areas.map((area: unknown): SourceArea => {
      const definition = isObj(area) ? area['definition'] : undefined;
      if (!isObj(definition) || typeof definition['airspaceId'] !== 'string') {
        throw new Error(`the Board has an area of ${theater} without a definition`);
      }
      return { theater, id: definition['airspaceId'], definition, shipped: false };
    });
  });
}

function shippedAreas(): SourceArea[] {
  const records = JSON.parse(readFileSync(SHIPPED, 'utf8')) as (Obj & { theater: string; airspaceId: string })[];
  return records.map((r) => ({ theater: r.theater, id: r.airspaceId, definition: r, shipped: true }));
}

/** The areas to move, and a note for every shipped one that is added or stays away. */
export function readAreas(boardPath: string): { areas: SourceArea[]; notes: string[] } {
  const board: unknown = JSON.parse(readFileSync(boardPath, 'utf8'));
  const airspaces = isObj(board) ? board['airspaces'] : undefined;
  if (!isObj(airspaces) || !isObj(airspaces['byTheater'])) throw new Error(`${boardPath}: no airspaces.byTheater`);
  const areas = boardAreas(airspaces['byTheater']);
  const seeded = new Map(objectsOf(airspaces['seeded']));
  const held = new Set(areas.map(areaKey));
  const notes: string[] = [];
  for (const area of shippedAreas()) {
    if (held.has(areaKey(area))) continue;
    const given = seeded.get(area.theater);
    if (Array.isArray(given) && given.includes(area.id)) {
      notes.push(`${areaKey(area)}: deleted on the Board, left out`);
    } else {
      notes.push(`${areaKey(area)}: new, from the shipped areas`);
      areas.push(area);
    }
  }
  return { areas, notes };
}
