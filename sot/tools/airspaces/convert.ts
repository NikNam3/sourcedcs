// One area of crc-sync's Board as a record of airspaces.all (DES-SSOT-P05-AIRSPACE §7): its new code, limits with units,
// Positions in place of Facilities, a mission drawing as a plain polygon. Everything that changes on the way is a note
// for the maintainer; everything that cannot be moved is a fault, and the domain's own checks have the last word.

import type { Limit } from '../../src/domains/limits.ts';
import { airspaceKey, validateAirspace, type Airspace } from '../../src/domains/airspaces/validate.ts';
import { NO_CODE, type Codes } from './codes.ts';
import { areaKey, carrierOf, isObj, type Obj, type SourceArea } from './read-board.ts';

/** `record` is null when the area is left out, has no code yet or has a fault. */
export type Converted = { record: Airspace | null; notes: string[]; faults: string[] };

const FEET_PER_FLIGHT_LEVEL = 100;
/** The Position that stands for a Facility as a using agency. */
const USING_POSITION: Readonly<Record<string, string>> = { INCIRLIK: 'OPS' };
/** Every Position of the four shipped facility files. A using Position not here was a range (H293). */
const POSITIONS: ReadonlySet<string> = new Set(
  'OPS CD GC LC AP PAR CTR CV_MARSHAL CV_PRIFLY CV_APP1 CV_APP2 CV_DEP TAC_C2 AIC GCI JTAC'.split(' '),
);

type Report = { note: (text: string) => void; fault: (text: string) => void };

/** Feet at or above the transition altitude always meant a flight level (ADR 0098 §6). */
function limitOf(value: unknown, what: string, transitionAltFt: number, { note, fault }: Report): Limit | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number') {
    fault(`${what} is not a number`);
    return null;
  }
  if (value < transitionAltFt) return { value, unit: 'MSL' };
  if (value % FEET_PER_FLIGHT_LEVEL !== 0) {
    fault(`${what} ${String(value)} ft is no whole flight level`);
    return null;
  }
  const limit: Limit = { value: value / FEET_PER_FLIGHT_LEVEL, unit: 'FL' };
  note(`${what} ${String(value)} ft is FL${String(limit.value)}`);
  return limit;
}

function bandOf(from: Obj, where: string, transitionAltFt: number, report: Report) {
  return {
    floor: limitOf(from['altLowerFt'], `${where}floor`, transitionAltFt, report),
    ceiling: limitOf(from['altUpperFt'], `${where}ceiling`, transitionAltFt, report),
  };
}

function usingPositionOf(definition: Obj, { note }: Report): string | null {
  const { usingFacilityId: facility, usingPositionId: position } = definition;
  if (typeof facility === 'string') {
    const standsFor = USING_POSITION[facility];
    note(`using Facility ${facility} is ${standsFor === undefined ? 'dropped' : `Position ${standsFor}`}`);
    return standsFor ?? null;
  }
  if (typeof position !== 'string' || POSITIONS.has(position)) return typeof position === 'string' ? position : null;
  note(`using Position ${position} is dropped`);
  return null;
}

function geometryOf(geometry: unknown, { note }: Report): unknown {
  if (!isObj(geometry) || geometry['source'] !== 'DCS_DRAWING') return geometry;
  const ref = isObj(geometry['drawingRef']) ? geometry['drawingRef'] : {};
  note(`mission drawing ${String(ref['layerName'])}/${String(ref['objectName'])} is a polygon`);
  return { source: 'POLYGON', points: geometry['points'] };
}

/** The excluded areas under their new codes. One that is not moved cannot be excluded. */
function excludesOf(area: SourceArea, codes: Codes, { note }: Report): string[] {
  const { excludes } = area.definition;
  if (!Array.isArray(excludes)) return [];
  return excludes.flatMap((id: string) => {
    const code = codes.get(areaKey({ theater: area.theater, id })) ?? null;
    if (code === null) note(`excludes ${id}, which is left out`);
    return code === null ? [] : [code];
  });
}

/** The fields of one kind, in the SOT's form. */
function kindFields(area: SourceArea, codes: Codes, transitionAltFt: number, report: Report): Obj {
  const d = area.definition;
  if (d['kind'] === 'JURISDICTION') {
    return {
      ownerPositionIds: d['ownerPositionIds'],
      airspaceClass: d['airspaceClass'],
      vfrService: d['vfrService'],
      ...bandOf(d, '', transitionAltFt, report),
      geometry: geometryOf(d['geometry'], report),
      excludes: excludesOf(area, codes, report),
    };
  }
  const common = { type: d['type'], workingFrequencyMhz: d['workingFrequencyMhz'] };
  if (d['kind'] === 'ROUTE') {
    const segments = Array.isArray(d['segments']) ? (d['segments'] as Obj[]) : [];
    return {
      ...common,
      usingPositionId: usingPositionOf(d, report),
      defaultWidthNm: d['defaultWidthNm'],
      legs: segments.map((segment, i) => ({
        fix: segment['fix'],
        ...bandOf(segment, `fix ${String(i + 1)} `, transitionAltFt, report),
        widthNm: segment['widthNm'],
      })),
    };
  }
  return {
    ...common,
    ...bandOf(d, '', transitionAltFt, report),
    usingPositionId: usingPositionOf(d, report),
    geometry: geometryOf(d['geometry'], report),
  };
}

function boardRecord(area: SourceArea, codes: Codes, transitionAltFt: number, report: Report): Obj {
  const d = area.definition;
  const fields = kindFields(area, codes, transitionAltFt, report);
  const { controlFrequencyMhz: control, sourceText } = d;
  if (typeof control === 'number') report.note(`control frequency ${String(control)} is dropped`);
  return {
    theater: area.theater,
    kind: d['kind'],
    name: d['name'],
    controllingPositionId: d['controllingPositionId'],
    sourceText: sourceText === '' ? null : sourceText,
    ...fields,
  };
}

/** `transitionAltFt` is undefined for a theater the SOT does not know. */
export function convertArea(area: SourceArea, codes: Codes, transitionAltFt: number | undefined): Converted {
  const key = areaKey(area);
  const notes: string[] = [];
  const faults: string[] = [];
  const report: Report = {
    note: (text) => notes.push(`${key}: ${text}`),
    fault: (text) => faults.push(`${key}: ${text}`),
  };
  const result = (record: Airspace | null): Converted => ({ record, notes, faults });
  const code = codes.get(key);
  const carrier = carrierOf(area);
  if (carrier !== null) {
    if (code === null) report.note(`moves with ${carrier}, left out`);
    else report.fault(`moves with ${carrier}: only null fits`);
    return result(null);
  }
  if (code === null) {
    report.note('left out');
    return result(null);
  }
  if (code === undefined) return result(null); // a fault of the codes file
  if (transitionAltFt === undefined) {
    report.fault(`theater ${area.theater} is not in the SOT`);
    return result(null);
  }
  const record = area.shipped
    ? { ...area.definition, excludes: excludesOf(area, codes, report) }
    : boardRecord(area, codes, transitionAltFt, report);
  if (faults.length > 0 || code === NO_CODE) return result(null);
  const checked = validateAirspace(airspaceKey(area.theater, code), { ...record, airspaceId: code });
  if (checked.ok) return result(checked.value);
  report.fault(checked.detail);
  return result(null);
}
