'use strict';

// A ship on a radar map: her symbol with what she does, where she goes next, her control zone, her own airspace as far as it reaches, the marshal
// radial with its stack. Colours are the map's own background colours, the ship is as bright as a name. Pure.
//   shipFeatures(looks, rings, colours) -> GeoJSON     `looks` ship-reads.js shipNow · `rings` area id -> [[lat, lon]]

import { deg3, wholeOf } from '../panels/ship/values.js';
import { marksOf } from '../panels/ship/radar/air-marks.js';
import { routeAhead } from '../panels/ship/radar/route-line.js';
import { placeAt, wayOf } from '../panels/ship/radar/sea-plane.js';
import { isInside } from './radar-charts.js';

const ZONE_NM = 5; // the air officer's control zone
const STEPS = 180, TICK_NM = 1.2;

const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } });

/** The parts of a circle inside one of the rings (all of it without any), as lines. */
function circleWithin(point, rings) {
  const parts = [];
  let part = null;
  for (let i = 0; i <= STEPS; i++) {
    const p = point(i * 360 / STEPS);
    if (rings.length && !rings.some(ring => isInside(p, ring))) { part = null; continue; }
    if (!part) parts.push(part = []);
    part.push(p);
  }
  return parts.filter(p => p.length > 1);
}

function linesOf(look, rings, colours) {
  const { at, area } = look.picture, on = (deg, nm) => { const p = placeAt(at, wayOf(deg, nm)); return [p.lon, p.lat]; };
  const line = (coordinates, colour, dashed = false) => feature('LineString', coordinates, { is: 'line', colour, dashed });
  const way = routeAhead(look.steering, at, look.now).line, within = area ? area.within.map(id => rings.get(id)).filter(Boolean) : [];
  const variation = at.headingDeg - at.magneticDeg, { rays, ticks, toward } = marksOf('MARSHAL', look, (deg) => deg + variation), radial = rays[0];
  return [
    ...(area && within.length ? circleWithin(deg => on(deg, area.radiusNm), within).map(part => line(part, colours.tma)) : []),
    ...circleWithin(deg => on(deg, ZONE_NM), []).map(part => line(part, colours.sector, true)),
    ...(way.length > 1 ? [line(way.map(p => { const q = placeAt(at, p); return [q.lon, q.lat]; }), colours.text, true)] : []),
    ...(radial ? [line([on(radial[0], radial[1]), on(radial[0], radial[2])], colours.tma), ...ticks.map(([deg, nm]) => { const [a, b] = [-TICK_NM, TICK_NM].map(nmBeside => { const o = wayOf(deg, nm), s = wayOf(deg + 90, nmBeside), q = placeAt(at, { dx: o.dx + s.dx, dy: o.dy + s.dy }); return [q.lon, q.lat]; }); return line([a, b], colours.tma); }),
      feature('Point', on(toward, radial[2] + 1), { is: 'name', text: `MARSHAL ${deg3(look.numbers.marshalDeg)}`, colour: colours.text })] : []),
  ];
}

const nameOf = ({ id, facts, numbers, picture: { at } }) => `${id} C${facts.flyingCase.state.slice(-1)}${numbers.brcDeg === null ? '' : ` BRC ${deg3(numbers.brcDeg)}`}\n${deg3(at.magneticDeg)} N${wholeOf(at.kt)}`;

export function shipFeatures(looks, rings, colours) {
  const features = looks.filter(l => l?.picture.at).flatMap(l => [...linesOf(l, rings, colours), feature('Point', [l.picture.at.lon, l.picture.at.lat], { is: 'ship', text: nameOf(l), heading: l.picture.at.headingDeg, colour: colours.hotName })]);
  return { type: 'FeatureCollection', features };
}
