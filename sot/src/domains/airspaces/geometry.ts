// The form of an outline: a polygon, not closed and not crossing itself, or a circle with an optional cut. The part of
// the circle left of the line cut.from to cut.to is removed (an ICAO control zone "except the part north west of…").

import { FieldError, isLatLon, isObject, onlyFields, width, type Fields } from './fields.ts';
import { crossesItself, type Point } from './plane.ts';

export type Circle = {
  source: 'CIRCLE';
  centre: { lat: number; lon: number };
  radiusNm: number;
  cut: { from: Point; to: Point } | null;
};
export type Polygon = { source: 'POLYGON'; points: Point[] };
export type Geometry = Polygon | Circle;

const POINTS = { min: 3, max: 200 };
const MAX_RADIUS_NM = 250;

function isPoint(value: unknown): value is Point {
  return Array.isArray(value) && value.length === 2 && isLatLon(value[0], value[1]);
}

function samePoint(a: Point | undefined, b: Point | undefined): boolean {
  return a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];
}

function polygon(g: Fields): Polygon {
  onlyFields(g, ['source', 'points'], 'geometry: ');
  const { points } = g;
  if (!Array.isArray(points) || points.length < POINTS.min || points.length > POINTS.max) {
    throw new FieldError(`geometry needs ${String(POINTS.min)} to ${String(POINTS.max)} points`);
  }
  if (!points.every(isPoint)) throw new FieldError('geometry points must be [lat, lon] in decimal degrees');
  if (samePoint(points[0], points[points.length - 1])) {
    throw new FieldError('geometry must not repeat its first point at the end');
  }
  if (crossesItself(points)) throw new FieldError('geometry crosses itself');
  return { source: 'POLYGON', points: points.map(([lat, lon]): Point => [lat, lon]) };
}

function cutOf(value: unknown): Circle['cut'] {
  if (value === undefined || value === null) return null;
  const shape = 'geometry cut must be { from, to } of two different [lat, lon] points, or null';
  if (!isObject(value)) throw new FieldError(shape);
  onlyFields(value, ['from', 'to'], 'geometry cut: ');
  const { from, to } = value;
  if (!isPoint(from) || !isPoint(to) || samePoint(from, to)) throw new FieldError(shape);
  return { from: [from[0], from[1]], to: [to[0], to[1]] };
}

function circle(g: Fields): Circle {
  onlyFields(g, ['source', 'centre', 'radiusNm', 'cut'], 'geometry: ');
  const { centre } = g;
  if (!isObject(centre) || Object.keys(centre).length !== 2 || !isLatLon(centre['lat'], centre['lon'])) {
    throw new FieldError('geometry centre must be { lat, lon } in decimal degrees');
  }
  return {
    source: 'CIRCLE',
    centre: { lat: centre['lat'] as number, lon: centre['lon'] as number },
    radiusNm: width(g['radiusNm'], 'geometry radiusNm', MAX_RADIUS_NM),
    cut: cutOf(g['cut']),
  };
}

/** The checked outline; a missing one is null. */
export function geometryOf(value: unknown): Geometry | null {
  if (value === undefined || value === null) return null;
  if (isObject(value) && value['source'] === 'POLYGON') return polygon(value);
  if (isObject(value) && value['source'] === 'CIRCLE') return circle(value);
  throw new FieldError('geometry must be null or an object with source POLYGON or CIRCLE');
}
