'use strict';

// The lists on the scope (Task 7), those of the map's type (maps/map-types.js), with a small "Lists" button that turns each on
// or off on this map. Refreshed when the alerts change and on the ATC scope's beat (coasting moves with time).

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { listsOf } from '../maps/map-types.js';
import { listShown, setListShown } from './list-frame.js';
import { mountAlertList } from './alert-list.js';
import { mountCoastList } from './coast-list.js';
import { mountRunwayBox } from './runway-box.js';

const LISTS = {
  alerts: { label: 'LA/CA/MCI', mount: mountAlertList },
  coast: { label: 'Coast', mount: mountCoastList },
  runway: { label: 'Runway safety', mount: mountRunwayBox },
};

const mounted = new Set(); // each map's refresh
onEfspChanged(['alerts', 'map'], () => { for (const refresh of mounted) refresh(); });

/** @param {object} view the map (maps/views.js) @returns {() => void} the lists' removal, for a map that closes */
export function mountScopeLists(view) {
  const { container, buttons, type } = view;
  container.dataset.mapType = type;
  const keys = listsOf(type);
  const frames = keys.map(key => LISTS[key].mount(view));
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'scope-lists-btn'; btn.textContent = 'Lists ▾';
  const pop = document.createElement('div'); pop.className = 'scope-lists-pop'; pop.hidden = true;
  const refresh = () => frames.forEach(f => f.refresh(!pop.hidden));
  for (const key of keys) {
    const l = document.createElement('label');
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = listShown(view, key);
    i.addEventListener('change', () => { setListShown(view, key, i.checked); refresh(); });
    l.append(i, document.createTextNode(LISTS[key].label));
    pop.appendChild(l);
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; btn.textContent = `Lists ${pop.hidden ? '▾' : '▴'}`; refresh(); });
  buttons.append(btn);
  container.append(pop);
  mounted.add(refresh);
  return () => mounted.delete(refresh);
}
