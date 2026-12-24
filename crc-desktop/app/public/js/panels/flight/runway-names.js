'use strict';

// What a runway is called where the panel shows several fields (`LTAG 05`) or one (`05`), and what one types for it. Two
// fields may have the same runways, so with several shown a runway is never named without its field.

import { endName } from './fact-text.js';
import { flightPlaces } from './flight-store.js';

/** The field a runway or a runway end is of. */
export const fieldOfRunway = (id) => id.slice(0, id.indexOf('/'));

/** Has this session runways of more than one field? */
export const severalFields = () => new Set(flightPlaces().filter(p => p.placeKind === 'runwayEnd').map(p => fieldOfRunway(p.id))).size > 1;

/** @param {string} id a runway's or a runway end's */
export const runwayName = (id) => (severalFields() ? id.replace('/', ' ') : endName(id));

/** The word that means it at the start of a typed line (command-line-model.js). */
export const typedRunway = (id) => (severalFields() ? id : endName(id));
