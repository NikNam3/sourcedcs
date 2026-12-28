'use strict';

// What a strip gives the scope (STATE-MODEL-PLAN-S3 Task 11): the assigned values, code, remarks and colour for the data
// block of its contact, and which contact is the selected strip's. The scope reads it
// (geojson.js, atc-scope.js); the text of the block is track-label.js's.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { factText } from './fact-text.js';
import { flightHats, flightRecord, itemsOf, openRequestsFor, relationsOf, sectionAt, viewMarksAt } from './flight-store.js';
import { selectedStrip } from './selection.js';
import { stripHat } from './strip-bays.js';
import { isOnFrequencyOf, rulesMarkOf, scopeMarkOf } from './strip-marks.js';

const feet = (hundreds) => (hundreds === null ? null : hundreds * 100);

/** The assigned altitude and heading. */
export function assignedOf({ vertical, lateral }) {
  const { alt, lo, hi } = vertical.values;
  const { heading } = lateral.values;
  return { altFt: feet(alt), altBlock: lo === null ? null : { lowFt: feet(lo), highFt: feet(hi) },
    hdg: Number.isFinite(heading) ? heading : null };
}

/**
 * The hat whose strip of the flight a click on the scope means (strip-bays.js stripHat).
 * @returns {string|null} null when none of this controller's hats shows it
 */
export const hatOf = (record) => stripHat(record.id, flightHats(), selectedStrip());

/** @param {object|null} record the contact's flight, or null */
export function contactFacts(record) {
  if (!record) return { assigned: null, assignedCode: null, remarks: '', highlight: null, flightMark: '', rulesMark: '', speedText: '', onFrequency: false };
  const marks = viewMarksAt(facilityOfPosition(hatOf(record)), record.id);
  // an empty mark: how it stands to the assigned altitude says nothing now (crc-sync wire/altitude-mark.js)
  const assigned = { ...assignedOf(record.facts), noTrend: record.altMark === '' };
  return { assigned, assignedCode: record.beacon, remarks: marks?.remarks ?? '', highlight: marks?.colour ?? null,
    flightMark: scopeMarkOf(record.facts), rulesMark: rulesMarkOf(record.facts), speedText: factText('speed', record), onFrequency: isOnFrequencyOf(record, flightHats()) };
}

/** The flight's destination, or ''. */
export const destinationOf = (record) => record.facts.clearance.values.destination ?? record.filed?.destination ?? '';

/** `outbound`, `inbound` or `transit`: the strip section the server has the flight in for this controller; '' without one. */
export const flowOf = (record) => (record && sectionAt(record.id, hatOf(record))?.section) || '';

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
