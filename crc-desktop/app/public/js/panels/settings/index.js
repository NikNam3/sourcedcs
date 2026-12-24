'use strict';

// The SETTINGS panel: its tabs, and in DISPLAY a second row of them. A tab is built when it is first opened; it gives its elements, and
// may want to know when it is shown. A panel's own settings (settings-registry.js) are a tab of DISPLAY.

import { onSettingsTabsChanged, settingsTabs } from '../../settings-registry.js';
import { everyDocument } from '../../windows.js';
import { buildMapsTab } from './maps-tab.js';
import { buildMissionTab } from './mission-tab.js';
import { element } from '../flight/element.js';
import { buildRadioTab } from './radio-tab.js';
import { buildRegisteredTab } from './registered-tab.js';
import { buildServerTab } from './server-tab.js';
import { buildThemeTab } from './theme-tab.js';

const displayTabs = () => [
  { id: 'maps', label: 'MAPS', build: buildMapsTab },
  ...settingsTabs().filter(t => t.id !== 'maps').map(t => ({ id: t.id, label: t.label, build: () => buildRegisteredTab(t) })),
  { id: 'theme', label: 'THEME', build: buildThemeTab },
];
const TABS = [
  { id: 'display', label: 'DISPLAY', inner: displayTabs },
  { id: 'radio', label: 'RADIO', build: buildRadioTab },
  { id: 'mission', label: 'MISSION', build: buildMissionTab },
  { id: 'server', label: 'SERVER', build: buildServerTab, minor: true },
];

function tabBar(className) {
  const root = element('div', className); root.setAttribute('role', 'tablist');
  return {
    root,
    draw(tabs, now, onPick) {
      root.replaceChildren(...tabs.map(({ id, label, minor }) => {
        const b = element('button', `stab${id === now ? ' active' : ''}${minor ? ' minor' : ''}`, label);
        b.type = 'button'; b.dataset.pane = id;
        b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(id === now));
        b.addEventListener('click', () => onPick(id));
        return b;
      }));
    },
  };
}

export function initSettings() {
  const root = everyDocument.getElementById('settings-panel');
  const first = tabBar('settings-tabs'), second = tabBar('settings-tabs settings-second'), body = element('div', 'settings-body');
  const panes = new Map(); // id -> { pane, show }
  let tab = 'display', inner = 'maps';
  root.replaceChildren(first.root, second.root, body);

  function paneOf({ id, build }) {
    if (!panes.has(id)) {
      const pane = element('div', 'stab-pane'), { elements, show } = build();
      pane.id = `stab-${id}`; pane.append(...elements);
      body.append(pane);
      panes.set(id, { pane, show });
    }
    return panes.get(id);
  }

  function draw() {
    const outer = TABS.find(t => t.id === tab), tabs = outer.inner?.() ?? [];
    first.draw(TABS, tab, (id) => { tab = id; draw(); });
    second.root.hidden = !outer.inner;
    second.draw(tabs, inner, (id) => { inner = id; draw(); });
    const shown = paneOf(outer.inner ? tabs.find(t => t.id === inner) ?? tabs[0] : outer);
    for (const p of panes.values()) p.pane.hidden = p !== shown;
    shown.show?.();
  }

  onSettingsTabsChanged(() => { // a tab registered again is built again
    for (const { id } of settingsTabs()) if (id !== 'maps') { panes.get(id)?.pane.remove(); panes.delete(id); }
    draw();
  });
  draw();
}
