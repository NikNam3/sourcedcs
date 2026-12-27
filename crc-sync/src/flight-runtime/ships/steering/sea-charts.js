'use strict';

// Each steered ship's sea (ship/sea-chart.js): the areas her file names in `within`, less what those leave out, with the coast. Made
// at the first question and again only when one of these has really changed: it takes a quarter of a second.
// null while the airspaces, the terrain or one of her areas is unknown. Then nobody plans, and she keeps the route she has.

const { createSeaChart } = require('../../../ship/sea-chart.js');

/**
 * @param {{ directory, areas: { get(id), version() }, terrainStore: { grid }|null, coastNmAt(lat, lon): number|null }} d
 * @returns {{ of(ship): Chart|null }}
 */
function createSeaCharts({ directory, areas, terrainStore, coastNmAt }) {
  const kept = new Map(); // ship -> { version, grid, outline, chart }

  function areaOf(ship) {
    const { middle, southLat } = directory.steeringOf(ship);
    const within = directory.shipAreaOf(ship).within.map(id => areas.get(id));
    if (!within.length || within.some(a => a === null)) return null;
    const holes = within.flatMap(a => a.excludes ?? []).map(id => areas.get(id)).filter(Boolean);
    return { outlines: within.map(a => a.geometry), holes: holes.map(a => a.geometry), middle, southLat };
  }

  return {
    of(ship) {
      const [version, grid] = [areas.version(), terrainStore?.grid ?? null];
      const was = kept.get(ship);
      if (was && was.version === version && was.grid === grid) return was.chart;
      const area = grid ? areaOf(ship) : null;
      const outline = JSON.stringify(area);
      const chart = was && was.grid === grid && was.outline === outline ? was.chart : area && createSeaChart({ area, coastNm: coastNmAt });
      kept.set(ship, { version, grid, outline, chart });
      return chart;
    },
  };
}

module.exports = { createSeaCharts };
