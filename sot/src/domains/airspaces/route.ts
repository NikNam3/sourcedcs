// A ROUTE: a military training route. Its legs are its fixes in order; a leg runs from its fix to the next one's with
// its own limits and width, so the last is the exit fix only.

import type { Band } from '../limits.ts';
import {
  band,
  FieldError,
  frequency,
  isLatLon,
  isObject,
  oneOf,
  onlyFields,
  positionId,
  text,
  width,
} from './fields.ts';
import type { Fields } from './fields.ts';

const ROUTE_TYPES = ['IR', 'VR', 'SR', 'LLTR'] as const;
const LEGS = { min: 2, max: 100 };
const MAX_FIX_NAME = 40;
const MAX_WIDTH_NM = 100;

export type Leg = Band & { fix: { name: string; lat: number; lon: number }; widthNm: number | null };

export type RouteFields = {
  kind: 'ROUTE';
  type: (typeof ROUTE_TYPES)[number];
  usingPositionId: string | null;
  legs: Leg[];
  defaultWidthNm: number;
  workingFrequencyMhz: number | null;
};

export const ROUTE_FIELDS = ['type', 'usingPositionId', 'legs', 'defaultWidthNm', 'workingFrequencyMhz'];

function fixOf(value: unknown, where: string): Leg['fix'] {
  if (!isObject(value) || !isLatLon(value['lat'], value['lon'])) {
    throw new FieldError(`${where}fix must be { name, lat, lon } in decimal degrees`);
  }
  onlyFields(value, ['name', 'lat', 'lon'], `${where}fix: `);
  return {
    name: text(value['name'], `${where}fix name`, MAX_FIX_NAME),
    lat: value['lat'] as number,
    lon: value['lon'] as number,
  };
}

function legOf(value: unknown, i: number, last: boolean): Leg {
  const where = `leg ${String(i + 1)} `;
  if (!isObject(value)) throw new FieldError(`${where}must be an object`);
  onlyFields(value, ['fix', 'floor', 'ceiling', 'widthNm'], where);
  const fix = fixOf(value['fix'], where);
  const widthNm = value['widthNm'] ?? null;
  const limits = band(value, where);
  if (last && (limits.floor !== null || limits.ceiling !== null || widthNm !== null)) {
    throw new FieldError('the last leg is the exit fix only: no floor, ceiling or width');
  }
  return { fix, ...limits, widthNm: widthNm === null ? null : width(widthNm, `${where}widthNm`, MAX_WIDTH_NM) };
}

export function routeFields(record: Fields): RouteFields {
  const { legs } = record;
  if (!Array.isArray(legs) || legs.length < LEGS.min || legs.length > LEGS.max) {
    throw new FieldError(`legs must be ${String(LEGS.min)} to ${String(LEGS.max)} legs, the last the exit fix`);
  }
  return {
    kind: 'ROUTE',
    type: oneOf(record['type'], 'type', ROUTE_TYPES),
    usingPositionId: positionId(record['usingPositionId'], 'usingPositionId'),
    legs: legs.map((leg, i) => legOf(leg, i, i === legs.length - 1)),
    defaultWidthNm: width(record['defaultWidthNm'], 'defaultWidthNm', MAX_WIDTH_NM),
    workingFrequencyMhz: frequency(record['workingFrequencyMhz'], 'workingFrequencyMhz'),
  };
}
