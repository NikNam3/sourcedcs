// Do two JURISDICTION areas share volume (H144)? Two controllers would then own the same air. Ported from crc-sync's
// airspace/jurisdiction.js. An area cuts the whole volume of the ones it `excludes` out of its own, so it never shares
// any with them.

import { ceilingFt, floorFt } from '../limits.ts';
import type { Circle, Geometry } from './geometry.ts';
import { cross, projectionAt, shareArea, type Point, type Region, type Xy } from './plane.ts';
import type { Jurisdiction } from './validate.ts';

const CIRCLE_POINTS = 128; // a circle as a polygon
const BEYOND_FT = 1000; // a probe outside the outermost limit

type Find = (airspaceId: string) => Jurisdiction | undefined;

/** The part of the ring right of the cut (Sutherland-Hodgman against one line). */
function cutRing(ring: readonly Xy[], from: Xy, to: Xy): Xy[] {
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length] ?? p;
    const [atP, atQ] = [cross(from, to, p), cross(from, to, q)];
    const kept = atP <= 0 ? [p] : [];
    if (atP * atQ >= 0) return kept;
    const t = atP / (atP - atQ);
    return [...kept, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }];
  });
}

function circleRing({ centre, radiusNm, cut }: Circle): Point[] {
  const flat = projectionAt([centre.lat, centre.lon]);
  const ring = Array.from({ length: CIRCLE_POINTS }, (_, i): Xy => {
    const turn = (2 * Math.PI * i) / CIRCLE_POINTS;
    return { x: radiusNm * Math.sin(turn), y: radiusNm * Math.cos(turn) };
  });
  return (cut === null ? ring : cutRing(ring, flat.to(cut.from), flat.to(cut.to))).map(flat.from);
}

function ringOf(geometry: Geometry): Point[] {
  return geometry.source === 'POLYGON' ? geometry.points : circleRing(geometry);
}

function reaches(area: Jurisdiction, ft: number): boolean {
  return floorFt(area.floor) < ft && ft < ceilingFt(area.ceiling);
}

/** One altitude inside every slice the limits of these areas cut the air into. */
function probesOf(areas: readonly Jurisdiction[]): number[] {
  const limits = areas.flatMap((area) => [floorFt(area.floor), ceilingFt(area.ceiling)]).filter(Number.isFinite);
  const cuts = [...new Set(limits)].sort((x, y) => x - y);
  const [lowest, highest] = [cuts[0], cuts[cuts.length - 1]];
  if (lowest === undefined || highest === undefined) return [0];
  const between = cuts.slice(1).map((cut, i) => ((cuts[i] ?? cut) + cut) / 2);
  return [lowest - BEYOND_FT, ...between, highest + BEYOND_FT];
}

function shareVolume(a: Jurisdiction, b: Jurisdiction, find: Find): boolean {
  if (a.excludes.includes(b.airspaceId) || b.excludes.includes(a.airspaceId)) return false;
  const cutOut = (area: Jurisdiction) => area.excludes.flatMap((id) => find(id) ?? []);
  const [ringA, ringB] = [ringOf(a.geometry), ringOf(b.geometry)];
  const origin = ringA[0];
  if (origin === undefined) return false;
  const flat = projectionAt(origin);
  const regionAt = (area: Jurisdiction, ring: readonly Point[], ft: number): Region => ({
    outer: ring.map(flat.to),
    holes: cutOut(area)
      .filter((hole) => reaches(hole, ft))
      .map((hole) => ringOf(hole.geometry).map(flat.to)),
  });
  return probesOf([a, b, ...cutOut(a), ...cutOut(b)])
    .filter((ft) => reaches(a, ft) && reaches(b, ft))
    .some((ft) => shareArea(regionAt(a, ringA, ft), regionAt(b, ringB, ft)));
}

/**
 * The first two areas of one theater that share volume, by code; null when none do. With `changed`, the one area that is
 * new or different, only the pairs that could share volume now: with it, or with an area it is cut out of.
 */
export function findSharedVolume(areas: readonly Jurisdiction[], changed?: string): [string, string] | null {
  const sorted = [...areas].sort((a, b) => (a.airspaceId < b.airspaceId ? -1 : 1));
  const find: Find = (airspaceId) => sorted.find((area) => area.airspaceId === airspaceId);
  const touched = (area: Jurisdiction) =>
    changed === undefined || area.airspaceId === changed || area.excludes.includes(changed);
  for (const [i, a] of sorted.entries()) {
    const other = sorted.slice(i + 1).find((b) => (touched(a) || touched(b)) && shareVolume(a, b, find));
    if (other !== undefined) return [a.airspaceId, other.airspaceId];
  }
  return null;
}
