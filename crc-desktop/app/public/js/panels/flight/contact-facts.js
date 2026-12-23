'use strict';

// What a strip gives the scope (STATE-MODEL-PLAN-S3 Task 11): the assigned values, code, remarks and colour for the data
// block of its contact, which contact is the selected strip's, and the way its flight goes. The scope reads it
// (geojson.js, atc-scope.js); the text of the block is track-label.js's.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { factText, routeText, routeWords } from './fact-text.js';
import { flightHats, flightRecord, itemsOf, openRequestsFor, relationsOf, sectionAt, viewMarksAt } from './flight-store.js';
import { selectedStrip } from './selection.js';
import { scopeMarkOf } from './strip-marks.js';

const feet = (hundreds) => (hundreds === null ? null : hundreds * 100);

function assignedOf({ vertical, lateral }) {
  const { alt, lo, hi } = vertical.values;
  const { heading } = lateral.values;
  return { altFt: feet(alt), altBlock: lo === null ? null : { lowFt: feet(lo), highFt: feet(hi) },
    hdg: Number.isFinite(heading) ? heading : null };
}

/**
 * The hat whose strip of the flight a click on the scope means: the one it is offered or pointed out to, the one that
 * holds it, the one whose strip is selected already, then the ones that show it undimmed.
 * @returns {string|null} null when none of this controller's hats shows it
 */
export function hatOf(record) {
  const hats = flightHats().filter(h => sectionAt(record.id, h));
  const asked = openRequestsFor(record.id).map(r => r.to);
  const at = selectedStrip();
  const ranks = [h => asked.includes(h), h => record.facts.control.values.holder === h,
    h => at?.id === record.id && at.hat === h, h => !sectionAt(record.id, h).dimmed, () => true];
  for (const rank of ranks) { const hat = hats.find(rank); if (hat) return hat; }
  return null;
}

/** @param {object|null} record the contact's flight, or null */
export function contactFacts(record) {
  if (!record) return { assigned: null, assignedCode: null, remarks: '', highlight: null, flightMark: '', speedText: '' };
  const marks = viewMarksAt(facilityOfPosition(hatOf(record)), record.id);
  return { assigned: assignedOf(record.facts), assignedCode: record.beacon, remarks: marks?.remarks ?? '', highlight: marks?.colour ?? null,
    flightMark: scopeMarkOf(record.facts), speedText: factText('speed', record) };
}

/** Where the flight goes: the fix it was sent direct to ('' without), its destination, and the names along its route. */
export function goingOf(record) {
  const { lateral, clearance } = record.facts;
  const destination = clearance.values.destination ?? record.filed?.destination ?? '';
  return { direct: lateral.values.fix ?? '', destination, names: [record.filed?.departure, ...routeWords(record), destination].filter(Boolean) };
}

/** The flight's last point-out request when it was refused, or null: a refused request is only in the history. */
function refusedPointOut(id) {
  const last = itemsOf(id).flatMap(i => i.changes).filter(c => c.ref.type === 'request' && c.to?.relation?.kind === 'pointOut').at(-1);
  return last?.to.state === 'REFUSED' ? last.to : null;
}

/** What atc-relation.js reads beside the record. */
export function aroundOf(record) {
  if (!record) return {};
  return { requests: [...openRequestsFor(record.id), refusedPointOut(record.id)].filter(Boolean), relations: relationsOf(record.id) };
}

const selectedRecord = () => { const at = selectedStrip(); return at && flightRecord(at.id); };

/** The selected strip's contact, or null. */
export const selectedTrack = () => selectedRecord()?.bindings.track ?? null;

/** The names along the selected strip's route, from its departure to its destination. */
export const selectedRoute = () => { const r = selectedRecord(); return r ? routeText(r).split(' ').filter(Boolean) : []; };
