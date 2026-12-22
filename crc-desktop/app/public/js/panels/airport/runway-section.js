'use strict';

// The airport panel's RUNWAY section (V26-PLAN-4A step 9, docs/adr/0189): the field's runway ends in use, as the strips
// panel's header shows them (strip-marks.js runwayChip), with the wind on the first landing end. Open: every end as the
// header's chip (head-view.js runwayChipElement: a button opening runway-menu.js where a hat may change it), and the
// wind on it. Amber when no end is in use or a chip is amber.

import { element } from '../flight/element.js';
import { endName } from '../flight/fact-text.js';
import { runwayChipElement, runwayEnds } from '../flight/head-view.js';
import { openRunwayMenu } from '../flight/runway-menu.js';
import { runwayChip } from '../flight/strip-marks.js';
import { observationOf } from './airport-state.js';
import { airportSection } from './section.js';
import { endWind } from './weather-text.js';

const inUse = (end) => !!end.facts.runwayUse && end.facts.runwayUse.state !== 'NONE';
const lands = (end) => inUse(end) && end.facts.runwayUse.state !== 'DEPARTURES';

/** The field's ends, each with its runway and its name (`05`). */
export function fieldEnds(field) {
  return runwayEnds().filter(e => e.end.id.startsWith(`${field}/`)).map(e => ({ ...e, name: endName(e.end.id) }));
}

/** @returns {string|null} the field's first landing end in use (`LTAG/23`): the map's extended centreline */
export function landingEnd(field) {
  return fieldEnds(field).find(e => lands(e.end))?.end.id ?? null;
}

function endRow(e, wind) {
  const row = element('div', 'ap-end');
  row.append(runwayChipElement(e, 'ap-chip', openRunwayMenu), element('span', 'ap-x', wind ? endWind(wind, e.end.id)?.text ?? '' : ''));
  return row;
}

/** @param {string} field the field's ICAO @param {{ open: boolean, onToggle }} ui */
export function runwaySection(field, ui) {
  const ends = fieldEnds(field);
  const wind = observationOf(field)?.wind ?? null;
  const used = ends.filter(e => inUse(e.end));
  const chips = used.map(e => runwayChip(e.end, e.runway, e.name));
  const landing = used.find(e => lands(e.end));
  const crossing = landing && wind ? endWind(wind, landing.end.id) : null;
  return airportSection('rwy', 'RUNWAY', {
    ...ui,
    value: chips.length ? chips.map(c => c.text).join(' · ') : 'NO RUNWAY IN USE',
    extra: crossing ? crossing.text : '',
    tone: chips.length === 0 || chips.some(c => c.tone) ? 'attn' : '',
    detail: () => {
      const box = element('div', 'ap-sd');
      box.append(...ends.map(e => endRow(e, wind)));
      return [box];
    },
  });
}
