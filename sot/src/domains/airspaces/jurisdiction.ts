// A JURISDICTION: whose airspace it is (a control zone, approach, the Center). It always applies and is never booked.
// The class, owner and VFR service rules are ADR 0125's and 0143's: an unclassified area must say its VFR service,
// Class A and G have none, and Class G belongs to nobody.

import type { Band } from '../limits.ts';
import { band, FieldError, isCode, isPositionId, oneOf, type Fields } from './fields.ts';
import { geometryOf, type Geometry } from './geometry.ts';

const CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
const VFR_SERVICES = ['ALL_SEPARATED', 'IFR_SEPARATED', 'ADVISORY'] as const;
const MAX_OWNERS = 16;
const MAX_EXCLUDES = 16;

type AirspaceClass = (typeof CLASSES)[number];
type VfrService = (typeof VFR_SERVICES)[number];

export type JurisdictionFields = Band & {
  kind: 'JURISDICTION';
  ownerPositionIds: string[];
  airspaceClass: AirspaceClass | null;
  vfrService: VfrService | null;
  geometry: Geometry;
  excludes: string[];
};

export const JURISDICTION_FIELDS = [
  'ownerPositionIds',
  'airspaceClass',
  'vfrService',
  'floor',
  'ceiling',
  'geometry',
  'excludes',
];

function listOf(value: unknown, what: string, max: number, of: string, is: (entry: unknown) => boolean): string[] {
  if (!Array.isArray(value) || value.length > max || !value.every(is) || new Set(value).size !== value.length) {
    throw new FieldError(`${what} must be a list of at most ${String(max)} different ${of}`);
  }
  return [...(value as string[])];
}

function ownersOf(value: unknown, airspaceClass: AirspaceClass | null): string[] {
  const owners = listOf(value, 'ownerPositionIds', MAX_OWNERS, 'Position ids', isPositionId);
  if (airspaceClass === 'G' && owners.length > 0) {
    throw new FieldError('ownerPositionIds must be empty: Class G airspace belongs to nobody');
  }
  if (airspaceClass !== 'G' && owners.length === 0)
    throw new FieldError('ownerPositionIds needs at least one Position');
  return owners;
}

function vfrServiceOf(value: unknown, airspaceClass: AirspaceClass | null): VfrService | null {
  if (value === undefined || value === null) {
    if (airspaceClass === null) throw new FieldError('vfrService is needed for an area without a class');
    return null;
  }
  if (airspaceClass === 'A' || airspaceClass === 'G') {
    throw new FieldError(`vfrService must be null: Class ${airspaceClass} has none`);
  }
  return oneOf(value, 'vfrService', VFR_SERVICES);
}

export function jurisdictionFields(record: Fields, airspaceId: string): JurisdictionFields {
  const given = record['airspaceClass'] ?? null;
  const airspaceClass = given === null ? null : oneOf(given, 'airspaceClass', CLASSES);
  const vfrService = vfrServiceOf(record['vfrService'], airspaceClass);
  const ownerPositionIds = ownersOf(record['ownerPositionIds'], airspaceClass);
  const excludes = listOf(record['excludes'] ?? [], 'excludes', MAX_EXCLUDES, 'airspace codes', isCode);
  if (excludes.includes(airspaceId)) throw new FieldError('excludes must not name the area itself');
  const geometry = geometryOf(record['geometry']);
  if (geometry === null) throw new FieldError('geometry is needed for a JURISDICTION area');
  return { kind: 'JURISDICTION', ownerPositionIds, airspaceClass, vfrService, ...band(record), geometry, excludes };
}
