'use strict';

// Ctrl+Tab: the next of the maps stacked as tabs in one group, for a controller with more maps than room; with Shift the one before.
// It is heard while something is typed too, and leaves the keyboard where it was.

import { everyDocument, focusAcross } from '../windows.js';
import { isMapId } from './saved-maps.js';
import { lastUsedView } from './views.js';

const mapsIn = (group) => group.panels.filter(p => isMapId(p.id));

/**
 * The map to show: the one after the map in front, in the group of the map last worked on; when that one stands alone, in the first group with
 * several.
 * @param {object[]} groups dockview's groups @param {string|undefined} usedId @param {1|-1} by
 * @returns {object|null} its panel; null: no maps are stacked
 */
export function nextMap(groups, usedId, by) {
  const stacks = groups.filter(g => mapsIn(g).length > 1);
  const group = stacks.find(g => g.panels.some(p => p.id === usedId)) ?? stacks[0];
  if (!group) return null;
  const maps = mapsIn(group), at = maps.indexOf(group.activePanel);
  if (at < 0) return maps.find(p => p.id === usedId) ?? maps[0]; // another tab is in front: first back to the map
  return maps[(at + by + maps.length) % maps.length];
}

/** @param {object} dock the dockview instance */
export function listenForNextMap(dock) {
  everyDocument.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const panel = nextMap(dock.groups, lastUsedView()?.id, e.shiftKey ? -1 : 1);
    if (!panel) return;
    const typedIn = everyDocument.activeElement;
    panel.api.setActive();
    focusAcross(typedIn); // showing a panel takes the keyboard out of its field
  }, true);
}
