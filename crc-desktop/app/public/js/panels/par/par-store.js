'use strict';

// The PAR picture this session holds (crc-sync src/par/wire.js, docs/adr/0190): the last `par-picture` frame and when it came;
// and what each open PAR panel shows, the controller's picks there (an approach, a flight). A leaf: it imports nothing.
//
// The picks are kept as ids. Which approach and flight are shown is par-model.js's `shownApproach` / `shownFlight`. A pick
// whose approach left the picture (signed off there) is over: it does not take the scopes when that PAR is worked again.

let _approaches = [];
let _receivedAt = null;
const _panels = new Set(); // the open panels' picks

/** A frame arrived (`receivedAt` the local wall time, for the plot age between frames). An empty frame clears the picture. */
export function applyParPicture(frame, receivedAt) {
  _approaches = Array.isArray(frame?.approaches) ? frame.approaches : [];
  _receivedAt = _approaches.length ? receivedAt : null;
  for (const p of _panels) if (!_approaches.some(a => a.id === p.approach)) p.approach = null;
}

/** @returns {{ approaches: object[], receivedAt: number|null }} */
export function parPicture() { return { approaches: _approaches, receivedAt: _receivedAt }; }

/** Forgets the picture, not the picks (a reconnect: the next frame says it again, or there is none for this session any more). */
export function clearParPicture() { _approaches = []; _receivedAt = null; }

/**
 * One panel's picks. `approach`, `flight`: as the controller made them; `shown`: the approach its scopes show now.
 * `others()`: the approaches the other panels show, for par-model.js shownApproach.
 */
export function openParPicks() {
  const picks = {
    approach: null, flight: null, shown: null,
    pickApproach(id) { picks.approach = id ?? null; picks.flight = null; },
    pickFlight(id) { picks.flight = id ?? null; },
    others() {
      const all = [..._panels], before = all.indexOf(picks);
      const rest = all.filter(p => p !== picks && p.shown);
      return { shown: rest.map(p => p.shown), taken: rest.filter(p => p.approach === p.shown || all.indexOf(p) < before).map(p => p.shown) };
    },
    close() { _panels.delete(picks); },
  };
  _panels.add(picks);
  return picks;
}
