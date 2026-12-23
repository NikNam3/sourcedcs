'use strict';

// Asking a controller for Positions they hold (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §7): one ask per holder,
// open until the holder answers, either side leaves or the Positions are no longer the holder's. A given Position goes from
// Primary to Primary in one step (position-store.js give), with what would be cut off from the rest of the holder's
// (connected.js cutOff). In memory only, as the sign-ons are.

const { isConnected, cutOff } = require('./connected');
const { no } = require('../wire/refusals');

/** Why `positions` may not be held together at `facilityId`, or null. Judges what is asked for, also where it makes an Observer. */
function connectionRefusal(directory, facilityId, positions) {
  return isConnected(directory.combinesWith(facilityId), positions) ? null
    : no('NOT_ADJACENT', `${positions.join(' ')} do not hang together`);
}

/**
 * @param {{ directory: object, positionStoreFor: (facilityId: string) => object }} deps
 * @returns {{ ask, answer, prune, leave, of }} `ask` and `answer` return null or a refusal
 */
function createPositionAsks({ directory, positionStoreFor }) {
  let open = []; // { id, facilityId, from, fromName, to, positions }
  let made = 0;

  /** What goes along with `ask`: worked out at every look, since the holder may sign on and off meanwhile. */
  const alongOf = (a) => cutOff(directory.combinesWith(a.facilityId), positionStoreFor(a.facilityId).signedOnBy(a.to), a.positions);

  /** `who` asks for `positions` at the Facility, in place of what they asked for there before; none: they withdraw it. */
  function ask(who, name, facilityId, positions) {
    const store = positionStoreFor(facilityId);
    const holders = new Map();
    for (const p of positions) {
      const holder = store.heldBy(p);
      if (holder === null) return no('VALIDATION_ERROR', `${p} is free: sign on to it`);
      if (holder === who) return no('VALIDATION_ERROR', `${p} is yours`);
      holders.set(holder, [...(holders.get(holder) ?? []), p]);
    }
    if (positions.length) {
      const apart = connectionRefusal(directory, facilityId, [...new Set([...store.signedOnBy(who), ...positions])]);
      if (apart) return apart;
    }
    leave(who, facilityId);
    for (const [to, theirs] of holders) open.push({ id: `ask-${++made}`, facilityId, from: who, fromName: name, to, positions: theirs });
    return null;
  }

  /** The holder's answer. @returns {{ refusal } | { gave: [string, string]|null }} who gave to whom */
  function answer(who, askId, word) {
    prune();
    const a = open.find(x => x.id === askId);
    if (!a) return no('NOT_FOUND', 'that request is over');
    if (a.to !== who) return no('NOT_HOLDING_POSITION', `${a.positions.join(' ')}: not yours to give`);
    if (word === 'GIVE') {
      const store = positionStoreFor(a.facilityId);
      const goes = [...a.positions, ...alongOf(a)];
      const apart = connectionRefusal(directory, a.facilityId, [...new Set([...store.signedOnBy(a.from), ...goes])]);
      if (apart) return apart;
      store.give(goes, a.to, a.from, a.fromName);
    }
    open = open.filter(x => x !== a);
    return { gave: word === 'GIVE' ? [a.to, a.from] : null };
  }

  /** Takes out of every ask what is no longer its holder's. */
  function prune() {
    open = open.map(a => ({ ...a, positions: a.positions.filter(p => positionStoreFor(a.facilityId).primaryOf(p) === a.to) }))
      .filter(a => a.positions.length);
  }

  /** `who` asks for nothing any more, at one Facility or at all. */
  function leave(who, facilityId = null) {
    open = open.filter(a => a.from !== who || (facilityId !== null && a.facilityId !== facilityId));
  }

  return {
    ask, answer, prune, leave,
    /** The asks `who` made or has to answer, as the wire carries them. */
    of: (who) => open.filter(a => a.from === who || a.to === who)
      .map(a => ({ id: a.id, facilityId: a.facilityId, from: a.from, to: a.to, positions: [...a.positions], along: alongOf(a) })),
  };
}

module.exports = { createPositionAsks, connectionRefusal };
