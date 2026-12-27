'use strict';

// What a click on a contact does, on the map or on its callsign in a list (scope-lists/): a strip that waits for its target gets it. Else an ATC
// contact answers by the state it is in (contact-state.js), its strip is selected, and the track info panel, the tactical controller's (H71 default 7),
// opens: a controller signed on to an ATC Position never gets it.

import { atcTargetClick } from '../atc-scope.js';
import { bindContact, selectContact } from '../panels/flight/contact-click.js';
import { showTrackPanel } from '../panels/track-panel.js';
import { coverageAtc, tracks } from '../picture.js';
import { isAtcOn } from './map-types.js';
import { standpointOf } from './top-down.js';
import { lookOf, visibleViews } from './views.js';

/** @param {{ isValue?: boolean }} [how] on a value of the label: its popup answers, not the contact @returns {boolean} false when it was bound */
export function pressContact(view, id, { isValue = false } = {}) {
  if (bindContact(id)) return false;
  if (!isValue && isAtcOn(view.type, tracks.get(id))) atcTargetClick(id, Date.now(), standpointOf(lookOf(view), visibleViews()));
  selectContact(id);
  if (!coverageAtc) showTrackPanel(id);
  return true;
}
