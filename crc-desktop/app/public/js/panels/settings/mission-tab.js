'use strict';

// MISSION: where each side's bullseye is, from the mission or moved.

import { isMoved, moveBullseye, onBullseyeChanged, pickBullseye, useMissionBullseye } from '../../bullseye-override.js';
import { getBullseye } from '../../picture.js';
import { axisText, typedAxis } from '../../position-text.js';
import { bullseyePickTarget } from '../../view-state.js';
import { onEfspChanged } from '../efsp/efsp-change-bus.js';
import { settingButton, settingHeading, settingRow, textField } from './parts.js';

function axisField(side, axis) {
  const input = textField(`${side} bullseye ${axis === 'lat' ? 'latitude' : 'longitude'}`);
  const draw = () => { input.value = axisText(axis, getBullseye()[side]?.[axis]); };
  input.classList.add('set-axis');
  input.addEventListener('change', () => {
    const degrees = typedAxis(axis, input.value);
    if (degrees !== null) moveBullseye(side, { [axis]: degrees });
    draw();
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return { input, draw() { if (input.ownerDocument.activeElement !== input) draw(); } };
}

function sideRows(side) {
  const lat = axisField(side, 'lat'), lon = axisField(side, 'lon');
  const toMission = settingButton('USE MISSION', () => useMissionBullseye(side)), toPick = settingButton('PICK ON MAP', () => pickBullseye(side));
  const status = settingRow(' ', [toMission, toPick]);
  return {
    elements: [settingHeading(`${side.toUpperCase()} BULLSEYE`), settingRow('Position', [lat.input, lon.input]), status],
    draw() {
      lat.draw(); lon.draw();
      const moved = isMoved(side), picking = bullseyePickTarget === side;
      status.firstChild.textContent = moved ? 'Moved' : getBullseye()[side] ? 'From the mission' : 'Not known';
      toMission.disabled = !moved;
      toPick.textContent = picking ? 'CLICK MAP' : 'PICK ON MAP';
      toPick.classList.toggle('is-waiting', picking);
    },
  };
}

export function buildMissionTab() {
  const sides = ['blue', 'red'].map(sideRows);
  const draw = () => sides.forEach(s => s.draw());
  onBullseyeChanged(draw);
  onEfspChanged('mission', draw);
  draw();
  return { elements: sides.flatMap(s => s.elements), show: draw };
}
