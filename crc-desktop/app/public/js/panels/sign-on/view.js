'use strict';

// How each Position and place stands for this controller, for the map and the column alike. Pure.
//   'mine'   picked                        'part'  (a place) some of it picked
//   'asked'  held by someone, to be asked for or asked for     'other'  held by someone else
//   'no'     may not be added now, or not be left out          'free'
// `c` is what is picked: { draft, asked, answers, holderOf } (picks.js).

export function positionState(facilityId, positionId, c) {
  if ((c.draft[facilityId] ?? []).includes(positionId)) return 'mine';
  if (c.asked.has(positionId)) return 'asked';
  if (c.holderOf(positionId)) return 'other';
  const answer = c.answers[facilityId];
  return !answer || answer.addable.includes(positionId) ? 'free' : 'no';
}

/** May a click change it? What is picked may be stuck: without it the rest would not hang together. */
export function isStuck(facilityId, positionId, c) {
  const answer = c.answers[facilityId];
  return !!answer && (c.draft[facilityId] ?? []).includes(positionId) && !answer.droppable.includes(positionId);
}

export function placeState(place, c) {
  const states = place.positions.map(p => positionState(place.facilityId, p, c));
  if (states.every(s => s === 'mine')) return 'mine';
  if (states.includes('mine')) return 'part';
  if (states.includes('asked')) return 'asked';
  if (states.every(s => s === 'other')) return 'other';
  return states.includes('free') ? 'free' : 'no';
}

/** `positions` by place, a sector's layers together: `{ text, detail, short, facilityId, positions }`; `short` is for a line of them. */
export function groupedByPlace(places, positions) {
  return places.flatMap((place) => {
    const own = place.positions.filter(p => positions.includes(p));
    const { facilityId } = place;
    if (place.kind !== 'AIRSPACE') return own.map(p => ({ text: p, detail: place.id, short: p, facilityId, positions: [p] }));
    if (!own.length) return [];
    const letters = own.length === place.positions.length ? [] : place.layers.filter(l => own.includes(l.positionId)).map(l => l.letter);
    return [{ text: place.id, detail: letters.join(' '), short: place.id + letters.join(''), facilityId, positions: own }];
  });
}

/** `LTAA14 LTAA15L AP` */
export const namesOf = (places, positions) => groupedByPlace(places, positions).map(g => g.short).join(' ');
