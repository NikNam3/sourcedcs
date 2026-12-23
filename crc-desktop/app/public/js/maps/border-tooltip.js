'use strict';

// The name and limits of what is under the pointer on a radar map: near an area's border only, not all over its inside (human), at an
// airway, a navaid and a fix.

import { RADAR_BORDER_LAYERS, RADAR_POINT_LAYERS } from './radar-layers.js';

const NEAR_PX = 7;
const BESIDE_PX = 14;

const around = ({ x, y }) => [[x - NEAR_PX, y - NEAR_PX], [x + NEAR_PX, y + NEAR_PX]];
const texts = (features) => [...new Set(features.map(({ properties: { tip, name } }) => tip ?? name).filter(Boolean))];

export function wireBorderTooltip({ map, container }) {
  const tip = document.createElement('div');
  tip.className = 'map-tip'; tip.hidden = true;
  container.append(tip);
  const hide = () => { tip.hidden = true; };
  map.on('mousemove', (e) => {
    if (e.originalEvent.buttons) { hide(); return; }
    const at = around(e.point);
    const [fix] = texts(map.queryRenderedFeatures(at, { layers: RADAR_POINT_LAYERS }));
    tip.textContent = fix ?? texts(map.queryRenderedFeatures(at, { layers: RADAR_BORDER_LAYERS })).join('\n');
    tip.hidden = !tip.textContent;
    if (tip.hidden) return;
    const right = e.point.x + BESIDE_PX + tip.offsetWidth > container.clientWidth;
    const below = e.point.y + BESIDE_PX + tip.offsetHeight > container.clientHeight;
    tip.style.left = `${right ? e.point.x - BESIDE_PX - tip.offsetWidth : e.point.x + BESIDE_PX}px`;
    tip.style.top = `${below ? e.point.y - BESIDE_PX - tip.offsetHeight : e.point.y + BESIDE_PX}px`;
  });
  map.on('mouseout', hide);
}
