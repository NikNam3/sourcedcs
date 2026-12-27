'use strict';

// The strips of a controller who works several sectors (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §5), once a
// second, in the Facilities whose file says which Positions combine (`combinesWith`). It keeps nothing: what is due is read from
// the strips, the tracks and who is signed on.
//   moves on     a flight held by one of the sectors and flying in another of the same controller's goes there: a handoff as
//                that controller would type it, which grants itself (flight/engine/derive.js). So it stands in the history and
//                the flight goes through each Position (H283). The pilot stays on the frequency. One with an open offer waits
//                for its answer. Only from sector to sector: into the approach they work too it goes by their own word (human, 2026-12-27).
//   is sent on   a flight held by one sector and on the frequency of another that somebody else works now (given, dropped, signed
//                off): the combination it was in is over, and the pilot is sent to the holder's frequency (7110.65 2-1-17). It is
//                the world's, not typed: a controller's word would count as heard at once.
// After a restart every Position looks empty until its controller is back, so nothing is done before the sign-on grace is over.

const { isOpen } = require('../flight/requests.js');
const { destinationFieldOf } = require('../flight/world-reads.js');
const { createWorldApplier } = require('./world-inputs.js');

/**
 * @param {{ store: { world(), apply(input) }, commands: { enter }, lookupsFor: (world) => object, directory: { facilityOf, combinesWith },
 *   staffing: { holderHats(pos): string[] }, graceOver: () => boolean, log: { warn } }} d
 * @returns {{ tick(): void }}
 */
function createOwnSectors({ store, commands, lookupsFor, directory, staffing, graceOver, log }) {
  const sender = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'frequency after a combination ended' });
  const isSector = (pos) => pos !== null && (directory.combinesWith(directory.facilityOf(pos)) ?? null) !== null;

  function moveOn(flight, hats, offered) {
    const { holder } = flight.facts.control.values;
    if (hats.length < 2 || offered.has(flight.id)) return;
    const world = store.world();
    const lookups = lookupsFor(world);
    const next = lookups.routes(holder, flight.id, destinationFieldOf(world, flight.id, lookups)).find(r => r.to !== holder && hats.includes(r.to) && isSector(r.to));
    if (next) commands.enter({ hat: holder, sessionHats: hats, subjectId: flight.id, text: `HO ${next.to}` });
  }

  /** The input that sends the pilot to the holder's frequency, or null when they are where they belong. */
  function sentOn({ id, facts: { control, frequency } }, hats) {
    const { holder } = control.values;
    const on = frequency.values.position;
    if (frequency.state !== 'ON_FREQUENCY' || on === null || on === holder || hats.includes(on)) return null;
    if (directory.facilityOf(on) !== directory.facilityOf(holder)) return null;
    return { source: 'world', subjectId: id, fact: 'frequency', kind: 'send', args: { position: holder, mode: 'CONTACT' } };
  }

  function tick() {
    if (!graceOver()) return;
    const world = store.world();
    const offered = new Set(Object.values(world.requests).filter(r => r.fact === 'control' && isOpen(r)).map(r => r.subjectId));
    const held = Object.values(world.flights)
      .filter(f => f.life.state === 'ACTIVE' && f.facts.control.state === 'HELD' && isSector(f.facts.control.values.holder))
      .map(flight => ({ flight, hats: staffing.holderHats(flight.facts.control.values.holder) }));
    sender.run(held.map(({ flight, hats }) => sentOn(flight, hats)).filter(Boolean));
    for (const { flight, hats } of held) moveOn(flight, hats, offered);
  }

  return { tick };
}

module.exports = { createOwnSectors };
