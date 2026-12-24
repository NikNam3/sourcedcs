'use strict';

// DISPLAY, THEME: the colours of the window, each theme shown in its own, and of the remarks on a label.

import { applyTheme } from '../../map-style.js';
import { saveSettings, settings, THEMES } from '../../settings.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from '../flight/element.js';
import { settingHeading, settingRow } from './parts.js';

const NAMES = { GREY: 'Grey', BLACK: 'Black', LIGHT: 'Light', WHITE: 'White' };

function tiles() {
  const box = element('div', 'theme-tiles'), all = new Map();
  const draw = () => all.forEach((b, name) => b.setAttribute('aria-pressed', String(settings.theme === name)));
  for (const [name, classes] of Object.entries(THEMES)) {
    const b = element('button', ['theme-tile', ...classes].join(' '));
    b.type = 'button'; b.dataset.theme = name;
    b.append(element('span', '', NAMES[name]), element('i', '', 'A1'));
    b.addEventListener('click', () => { settings.theme = name; saveSettings(); applyTheme(); draw(); });
    all.set(name, b); box.append(b);
  }
  draw();
  return box;
}

export function buildThemeTab() {
  const remarks = element('input', 'set-colour');
  remarks.type = 'color'; remarks.value = settings.colRemarks;
  remarks.setAttribute('aria-label', 'Remarks colour');
  remarks.addEventListener('input', () => { settings.colRemarks = remarks.value; saveSettings(); markEfspChanged('map'); });
  return { elements: [settingHeading('THEME'), tiles(), settingRow('Remarks colour', [remarks], 'The last line of the label of a flight you own')] };
}
