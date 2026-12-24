'use strict';

// The lists on the scope (Task 7), those of the map's type (maps/map-types.js); the settings turn each on or off. Refreshed when the
// alerts change and on the ATC scope's beat (coasting moves with time).

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { listsOf } from '../maps/map-types.js';
import { mountAlertList } from './alert-list.js';
import { mountCoastList } from './coast-list.js';
import { mountRunwayBox } from './runway-box.js';

const MOUNT = { alerts: mountAlertList, coast: mountCoastList, runway: mountRunwayBox };

const mounted = new Set(); // each map's lists
onEfspChanged(['alerts', 'map'], () => { for (const frames of mounted) frames.forEach(f => f.refresh()); });

/** @param {object} view the map (maps/views.js) @returns {() => void} the lists' removal, for a map that closes */
export function mountScopeLists(view) {
  view.container.dataset.mapType = view.type;
  const keys = listsOf(view.type);
  if (view.type === 'CENTER') keys.push('runway'); // for an Approach map it takes over (runway-box.js)
  const frames = keys.map(key => MOUNT[key](view));
  mounted.add(frames);
  return () => mounted.delete(frames);
}
