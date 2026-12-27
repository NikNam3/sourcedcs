'use strict';

// The columns of the flight lists as data, with EuroScope's codes: the header, its width in characters, what it says of a row, and what it sorts by when
// that is not its text. `field`: the value a click on it changes (panels/flight/contact-values.js). A row is flight-rows.js's. Pure.

import { clearedLevel, trend } from '../maps/center-label.js';
import { assignedOf, destinationOf } from '../panels/flight/contact-facts.js';
import { approachTypeText, releaseText, rulesText, runwayText, statusRank, statusText, zulu } from '../panels/flight/fact-text.js';
import { atcAltitude } from '../track-label.js';

const NO_TIME = '--:--';
const clock = (at) => { const hhmm = zulu(at); return `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`; };
const time = (said) => (!said ? '' : Number.isFinite(said.at) ? clock(said.at) : NO_TIME);
const at = (said) => said?.at ?? null;
const levelNow = (r) => { const level = r.track && !r.track.coast ? atcAltitude(r.track) : ''; return level && level + trend(r.fpm); };
const entryTime = ({ enters }) => (enters?.isInside ? '' : time(enters));
const exitTime = (r) => (r.exits ? time(r.exits) : r.isMine ? NO_TIME : '');

export const FLIGHT_COLUMNS = {
  cs: { head: 'C/S', width: 8, title: 'Callsign', text: (r) => r.flight.callsign },
  sts: { head: 'STS', width: 4, title: 'Where it is', text: (r) => statusText(r.flight), sort: (r) => statusRank(r.flight) },
  atyp: { head: 'ATYP', width: 4, title: 'Aircraft type', text: (r) => r.flight.aircraft.type ?? '' },
  w: { head: 'W', width: 1, title: 'Wake category', text: (r) => r.flight.aircraft.wake ?? '' },
  pssr: { head: 'PSSR', width: 4, title: 'Code it squawks', text: (r) => r.track?.ssr?.code ?? '' },
  assr: { head: 'ASSR', width: 4, title: 'Assigned code', text: (r) => r.flight.beacon ?? '' },
  afl: { head: 'AFL', width: 4, title: 'Level now', text: levelNow },
  cfl: { head: 'CFL', width: 7, title: 'Cleared level', field: () => 'vertical', text: (r) => clearedLevel(assignedOf(r.flight.facts), null, true) },
  rfl: { head: 'RFL', width: 3, title: 'Filed level', text: (r) => (r.flight.filed?.altitude ?? '').replace(/\D/g, '') },
  rwy: { head: 'RWY', width: 3, title: 'Runway', text: (r) => runwayText(r.flight) },
  rel: { head: 'REL', width: 4, title: 'Release', field: (r) => (r.isReleaseAsked ? 'release' : null), text: (r) => releaseText(r.flight, r.isReleaseAsked) },
  app: { head: 'APP', width: 4, title: 'Approach', field: () => 'approach', text: (r) => approachTypeText(r.flight) },
  copn: { head: 'COPN', width: 5, title: 'Fix where it comes in', text: (r) => r.enters?.fix ?? '' },
  etn: { head: 'ETN', width: 5, title: 'Time it comes in', text: entryTime, sort: (r) => (r.enters?.isInside ? -Infinity : at(r.enters)) },
  copx: { head: 'COPX', width: 5, title: 'Fix where it goes out', field: () => 'direct', text: (r) => r.exits?.fix ?? '' },
  etx: { head: 'ETX', width: 5, title: 'Time it goes out', text: exitTime, sort: (r) => at(r.exits) },
  nm: { head: 'NM', width: 3, title: 'Miles to fly', text: (r) => String(r.lands?.nm ?? '').padStart(3), sort: (r) => r.lands?.nm ?? null },
  eta: { head: 'ETA', width: 5, title: 'Time it lands', text: (r) => time(r.lands), sort: (r) => at(r.lands) },
  adep: { head: 'ADEP', width: 4, title: 'Departure', text: (r) => r.flight.filed?.departure ?? '' },
  ades: { head: 'ADES', width: 4, title: 'Destination', text: (r) => destinationOf(r.flight) },
  fr: { head: 'FR', width: 2, title: 'Flight rules', text: (r) => rulesText(r.flight) },
  si: { head: 'SI', width: 8, title: 'Next controller, or who has it', field: (r) => (r.offered ? 'callsign' : 'next'), text: (r) => r.sector },
};

/** What a click could change but holds nothing yet. */
export const EMPTY = '--';

/** What the row sorts by in a column: null for nothing to sort by. */
export function sortValue(key, row) {
  const { sort, text } = FLIGHT_COLUMNS[key];
  const value = sort ? sort(row) : text(row).trim();
  return value === '' ? null : value;
}
