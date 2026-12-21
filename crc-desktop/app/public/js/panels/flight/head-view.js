'use strict';

// The panel's header (STATE-MODEL-PLAN-S3 Task 8): the Positions the server covers with this session, the runway ends of
// their Facilities, FILE where one of them may file a stereo plan (crc-sync DES-STEREO §5), and `+` where one may make a strip. A runway end is amber when a departure off it needs a
// release or its runway is not open; it is a button where one of the hats may change either.

import { mayCreate, mayFile } from '../efsp/facility-topology.js';
import { element } from './element.js';
import { endName } from './fact-text.js';
import { flightHats, flightPlaces, optionsAt } from './flight-store.js';
import { runwayChip } from './strip-marks.js';

/** The runway ends shown, each with the runway it is one end of. */
export function runwayEnds() {
  const places = flightPlaces();
  const runways = places.filter(p => p.placeKind === 'runway');
  const ends = places.filter(p => p.placeKind === 'runwayEnd');
  const several = new Set(ends.map(e => e.id.split('/')[0])).size > 1;
  return ends.map(end => ({ end, runway: runways.find(r => r.values.ends.includes(end.id)) ?? null, name: several ? end.id.replace('/', ' ') : endName(end.id) }));
}

/** The hats of this session that may change something on this place. */
export function writersOf(placeId, hats) {
  return hats.filter(hat => Object.values(optionsAt(placeId, hat) ?? {}).some(o => o.writable === true));
}

/**
 * A runway end's chip (strip-marks.js runwayChip): a button where one of this session's hats may change the end or its
 * runway, else a label. The strips panel's header and the airport panel's RUNWAY section both draw it.
 * @param {{ end, runway, name }} e @param {string} cls @param {(end, runway, name, anchor) => void} onOpen
 */
export function runwayChipElement({ end, runway, name }, cls, onOpen) {
  const { text, tone } = runwayChip(end, runway, name);
  const writable = [end, runway].some(p => p && writersOf(p.id, flightHats()).length > 0);
  const chip = element(writable ? 'button' : 'span', [cls, tone].filter(Boolean).join(' '), text, `runway ${name}`);
  chip.dataset.runwayEnd = end.id;
  if (writable) chip.addEventListener('click', () => onOpen(end, runway, name, chip));
  return chip;
}

/** @param {HTMLElement} head @param {{ runway: (end, runway, name, anchor) => void, file: (anchor) => void, add: (anchor) => void }} on */
export function renderHead(head, on) {
  const hats = flightHats();
  const chips = runwayEnds().map(e => runwayChipElement(e, 'strips-runway', on.runway));
  head.replaceChildren(element('span', 'strips-hats', hats.join(' ')), ...chips);
  const button = (className, text, title, open) => {
    const b = element('button', className, text, title);
    b.addEventListener('click', () => open(b));
    head.append(b);
  };
  if (hats.some(mayFile)) button('strips-file', 'FILE', 'file a stereo flight plan', on.file);
  if (hats.some(mayCreate)) button('strips-add', '+', 'new strip', on.add);
}
