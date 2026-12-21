'use strict';

// The conflict alert's reads of the flight records (STATE-MODEL-PLAN-S2 Task 13; docs/adr/0147, H176; ADR 0118; 1A).
// It replaces what src/app/monitors.js injects into the alerts (src/alerts/) today from the Board and the old stores
// (`trackControlOf` over efsp/track-control.js, `activeMarsaFor`, `isCarrierFlight`, `flightSizeOf`, `alertsAsTracked`).
//
// TRACK CONTROL (ADR 0147 routing kept: a CA is shown only at the Positions working either aircraft). From the bound
// ACTIVE flight's `control` fact (DES §5.2 control, 5-4-5, 2-1-15):
//   NONE              nobody (an aircraft nobody works alerts nobody, H176)
//   HELD              its holder
//   TRANSFER_AGREED   the holder and the receiving Position (`receiving.position`; an outside agency is no Position):
//                     the transfer is agreed but control has not moved yet (5-4-5, 2-1-15 a 2)
//   an open control offer (the `control agree` request, rows-handoff.js; 5-4-5, H205) adds its `to`: ADR 0147 §1 counts
//                     a handoff in progress at both ends until it is accepted (ours, H176's default; old INITIATED)
// Answers are Position ids (globally unique, ADR 0132), without repeats, holder first.
//   trackControlOf(store)(trackId)    by the bound track (identity.js's index)
//   flightControlOf(store)(flightId)  by the flight (the conflict alert keys each side by its flight today)
//   controlPositions(world, flight)   the rule itself
//
// EXEMPTIONS answer none until stage 4 rebuilds them on relations and facts (the human's 1A: the CA/MCI exemptions
// MARSA, formation and carrier group are deleted now; H207: no formation detection, measured from the lead):
//   activeMarsaFor -> null   (the consumer reads "a relation or null"; a truthy [] would put every flight in one group)
//   isCarrierFlight -> false; flightSizeOf -> 1 (formationMembers claims no wingman for a size of 1)
//
// TRACKED (ADR 0118; P/CG CONFLICT ALERT and MODE C INTRUDER ALERT: a tracked target is a "known IFR or VFR aircraft"):
// a VFR flight with no code (`clearance.values.code ?? beacon`, questions.md Q35) squawks 1200 and is not on flight
// following, so it alerts as untracked; IFR and SVFR (7-5-1, a clearance) flights are tracked.
//   alertsAsTracked(store)(flightId)

const { isOpen } = require('../../flight/requests.js');
const { identityFeed } = require('./identity.js');

const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);

/** @returns {string[]} the Positions with track control of `flight` in `world` (see the head) */
function controlPositions(world, flight) {
  if (!flight || flight.life?.state !== 'ACTIVE') return [];
  const control = flight.facts.control;
  if (!control || control.state === 'NONE') return [];
  const out = [control.values.holder];
  if (control.state === 'TRANSFER_AGREED' && control.values.receiving?.position) out.push(control.values.receiving.position);
  for (const r of Object.values(world.requests)) {
    if (r.subjectId === flight.id && r.fact === 'control' && r.transition.kind === 'agree' && isOpen(r)) out.push(r.to);
  }
  return [...new Set(out.filter(p => typeof p === 'string' && p !== ''))];
}

/** @returns {(trackId) => string[]} */
function trackControlOf(store) {
  const feed = identityFeed(store);
  return (trackId) => controlPositions(store.world(), feed.flightOfTrack(trackId));
}

/** @returns {(flightId: string) => string[]} */
function flightControlOf(store) {
  return (flightId) => { const w = store.world(); return controlPositions(w, own(w.flights, flightId)); };
}

/** The exemptions' answers until stage 4 (see the head). */
function conflictAlertExemptions() {
  return { activeMarsaFor: () => null, isCarrierFlight: () => false, flightSizeOf: () => 1 };
}

/** @returns {(flightId: string) => boolean} false for a VFR flight with no code, and for no ACTIVE flight */
function alertsAsTracked(store) {
  return (flightId) => {
    const fl = own(store.world().flights, flightId);
    if (!fl || fl.life?.state !== 'ACTIVE') return false;
    const code = fl.facts.clearance?.values?.code ?? fl.beacon ?? null;
    return fl.facts.rules?.state !== 'VFR' || code !== null;
  };
}

module.exports = { controlPositions, trackControlOf, flightControlOf, conflictAlertExemptions, alertsAsTracked };
