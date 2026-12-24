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
