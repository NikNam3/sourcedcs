'use strict';

// The panel's header (STATE-MODEL-PLAN-S3 Task 8): the Positions the server covers with this session, the runway ends of
// their Facilities, each field's together behind its name when there are several fields, FILE where one of them may file a
// stereo plan (crc-sync DES-STEREO §5), and `+` where one may make a strip. A runway end is amber when a departure off it needs a
// release or its runway is not open; it is a button where one of the hats may change either. The elements stay while
// nothing of it changed, so a click under way is not lost to a frame.

import { mayCreate, mayFile } from '../efsp/facility-topology.js';
import { element } from './element.js';
import { endName } from './fact-text.js';
import { flightHats, flightPlaces, optionsAt } from './flight-store.js';
import { fieldOfRunway, runwayName } from './runway-names.js';
import { shownBays } from './strip-bays.js';
import { runwayChip } from './strip-marks.js';

/** A bay of more Positions than this is said by its name and their number. */
const HATS_NAMED = 3;

/** The runway ends shown, each with the runway it is one end of. */
export function runwayEnds() {
  const places = flightPlaces();
  const runways = places.filter(p => p.placeKind === 'runway');
  return places.filter(p => p.placeKind === 'runwayEnd')
    .map(end => ({ end, runway: runways.find(r => r.values.ends.includes(end.id)) ?? null, name: runwayName(end.id) }));
}

/** The hats of this session that may change something on this place. */
export function writersOf(placeId, hats) {
  return hats.filter(hat => Object.values(optionsAt(placeId, hat) ?? {}).some(o => o.writable === true));
}

const mayChange = ({ end, runway }) => [end, runway].some(p => p && writersOf(p.id, flightHats()).length > 0);

/**
 * A runway end's chip (strip-marks.js runwayChip): a button where one of this session's hats may change the end or its
 * runway, else a label. The strips panel's header and the airport panel's RUNWAY section both draw it.
 * @param {{ end, runway, name }} e `name` as the chip says it @param {string} cls @param {(end, runway, anchor) => void} onOpen
 */
export function runwayChipElement({ end, runway, name }, cls, onOpen) {
  const { text, tone } = runwayChip(end, runway, name);
  const writable = mayChange({ end, runway });
  const chip = element(writable ? 'button' : 'span', [cls, tone].filter(Boolean).join(' '), text, `runway ${runwayName(end.id)}`);
  chip.dataset.runwayEnd = end.id;
  if (writable) chip.addEventListener('click', () => onOpen(end, runway, chip));
  return chip;
}

/** The runway ends by field: `[field, ends][]`. */
function byField(ends) {
  const fields = new Map();
  for (const e of ends) { const f = fieldOfRunway(e.end.id); fields.set(f, [...(fields.get(f) ?? []), e]); }
  return [...fields];
}

function airportElement([field, ends], named, onOpen) {
  const box = element('span', 'strips-airport');
  if (named) box.append(element('b', '', field));
  box.append(...ends.map(e => runwayChipElement({ ...e, name: endName(e.end.id) }, 'strips-runway', onOpen)));
  return box;
}

const hatsText = (bays) => bays.map(({ name, hats }) => (hats.length > HATS_NAMED ? `${name} (${hats.length})` : hats.join(' '))).join(' ');

const _drawn = new WeakMap(); // head -> what it shows

/** @param {HTMLElement} head @param {{ runway: (end, runway, anchor) => void, file: (anchor) => void, add: (anchor) => void }} on */
export function renderHead(head, on) {
  const hats = flightHats();
  const ends = runwayEnds();
  const says = JSON.stringify([hats, hatsText(shownBays()), hats.some(mayFile), hats.some(mayCreate),
    ends.map(e => [e.end.id, e.runway?.id, runwayChip(e.end, e.runway, e.name), mayChange(e)])]);
  if (_drawn.get(head) === says) return;
  _drawn.set(head, says);
  const fields = byField(ends);
  head.replaceChildren(element('span', 'strips-hats', hatsText(shownBays()), hats.join(' ')), ...fields.map(f => airportElement(f, fields.length > 1, on.runway)));
  const button = (className, text, title, open) => {
    const b = element('button', className, text, title);
    b.addEventListener('click', () => open(b));
    head.append(b);
  };
  if (hats.some(mayFile)) button('strips-file', 'FILE', 'file a stereo flight plan', on.file);
  if (hats.some(mayCreate)) button('strips-add', '+', 'new strip', on.add);
}
