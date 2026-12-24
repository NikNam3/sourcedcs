'use strict';

// The colours of the radar maps' background (human, 2026-12-23): aircraft and labels are in full colour, the map behind them is muted.
// A colour says what kind of line it is, never how important. A leaf.

export const RADAR_COLOURS = {
  ground: '#000000',   // full black, my airspace and everybody else's (human, 2026-12-23)
  sector: '#6c706e',   // sectors, and dashed the control zones
  tma: '#4b5730',
  area: '#5e4559',     // prohibited, restricted, danger and training areas
  hot: '#3d2b3a',      // the same, filled
  hotName: '#c3a3bd',
  water: '#2e4459',
  border: '#43523a',
  airway: '#2a2e2d',   // the faintest: a net under everything else
  minimum: '#454947',  // the edges of the minimum altitudes
  symbol: '#777b79',
  text: '#868b89',
};

/** By the switch `bright`, 3 as delivered. */
const BRIGHTNESS = [0.5, 0.75, 1, 1.35, 1.7];
const channel = (hex, at, factor) => Math.min(255, Math.round(parseInt(hex.slice(at, at + 2), 16) * factor)).toString(16).padStart(2, '0');
/** A table of colours, lighter or darker. @param {Record<string, string>} colours `#rrggbb` @param {number} [bright] 1 to 5 */
export function litColours(colours, bright = 3) {
  const factor = BRIGHTNESS[bright - 1];
  return factor === 1 ? colours : Object.fromEntries(Object.entries(colours).map(([name, hex]) => [name, `#${[1, 3, 5].map(at => channel(hex, at, factor)).join('')}`]));
}
