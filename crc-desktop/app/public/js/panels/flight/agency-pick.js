'use strict';

// As which Position a popup acts (FILE and `+`): one button per Position that may, by Facility in its order, and with many of
// them a field that narrows them as one types (`12U`, Enter). Nothing is drawn while there is only one. What it starts
// with is efsp/acting-pick.js's rule: the selected strip's, else the controller's own last pick here, else the only one signed on at
// (not taken over), else nobody: then the controller says. The one it stands on is lit, and named by the popup's button.

import { pickActing } from '../efsp/acting-pick.js';
import { facilityIds, facilityOfPosition, positionsOf } from '../efsp/facility-topology.js';
import { getSignedOnPositions } from '../efsp/signed-on-state.js';
import { element } from './element.js';
import { textField } from './popup-parts.js';
import { selectedStrip } from './selection.js';

/** From so many on there is a field to narrow them. */
const NARROW_FROM = 9;

let _picked = []; // the Positions the controller picked, the last one first

const ordered = (hats) => { const all = facilityIds().flatMap(positionsOf); return [...hats].sort((a, b) => all.indexOf(a) - all.indexOf(b)); };

/** The Position to start with, or null when the controller has to say. */
function startsAs(hats) {
  const own = hats.filter(h => getSignedOnPositions().includes(h));
  const last = _picked.find(h => hats.includes(h)) ?? (own.length === 1 ? own[0] : null);
  return pickActing({ held: hats, prefer: selectedStrip()?.hat ?? null, clicked: last }).positionId ?? null;
}

/**
 * @param {() => string[]} candidates the Positions that may, as they are now
 * @param {{ changed: () => void, picked: () => void }} on `changed`: it stands on another one; `picked`: the controller chose
 * @returns {{ node: HTMLElement, value: () => string|null, suffix: () => string, refresh: () => void }} `suffix`: ` as LTAA12U`
 *   for the popup's button, '' with no choice; `refresh`: the Positions may have changed
 */
export function createAgencyPick(candidates, on) {
  const node = element('div', 'strips-agency');
  const list = element('div', 'strips-agency-list');
  const narrow = textField('input', 'Position', '', enter);
  narrow.placeholder = 'POSITION';
  narrow.addEventListener('input', drawList);
  let hats = ordered(candidates());
  let at = startsAs(hats);

  const typed = () => narrow.value.trim().toUpperCase();
  const matching = () => hats.filter(h => h.includes(typed()));

  function pick(hat) {
    at = hat;
    _picked = [hat, ..._picked.filter(h => h !== hat)];
    narrow.value = '';
    drawList();
    on.changed();
    on.picked();
  }

  /** Enter takes the one typed or the only one left, never one of several. */
  function enter() {
    if (!typed()) { on.picked(); return; }
    const left = matching();
    const hat = left.find(h => h === typed()) ?? (left.length === 1 ? left[0] : null);
    if (hat) pick(hat);
  }

  function drawList() {
    const left = matching();
    const facilities = [...new Set(hats.map(facilityOfPosition))];
    list.replaceChildren(...facilities.filter(f => left.some(h => facilityOfPosition(h) === f)).map(f => {
      const row = element('div', 'strips-agency-row');
      if (facilities.length > 1 && f) row.append(element('span', '', f));
      row.append(...left.filter(h => facilityOfPosition(h) === f).map(h => {
        const button = element('button', h === at ? 'is-on' : '', h);
        button.addEventListener('click', () => pick(h));
        return button;
      }));
      return row;
    }));
  }

  function draw() {
    node.replaceChildren(...(hats.length < 2 ? [] : hats.length < NARROW_FROM ? [list] : [narrow, list]));
    node.hidden = hats.length < 2;
    drawList();
  }

  function refresh() {
    const now = ordered(candidates());
    if (now.join() === hats.join()) return;
    hats = now;
    if (!hats.includes(at)) at = hats.length === 1 ? hats[0] : null;
    draw();
    on.changed();
  }

  draw();
  return { node, value: () => at, suffix: () => (at !== null && hats.length > 1 ? ` as ${at}` : ''), refresh };
}
