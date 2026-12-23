'use strict';

// The bays of the strips panel: one per Position this session covers, but one for all the sectors of a Facility whose
// sectors combine (docs/adr/0198): whoever works several of them works them as one (JO 7210.3 2-6-5). Positions of
// another role, of other sections or of another Facility never share a bay. A flight stands in a bay once, as the hat of it that
// works it; which one that is changes as the flight goes from sector to sector, the strip stays. A leaf but for the store.

import { combinesNeighbours, facilityOfPosition, roleOf, sectionsOf } from '../efsp/facility-topology.js';
import { flightHats, flightRecord, openRequestsFor, sectionAt } from './flight-store.js';

/** What the hats of one bay have in common. */
function bayKey(hat) {
  const facility = facilityOfPosition(hat);
  return combinesNeighbours(facility) ? [facility, roleOf(hat), ...sectionsOf(hat)].join('/') : hat;
}

/** A bay of several is named by its Facility, with the role where that Facility has another such bay. */
function nameOf(key, hats, shared) {
  if (hats.length === 1) return hats[0];
  const facility = facilityOfPosition(hats[0]);
  const alone = shared.filter(([, other]) => facilityOfPosition(other[0]) === facility).length === 1;
  return alone ? facility : [facility, roleOf(hats[0])].filter(Boolean).join(' ');
}

/**
 * @param {string[]} hats
 * @returns {{ key: string, name: string, hats: string[], sections: string[] }[]} in the order of their first hats
 */
export function baysOf(hats) {
  const byKey = new Map();
  for (const hat of hats) { const key = bayKey(hat); byKey.set(key, [...(byKey.get(key) ?? []), hat]); }
  const shared = [...byKey].filter(([, own]) => own.length > 1);
  return [...byKey].map(([key, own]) => ({ key, name: nameOf(key, own, shared), hats: own, sections: sectionsOf(own[0]) }));
}

/** This session's bays. */
export const shownBays = () => baysOf(flightHats());

/** The hats of the bay `hat` is in, itself among them; [] for one this session has not. */
export const bayHats = (hat) => shownBays().find(b => b.hats.includes(hat))?.hats ?? [];

/**
 * The hat of `hats` a flight's strip is worked as: the one it is offered or pointed out to, the one that holds it, the one
 * whose strip is selected already, the one whose frequency it is on, then the ones that show it undimmed.
 * @param {{ id, hat }|null} [selected]
 * @returns {string|null} null when none of them shows it
 */
export function stripHat(id, hats, selected = null) {
  const seers = hats.filter(h => sectionAt(id, h));
  if (seers.length < 2) return seers[0] ?? null;
  const { control, frequency } = flightRecord(id).facts;
  const asked = openRequestsFor(id).map(r => r.to);
  const ranks = [h => asked.includes(h), h => control.values.holder === h, h => selected?.id === id && selected.hat === h,
    h => frequency.values.position === h, h => !sectionAt(id, h).dimmed, () => true];
  for (const rank of ranks) { const hat = seers.find(rank); if (hat) return hat; }
  return null;
}

/** Whom the strip that stood at `hat` is worked as now, in the same bay; null when it left the bay. */
export const hatInBay = (id, hat) => stripHat(id, bayHats(hat));
