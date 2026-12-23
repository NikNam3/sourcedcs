'use strict';

// The `published-points` frame (docs/adr/0193): the published points the map draws beside the mission's, straight from the
// point index the routes read, so a name is in one place on both. A name the mission has is not in it.

const TYPE = 'published-points';
const FRAME_TYPES = Object.freeze([TYPE]);

const pointOf = ([name, { lat, lon, boundary, navaid }]) => ({ name, lat, lon, boundary, navaid });
const byName = (a, b) => (a.name < b.name ? -1 : 1);

/** @param {{ published: Map }|null} index airspace/geometry/point-index.js's, null without a mission */
const pointsFrame = (index) => ({ version: 1, type: TYPE, points: [...(index?.published ?? [])].map(pointOf).sort(byName) });

module.exports = { pointsFrame, FRAME_TYPES };
