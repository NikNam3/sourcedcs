// An airspace record's checks (DES-SSOT-P05-AIRSPACE §5.1): the common fields, then the ones of its kind. The record is
// rebuilt from the checked fields, so a missing optional one is stored as null and an unknown one is refused.

import { AREA_FIELDS, areaFields, BOOKABLE_TYPES, type AreaFields } from './area.ts';
import { FieldError, isCode, oneOf, onlyFields, positionId, text } from './fields.ts';
import { JURISDICTION_FIELDS, jurisdictionFields, type JurisdictionFields } from './jurisdiction.ts';
import { ROUTE_FIELDS, routeFields, type RouteFields } from './route.ts';

export type { AreaType } from './area.ts';
export type { Circle, Geometry, Polygon } from './geometry.ts';
export type { Leg } from './route.ts';

export type Common = {
  theater: string;
  airspaceId: string;
  name: string;
  controllingPositionId: string | null;
  sourceText: string | null;
};
export type Area = Common & AreaFields;
export type Route = Common & RouteFields;
export type Jurisdiction = Common & JurisdictionFields;
export type Airspace = Area | Route | Jurisdiction;

/** Who made the record, and which fields a person set by hand over an import. */
export type Origin = { from: 'HAND' | 'OPENAIP'; id: string | null };
export type StoredAirspace = Airspace & { origin: Origin; handSet: string[] };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const KINDS = ['AREA', 'ROUTE', 'JURISDICTION'] as const;
const COMMON_FIELDS = ['theater', 'airspaceId', 'kind', 'name', 'controllingPositionId', 'sourceText'];
const KIND_FIELDS = { AREA: AREA_FIELDS, ROUTE: ROUTE_FIELDS, JURISDICTION: JURISDICTION_FIELDS };
const MAX_THEATER = 64;
const MAX_NAME = 40;
const MAX_SOURCE_TEXT = 600;

export function airspaceKey(theater: string, airspaceId: string): string {
  return `${theater}/${airspaceId}`;
}

/** Does this airspace take bookings, so that a controller can make it hot? */
export function isBookable(airspace: Airspace): airspace is Area {
  return airspace.kind === 'AREA' && BOOKABLE_TYPES.includes(airspace.type) && !airspace.permanent;
}

function airspaceOf(key: string, record: Record<string, unknown>): Airspace {
  const kind = oneOf(record['kind'], 'kind', KINDS);
  onlyFields(record, [...COMMON_FIELDS, ...KIND_FIELDS[kind]]);
  const { airspaceId, sourceText } = record;
  if (!isCode(airspaceId)) {
    throw new FieldError(
      'airspaceId must be 2 to 16 characters, letters first and a dash before any digit: MOAE, W-12',
    );
  }
  const common: Common = {
    theater: text(record['theater'], 'theater', MAX_THEATER),
    airspaceId,
    name: text(record['name'], 'name', MAX_NAME),
    controllingPositionId: positionId(record['controllingPositionId'], 'controllingPositionId'),
    sourceText:
      sourceText === undefined || sourceText === null ? null : text(sourceText, 'sourceText', MAX_SOURCE_TEXT),
  };
  const expected = airspaceKey(common.theater, airspaceId);
  if (key !== expected) throw new FieldError(`key must be <theater>/<airspaceId> of the record, ${expected}`);
  if (kind === 'AREA') return { ...common, ...areaFields(record, common.controllingPositionId) };
  if (kind === 'ROUTE') return { ...common, ...routeFields(record) };
  return { ...common, ...jurisdictionFields(record, airspaceId) };
}

export function validateAirspace(key: string, record: Record<string, unknown>): Checked<Airspace> {
  try {
    return { ok: true, value: airspaceOf(key, record) };
  } catch (error) {
    if (error instanceof FieldError) return { ok: false, detail: error.message };
    throw error;
  }
}
