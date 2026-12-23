// An AREA: special use airspace. Its type decides whether it is booked.

import type { Band } from '../limits.ts';
import { band, FieldError, frequency, oneOf, positionId, type Fields } from './fields.ts';
import { geometryOf, type Geometry } from './geometry.ts';

const AREA_TYPES = ['MOA', 'RESTRICTED', 'WARNING', 'PROHIBITED', 'DANGER', 'ALERT', 'CFA', 'NSA', 'ATCAA'] as const;
export type AreaType = (typeof AREA_TYPES)[number];

/** The types a controller makes hot, by a booking, unless the area is permanent. The others are in force by what is published, or never. */
export const BOOKABLE_TYPES: readonly AreaType[] = ['MOA', 'RESTRICTED', 'WARNING', 'DANGER', 'ATCAA'];

/** The types that may be published as active at all times; a prohibited area always is. */
const PERMANENT_TYPES: readonly AreaType[] = ['RESTRICTED', 'DANGER'];

export type AreaFields = Band & {
  kind: 'AREA';
  type: AreaType;
  usingPositionId: string | null;
  geometry: Geometry | null;
  boundaryExempt: boolean;
  permanent: boolean; // published as active at all times (H24): always hot, so nobody books it
  workingFrequencyMhz: number | null;
};

export const AREA_FIELDS = [
  'type',
  'usingPositionId',
  'floor',
  'ceiling',
  'geometry',
  'boundaryExempt',
  'permanent',
  'workingFrequencyMhz',
];

export function areaFields(record: Fields, controllingPositionId: string | null): AreaFields {
  const type = oneOf(record['type'], 'type', AREA_TYPES);
  const { boundaryExempt = false, permanent = false } = record;
  if (typeof boundaryExempt !== 'boolean') throw new FieldError('boundaryExempt must be true or false');
  if (typeof permanent !== 'boolean') throw new FieldError('permanent must be true or false');
  if (permanent && !PERMANENT_TYPES.includes(type)) {
    throw new FieldError(`permanent is for a ${PERMANENT_TYPES.join(' or ')} area, not a ${type}`);
  }
  if (BOOKABLE_TYPES.includes(type) && !permanent && controllingPositionId === null) {
    throw new FieldError(`controllingPositionId is needed for a ${type}: nobody else could make it hot`);
  }
  return {
    kind: 'AREA',
    type,
    usingPositionId: positionId(record['usingPositionId'], 'usingPositionId'),
    ...band(record),
    geometry: geometryOf(record['geometry']),
    boundaryExempt,
    permanent,
    workingFrequencyMhz: frequency(record['workingFrequencyMhz'], 'workingFrequencyMhz'),
  };
}
