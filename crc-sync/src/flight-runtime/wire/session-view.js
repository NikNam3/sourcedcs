'use strict';

// What one session is sent (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.1, §5.7, §6.1; questions.md
// Q9, Q27). A session holds hats (staffing.hatsOf); its view is computed from the store's world, never stored apart:
//   flights   a flight is shown when one of the hats is a party of it (visibility.js partiesOf, "party by the facts")
//             and that hat's Facility has not dismissed it (Q27: the dismissal is applied here, above partiesOf). Each
//             record carries the plan link's `filed` block and `planNote` (Task 11; ADR 0175 §4), and `altMark`, ERAM's
//             field B character between the assigned altitude and the bound track's Mode C (altitude-mark.js; S4 Task 8),
//             and, to a session one of whose hats holds its control, `probe` (the airspace probe's `{ airspace, minutes }`,
//             probe-view.js; S4 Task 17) or null. `ahead` is its next fix and whose airspace comes next
//             (ahead-view.js), null with no track. One without a radar return has `coast`, `{ state: 'CST'|'LIST', at, contact }`:
//             since when, and the contact its label is drawn at (tracker/index.js; docs/adr/0213)
//   places    every place of the fields of the hats' Facilities (Q9; directory fieldsOfFacility): the field, its
//             runways and their ends; and of the ships they work: the ship and her catapults (ship-view.js)
//   shipAircraft  the aircraft at those ships, and among the flights the ones they fly as (ship-view.js; ADR 0220)
//   relations every relation in force (its module still has an end step for it, as end.js and visibility.js read it)
//             with a shown flight, a shown place or one of the hats as a party (DES §5.5)
//   requests  every open request on a shown subject (DES §5.4)
//   views     the marks of the hats' Facilities on the shown flights (DES §5.1 View; store.views)
//   sections  per shown flight, per hat that sees it: sectionOf (Task 5) over the hat's file list; a flight a hat's
//             list does not place has no entry there (the record is still sent: the hat is a party)
//   options   per shown subject, per hat: optionsFor (Task 6) with the session's real hats
//   items     the last ITEMS_PER_SUBJECT items of each shown subject (store.items), each once, oldest first, each
//             keeping only the changes the session is shown (item-scope.js)
// Every list is in id order (requests.js compareIds), so two equal worlds give equal views.

const { codeOf } = require('../../flight/world-reads.js');
const { partiesOf } = require('../../flight/visibility.js');
const { sectionOf } = require('../../flight/sections.js');
const { optionsFor } = require('../../flight/options.js');
const { PLACE_FACTS } = require('../../flight/facts/index.js');
const { RELATIONS } = require('../../flight/relations/index.js');
const { isOpen, compareIds } = require('../../flight/requests.js');
const { scopedItem } = require('./item-scope.js');
const { shipPlaces, shipAircraftShown, flightsAtShips } = require('./ship-view.js');
const { altitudeMark } = require('./altitude-mark.js');

const SERVER_ONLY = Object.freeze(Object.values(PLACE_FACTS).filter(f => f.isServerOnly).map(f => f.name));

const ITEMS_PER_SUBJECT = 50;

const byId = (a, b) => compareIds(a.id, b.id);
/** An entry the diff compares: the object and its JSON, made once. */
const entryOf = (obj) => ({ obj, json: JSON.stringify(obj) });
const tableOf = (list) => new Map([...list].sort(byId).map(o => [o.id, entryOf(o)]));

/** The relation is in force: its module still has an end step for one of its flights. */
function inForce(rel) {
  const first = rel.parties.find(p => typeof p.flightId === 'string');
  return Boolean(first) && RELATIONS[rel.kind].onFlightEnded(rel, first.flightId) !== null;
}

/** The places of `fieldId`: the field, its runway ends and the runways all of whose ends are its. */
function placesOfField(world, directory, fieldId) {
  const ends = new Set(directory.endsOfField(fieldId));
  return Object.values(world.places).filter(p => p.id === fieldId
    || (p.placeKind === 'runwayEnd' && ends.has(p.id))
    || (p.placeKind === 'runway' && Array.isArray(p.values?.ends) && p.values.ends.length > 0 && p.values.ends.every(e => ends.has(e))));
}

/**
 * The hats that see flight `id` (see the head): a party whose Facility has not dismissed it. Empty for an id that is no
 * flight. The flight wire also asks it for one flight (a view write, a refusal's scope: end review R3b M2).
 * @param {{ now: number, lookups }} ctx
 */
function hatsSeeing(world, id, hats, marks, directory, ctx) {
  if (!Object.hasOwn(world.flights, id)) return [];
  const parties = partiesOf(world, id, ctx);
  return hats.filter(h => parties.includes(h) && marks[directory.facilityOf(h)]?.[id]?.dismissed !== true);
}

const withoutServerOnly = (facts) => (SERVER_ONLY.some(n => Object.hasOwn(facts, n)) ? Object.fromEntries(Object.entries(facts).filter(([n]) => !SERVER_ONLY.includes(n))) : facts);
const sentOf = (place) => ({ ...place, facts: withoutServerOnly(place.facts) });

/** flightId -> the hats that see it. */
function seersOf(world, hats, marks, directory, ctx) {
  const out = new Map();
  for (const id of Object.keys(world.flights)) {
    const seers = hatsSeeing(world, id, hats, marks, directory, ctx);
    if (seers.length) out.set(id, seers);
  }
  return out;
}

/**
 * @param {{ world, hats: string[], marks: object, lookups, now: number, directory, planLink }} q `marks` is
 *   store.views(); `planLink` answers filedOf(flightId) and planNoteOf(flightId); `probeOf(world, flightId)` the airspace
 *   probe, `aheadOf(world, flightId)` where it goes next, `coastOf(flightId)` its track without a return, `listRowsOf(world, hats, hasStrip)` the
 *   rows of the lists on the map (../lists/list-rows.js) (all optional: null)
 * @returns {object} View: `{ hats, records, places, shipAircraft, relations, requests, ways` (each Map id -> { obj, json }) `, views, sections,
 *   options, subjects` (the ids of the flights, places and ship aircraft shown) `}`
 */
function sessionView(q) {
  const { world, hats, marks, directory, planLink } = q;
  const ctx = { now: q.now, lookups: q.lookups };
  const seers = seersOf(world, hats, marks, directory, ctx);
  const flights = [...new Set([...seers.keys(), ...flightsAtShips(world, hats, directory)])].map(id => world.flights[id]);
  const probeOf = (f) => (q.probeOf && hats.includes(f.facts.control?.values?.holder) ? q.probeOf(world, f.id) : null);
  // A coasting track reports no altitude to mark (JO 7110.311B 5-1-6 b)
  const reporting = (id) => { const t = q.lookups.track(id); return t?.coasting ? null : t; };
  const recordOf = (f) => {
    const coast = q.coastOf ? q.coastOf(f.id) : null;
    return { ...f, beacon: codeOf(f), filed: planLink.filedOf(f.id), planNote: planLink.planNoteOf(f.id), altMark: altitudeMark(f, reporting(f.id)),
      probe: probeOf(f), ahead: q.aheadOf ? q.aheadOf(world, f.id) : null, ...(coast ? { coast } : {}) };
  };
  const records = tableOf(flights.map(recordOf));
  const facilities = [...new Set(hats.map(h => directory.facilityOf(h)).filter(Boolean))];
  const fieldIds = [...new Set(facilities.flatMap(f => directory.fieldsOfFacility(f)))];
  const shown = [...fieldIds.flatMap(f => placesOfField(world, directory, f)), ...shipPlaces(world, hats, directory, q.lookups)];
  const places = tableOf([...new Map(shown.map(p => [p.id, sentOf(p)])).values()]);
  const shipAircraft = tableOf(shipAircraftShown(world, hats, directory));
  const subjects = new Set([...records.keys(), ...places.keys(), ...shipAircraft.keys()]);

  const touches = (p) => (p.flightId && subjects.has(p.flightId)) || (p.positionId && hats.includes(p.positionId));
  const relations = tableOf(Object.values(world.relations).filter(r => inForce(r) && r.parties.some(touches)));
  const requests = tableOf(Object.values(world.requests).filter(r => isOpen(r) && subjects.has(r.subjectId)));

  const views = {};
  for (const fac of facilities) {
    for (const id of records.keys()) {
      const m = marks[fac]?.[id];
      if (m) (views[fac] ??= {})[id] = m;
    }
  }
  const sections = {};
  for (const [id, list] of seers) {
    for (const hat of list) {
      const s = sectionOf(world, id, hat, ctx, directory.sectionsOf(hat));
      if (s) (sections[id] ??= {})[hat] = s;
    }
  }
  const options = {};
  for (const id of subjects) {
    for (const hat of hats) {
      const o = optionsFor(world, id, hat, hats, ctx);
      if (o) (options[id] ??= {})[hat] = places.has(id) ? withoutServerOnly(o) : o;
    }
  }
  const ways = tableOf(q.listRowsOf ? q.listRowsOf(world, hats, id => records.has(id)) : []);
  return { hats: [...hats], records, places, shipAircraft, relations, requests, ways, views, sections, options, subjects };
}

/** The last ITEMS_PER_SUBJECT items of each subject `view` shows, each once, oldest first, scoped (item-scope.js). */
function recentItems(view, itemsOf) {
  const out = new Map();
  for (const id of view.subjects) for (const it of itemsOf(id).slice(-ITEMS_PER_SUBJECT)) out.set(it.id, it);
  return scope([...out.values()], view);
}

/**
 * The items a delta carries, scoped to `next` (item-scope.js): the change's own items with a change the session is
 * shown, and the recent items of every subject it is shown now and was not before.
 */
function deltaItems(changeItems, prev, next, itemsOf) {
  const out = new Map(changeItems.map(it => [it.id, it]));
  const fresh = [...next.subjects].filter(id => !prev.subjects.has(id));
  for (const id of fresh) for (const it of itemsOf(id).slice(-ITEMS_PER_SUBJECT)) out.set(it.id, it);
  return scope([...out.values()], next);
}

/** The items as the view's session may see them, oldest first, those with nothing left dropped. */
function scope(items, view) {
  return items.map(it => scopedItem(it, view)).filter(Boolean).sort(byId);
}

module.exports = { ITEMS_PER_SUBJECT, sessionView, hatsSeeing, recentItems, deltaItems };
