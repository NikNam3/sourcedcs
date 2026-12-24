'use strict';
import { NM_M } from './geo.js';
import { SCALE_OF_SIZE } from './maps/map-types.js';

// The scope's fixed colours, timings and label geometry, and the label-scale helpers. A leaf (DESK-GRAPH): moved out of
// `app.js` so geojson.js, map-setup.js, icons.js and the panels read them without importing the boot module.

export const COALITION_COLOR       = { 1: '#888888', 2: '#cc4444', 3: '#4488cc' };
export const LIGHT_COALITION_COLOR = { 1: '#505050', 2: '#cc0000', 3: '#004499' }; // higher contrast on light map
export const HISTORY_MAX      = 10;
export const HISTORY_GAP_MS   = 5000;  // between two past positions
export const FADE_GRACE_MS    = 10000; // at full brightness after the last sweep, before the fading starts
export const FADE_DURATION_MS = 10000;
export const STALE_MS         = 10000;
export const MIN_SPD_KT_PPL   = 30;

const CRC_RANGE_NM     = 200;
export const CRC_RANGE_M      = CRC_RANGE_NM * NM_M;

// Default label position and geometry constants (used by geojson.js + map-setup.js)
export const TEXT_SIZE_PX      = 11;
export const TEXT_OFFSET_EM    = [4.0, -0.5]; // em units [right, up] from icon
const LEADER_ICON_GAP   = 7;
const LABEL_HALF_W      = 30;
export const LABEL_EDGE_MARGIN = 2;

// ── Scale helpers ─────────────────────────────────────────────────────────

/** @param {object} view the map (maps/views.js): its type's label size */
export function getScale(view)         { return SCALE_OF_SIZE[(view?.show?.size ?? 3) - 1]; }
export function getTextSizePx(view)    { return TEXT_SIZE_PX    * getScale(view); }
export function getLeaderIconGap(view) { return LEADER_ICON_GAP * getScale(view); }
export function getLabelHalfW(view)    { return LABEL_HALF_W    * getScale(view); }

/** The `*` of an uncorrelated beacon against the other position symbols: how much larger, and how far down in its own text heights. */
export const STAR = { scale: 2.2, down: 0.29 };
/** The position symbols' text size on a map, where the other text is `px`. */
export const symbolTextSize = (px) => ['match', ['get', 'posChar'], '*', px * STAR.scale, px];
