'use strict';

// A bullseye the controller has moved from where the mission has it (settings.js bullseyeOverride), and the click on a map that
// moves one. What is shown is picture.js getBullseye(); the settings' MISSION tab is panels/settings/mission-tab.js.

import { buildBullseye } from './geojson.js';
import { getBullseye } from './picture.js';
import { setSourceData } from './maps/views.js';
import { saveSettings, settings } from './settings.js';
import { _setBullseyePickTarget, bullseyePickTarget } from './view-state.js';
import { everyDocument } from './windows.js';

const listeners = new Set();
/** @param {() => void} fn a bullseye was moved, or a pick began or ended */
export function onBullseyeChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const said = () => listeners.forEach(fn => fn());

function store(side, override) {
  settings.bullseyeOverride[side] = override;
  saveSettings();
  setSourceData('bullseye', buildBullseye());
  said();
}

export const isMoved = (side) => { const o = settings.bullseyeOverride[side]; return !!o?.enabled && o.lat != null && o.lon != null; };
/** Moves it, whole or only its latitude or longitude. */
export function moveBullseye(side, at) {
  const { lat, lon } = { ...getBullseye()[side], ...at };
  store(side, { enabled: true, lat: lat ?? null, lon: lon ?? null });
}
export function useMissionBullseye(side) { store(side, { enabled: false, lat: null, lon: null }); }

function banner(text) {
  const at = everyDocument.getElementById('pick-banner');
  if (!at) return;
  if (text) at.textContent = text;
  at.classList.toggle('visible', !!text);
}

/** The next click on a map puts it there; asked again for the same side, no more. */
export function pickBullseye(side) {
  if (bullseyePickTarget === side) { cancelBullseyePick(); return; }
  _setBullseyePickTarget(side);
  banner(`CLICK MAP TO SET ${side.toUpperCase()} BULLSEYE — ESC TO CANCEL`);
  said();
}
function cancelBullseyePick() { _setBullseyePickTarget(null); banner(''); said(); }

/** That click (map-interactions.js). */
export function applyBullseyePick(side, lat, lon) { cancelBullseyePick(); moveBullseye(side, { lat, lon }); }

everyDocument.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bullseyePickTarget) cancelBullseyePick(); });
