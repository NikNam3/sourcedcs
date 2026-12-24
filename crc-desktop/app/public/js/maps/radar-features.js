'use strict';

// What a radar map draws of the airspaces, from the server's areas and rows (panels/airspace/airspace-store.js) alone. A shape is an
// outline or a fill, never both: hot is filled, hot within the hour is dashed, always active is outlined. Pure.

import { corridorRing, ringOf } from '../airspace-shapes.js';
import { litColours, RADAR_COLOURS } from './radar-colours.js';

const TRAINING = ['MOA', 'ATCAA'];
const CONTROL_ZONE_CLASS = 'D';
const SOON_MIN = 60;
const DAY_MIN = 1440;

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));
/** Minutes from `now` to a mission time of day, which is never in the past. */
const until = (hhmm, now) => (minutes(hhmm) - minutes(now) + DAY_MIN) % DAY_MIN;

const lonLat = ([lat, lon]) => [lon, lat];
const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
const collection = (features) => ({ type: 'FeatureCollection', features });

/** An area of a Facility that works no airport is a sector, whatever its class. The others' are approach airspace, and in class D control zones. */
function layerOf(area, worksAirports) {
  if (area.kind === 'JURISDICTION') return !area.owners.some(worksAirports) ? 'sectors' : area.airspaceClass === CONTROL_ZONE_CLASS ? 'ctr' : 'tma';
  return area.kind === 'ROUTE' || TRAINING.includes(area.type) ? 'training' : 'areas';
}
const COLOUR_OF = { ctr: 'sector', tma: 'tma', sectors: 'sector', areas: 'area', training: 'area' };

/** HOT, SOON with its row, PERMANENT, or COLD. */
function stateOf(area, rows, now) {
  if (area.kind === 'JURISDICTION') return { is: 'PERMANENT' };
  const own = rows.filter(r => r.airspaceId === area.id && r.bookingId !== null);
  const hot = own.filter(r => r.hot);
  if (hot.length) return { is: 'HOT', text: hot.map(r => `${r.block} until ${r.end}`) };
  const soon = own.find(r => r.start && until(r.start, now) <= SOON_MIN);
  if (soon) return { is: 'SOON', text: [`${soon.block} from ${soon.start}`] };
  return { is: area.alwaysHot || !area.bookable ? 'PERMANENT' : 'COLD' };
}

function shows(layer, state, show) {
  if (layer === 'training') return show.training || (show.areas && ['HOT', 'SOON'].includes(state.is));
  return show[layer] && state.is !== 'COLD';
}

/**
 * What stands on a map with these switches, and its state: the one rule for every type of map.
 * @returns {{ layer: string, is: string, text?: string[] } | null}
 */
export function shownAs(area, rows, { show, now, worksAirports }) {
  const layer = layerOf(area, worksAirports), state = stateOf(area, rows, now);
  return shows(layer, state, show) ? { layer, ...state } : null;
}

function ringFor(area) {
  if (area.kind !== 'ROUTE') return ringOf(area.geometry);
  return area.legs.length < 2 ? null : corridorRing(area.legs.map(l => ({ lat: l.fix.lat, lon: l.fix.lon, widthNm: l.widthNm })), area.defaultWidthNm);
}

const middleOf = (ring) => [0, 1].map(i => (Math.min(...ring.map(p => p[i])) + Math.max(...ring.map(p => p[i]))) / 2);
const limitsOf = (area) => area.limits ?? [...new Set(area.legs.slice(0, -1).map(l => l.limits))].join(', ');

/**
 * @param {object[]} areas @param {object[]} rows the server's
 * @param {{ hats: string[], show: object, now: string, worksAirports: (positionId: string) => boolean }} o `now` the mission time, `1845`
 * @returns {{ own: object, fills: object, lines: object, names: object }} GeoJSON. Every line has its `tip`, for the border tooltip
 */
export function buildRadarAirspace(areas, rows, { hats, show, now, worksAirports }) {
  const colours = litColours(RADAR_COLOURS, show.bright);
  const own = [], fills = [], lines = [], names = [];
  for (const area of areas) {
    const ring = ringFor(area);
    if (!ring) continue;
    const closed = [...ring, ring[0]].map(lonLat);
    if (area.kind === 'JURISDICTION' && area.owners.some(p => hats.includes(p))) own.push(feature('Polygon', [closed], { id: area.id, owners: area.owners }));
    const state = shownAs(area, rows, { show, now, worksAirports });
    if (!state) continue;
    const { layer } = state;
    const hot = state.is === 'HOT';
    if (hot) fills.push(feature('Polygon', [closed], { id: area.id }));
    const tip = [area.id, area.name !== area.id && area.name, ...(state.text ?? [limitsOf(area)])].filter(Boolean).join('\n');
    lines.push(feature('LineString', closed, { id: area.id, colour: colours[COLOUR_OF[layer]], dashed: layer === 'ctr' || state.is === 'SOON', hot, tip }));
    if (state.text || show.names) {
      names.push(feature('Point', lonLat(middleOf(ring)), { id: area.id, text: [area.id, ...(state.text ?? [])].join('\n'), colour: state.text ? colours.hotName : colours.text }));
    }
  }
  return { own: collection(own), fills: collection(fills), lines: collection(lines), names: collection(names) };
}
