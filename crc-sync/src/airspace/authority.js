'use strict';

// Who changes an area (docs/wip/DES-AIRSPACE.md §3.2, H298): its using and its controlling Position, both everything (14 CFR 73.15,
// 73.17: the using agency schedules it, the controlling agency has it while it is not in use). What they agreed is landline talk.

const { isBookable } = require('./kinds.js');

/** @returns {string[]} the Positions that change `area`, the using one first */
const changers = (area) => [...new Set([area.usingPositionId, area.controllingPositionId].filter(Boolean))];

/** The hat of `hats` that may change `area`, or null. */
const changingHat = (area, hats) => (isBookable(area) ? hats.find(h => changers(area).includes(h)) ?? null : null);

const mayChange = (area, hats) => changingHat(area, hats) !== null;

module.exports = { changers, changingHat, mayChange };
