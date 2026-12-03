'use strict';
import { headerModel } from './par-model.js';

// Which final the PAR panel's header shows with nobody on it (DES-ROLES §8b, ROLES-PLAN-S6 C6), split from par-panel.js: the
// one final, else the one the controller picked; several with none picked show "pick a final" (no values, no setter), never
// the first. A pick's name adds the Facility when the finals span two (two airfields may share a runway number).

/** The key a pick is kept by: `<facilityId>:<approach id>`. */
export const finalKey = (f) => `${f.facilityId}:${f.approach.id}`;

/** The final shown: the only one, else the picked one, else null (none, or several and none picked). */
export function finalChoice(finals, picked) {
  const list = Array.isArray(finals) ? finals : [];
  if (list.length === 1) return list[0];
  return list.find(f => finalKey(f) === picked) || null;
}

/** A pick button's name: the approach's header title, with its Facility when `finals` span two Facilities. */
export function finalPickName(final, finals) {
  const title = headerModel(final.approach).title;
  const spans = new Set((finals || []).map(f => f.facilityId)).size > 1;
  return spans ? [title, final.facilityId].filter(Boolean).join(' · ') : title;
}
