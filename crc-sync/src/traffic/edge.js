'use strict';

// Inside or outside (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): the outer edge is where the airspace
// of the Centers ends. An approach's airspace cut out of a Center's lies inside it, so any owner counts. Pure.

/**
 * @param {{ areaAt(point): object[] }} areas lookupsFor.areas
 * @returns {(point: { lat, lon, altFt }) => boolean}
 */
const insideCentersOf = (areas) => (point) => areas.areaAt(point).length > 0;

module.exports = { insideCentersOf };
