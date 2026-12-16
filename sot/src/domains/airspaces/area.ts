// An AREA: special use airspace. Its type decides whether it is booked.

import type { Band } from '../limits.ts';
import { band, FieldError, frequency, oneOf, positionId, type Fields } from './fields.ts';
import { geometryOf, type Geometry } from './geometry.ts';

const AREA_TYPES = ['MOA', 'RESTRICTED', 'WARNING', 'PROHIBITED', 'ALERT', 'CFA', 'NSA', 'ATCAA'] as const;
export type AreaType = (typeof AREA_TYPES)[number];

/** The types a controller makes hot, by a booking. The others are in force by what is published, or never. */
export const BOOKABLE_TYPES: readonly AreaType[] = ['MOA', 'RESTRICTED', 'WARNING', 'ATCAA'];

export type AreaFields = Band & {
  kind: 'AREA';
  type: AreaType;
  usingPositionId: string | null;
  geometry: Geometry | null;
  boundaryExempt: boolean;
  workingFrequencyMhz: number | null;
};

export const AREA_FIELDS = [
  'type',
  'usingPositionId',
  'floor',
  'ceiling',
  'geometry',
  'boundaryExempt',
  'workingFrequencyMhz',
];

export function areaFields(record: Fields, controllingPositionId: string | null): AreaFields {
  const type = oneOf(record['type'], 'type', AREA_TYPES);
  if (BOOKABLE_TYPES.includes(type) && controllingPositionId === null) {
    throw new FieldError(`controllingPositionId is needed for a ${type}: nobody else could make it hot`);
  }
  const { boundaryExempt = false } = record;
  if (typeof boundaryExempt !== 'boolean') throw new FieldError('boundaryExempt must be true or false');
  return {
    kind: 'AREA',
    type,
    usingPositionId: positionId(record['usingPositionId'], 'usingPositionId'),
    ...band(record),
    geometry: geometryOf(record['geometry']),
    boundaryExempt,
    workingFrequencyMhz: frequency(record['workingFrequencyMhz'], 'workingFrequencyMhz'),
  };
}
