'use strict';

// The STARS lists on the scope (Task 7), mounted on each map with a small "Lists" button that turns each on or
// off. Refreshed when the alerts change and on the ATC scope's beat (coasting moves with time).

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { listShown, setListShown } from './list-frame.js';
import { mountAlertList } from './alert-list.js';
import { mountCoastList } from './coast-list.js';
import { mountRunwayBox } from './runway-box.js';

const LISTS = [['alerts', 'LA/CA/MCI'], ['coast', 'Coast/Suspend'], ['runway', 'Runway safety']];

const mounted = new Set(); // each map's refresh
onEfspChanged(['alerts', 'map'], () => { for (const refresh of mounted) refresh(); });

/** Returns the lists' removal, for a map that closes. */
export function mountScopeLists(container) {
  const frames = [mountAlertList(container), mountCoastList(container), mountRunwayBox(container)];
  const refresh = () => frames.forEach(f => f.refresh());
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'scope-lists-btn'; btn.textContent = 'Lists ▾';
  const pop = document.createElement('div'); pop.className = 'scope-lists-pop'; pop.hidden = true;
  for (const [key, label] of LISTS) {
    const l = document.createElement('label');
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = listShown(key);
    i.addEventListener('change', () => { setListShown(key, i.checked); refresh(); });
    l.append(i, document.createTextNode(label));
    pop.appendChild(l);
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; btn.textContent = `Lists ${pop.hidden ? '▾' : '▴'}`; });
  container.append(btn, pop);
  mounted.add(refresh);
  return () => mounted.delete(refresh);
}
