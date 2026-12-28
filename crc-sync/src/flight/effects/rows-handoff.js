'use strict';

// Effect rows on handoffs (docs/wip/DES-STATE-MODEL.md §5.2 control, frequency, radarId, §5.4, §6.4; STATE-MODEL-PLAN-S1
// Task 13; H205, H212-H214; questions.md Q18-Q21; carry.md M2). The route is picked by route-pick.js, never a first
// match: several → the entry is refused CHOOSE (`refuse`), none → the frequency changes alone (H212).
//   13  a controller's `FC X` / `MON X` along a route to Position X is only the offer (H214): `replace` — the send is
//       not applied, the handoff request opens instead and carries the frequency's mode and `at`; a send that stands is
//       refused while the change is restricted (4-7-4; the fact leaves a controller's send to this row), and to the Position
//       whose airspace is next while it is too far ahead to be offered (local)
//   14  `HO X` (control offer) opens the same request, without a frequency
//   15  along a route to an outside agency nobody is asked: control agrees at once (H213)
//   16  the receiver counts the target identified at the accept (5-4-5, Q20)
//   26  the accept of an FC offer sends the frequency in the same item (H214), unless the change is restricted now (M15)
//   17  an instruction by the Position the flight was sent to confirms the call (H205, Q19); not the very entry that sends it
//   59  one controller at several Positions who taxis a flight, lines it up or clears it for takeoff at another of them than holds it:
//       control goes there along the routes, as if each handoff had been typed (7210.3 2-6-5, H199): they would forget one, and the
//       next controller could tell the flight nothing
//   21  handed off, the flight's approved point-outs end (M2; local)
// The handoff request: `{ fact: 'control', transition: { kind: 'agree', args: { receiving: { position }, route, trigger,
// released, frequency? } }, from: holder, to }` (authority.js and writer-control.js read open `control` requests from
// the holder as handoff offers). One offer per receiver: a second one is refused, but `FC X` after `HO X` offers it anew with the
// frequency, the trigger and the release as offered. `released` is the entry's (NR), else
// the route's (a route between Facilities carries the sender's `outbound` half, S2, questions.md Q31), else released.

const { factOf, factChange, controllerHat, input, relationInput, relationsWhere, flightOf, row } = require('./kit.js');
const { pickRoute, knownReceiver, noRouteYet } = require('../route-pick.js');
const { refuse } = require('../refusal.js');
const { isOpen, compareIds } = require('../requests.js');
const { ROLES } = require('../../facility/roles.js');
const { FLIGHT_FACTS } = require('../facts/index.js');

/** The route from the control holder to `to`: `{ holder, route }`, `{ refusal }` (CHOOSE …), or null (none: H212). */
function routeTo(c, world, ctx, to, when) {
  const control = factOf(world, c.subjectId, 'control');
  if (!control || control.state !== 'HELD') return null; // Q19: once agreed, FC to the receiver is the comms transfer
  const holder = control.values.holder;
  const picked = pickRoute({ from: holder, to, when, flight: flightOf(world, c.subjectId), world }, ctx);
  if (picked.refusal === 'NO_ROUTE') return null;
  return picked.refusal ? picked : { holder, route: picked.route };
}

/** Ground control has the airport's surface (3-1-3): nobody hands or sends it an aircraft in the air. Null while that is not known, and once
 * the strip has it landed, whatever the track still says. */
function airborneToGround(c, world, ctx, to) {
  const isGround = to !== undefined && ctx.lookups.roleOf(to) === ROLES.GC;
  const isLanded = factOf(world, c.subjectId, 'surface')?.state === 'LANDED';
  return isGround && !isLanded && ctx.lookups.track(c.subjectId)?.airborne === true ? refuse('STILL_AIRBORNE', { detail: to }) : null;
}

/** The pilot is sent to the Position whose airspace is next, before it can be offered: they would leave and the strip would stay. Else null. */
function sentTooEarly(c, world, ctx) {
  const { state, values } = factOf(world, c.subjectId, 'control') ?? {};
  if (state !== 'HELD' || c.args.position === undefined || c.args.mode === 'STAYS') return null;
  const why = noRouteYet(values.holder, c.args.position, c.subjectId, ctx.lookups);
  return why?.refusal === 'TOO_FAR_AHEAD' ? why : null;
}

/** The open handoff offer of the subject's control to `to`, or null (the oldest, R4). */
function offeredTo(world, subjectId, to) {
  const offers = Object.values(world.requests)
    .filter(r => r.subjectId === subjectId && r.fact === 'control' && r.to === to && isOpen(r))
    .sort((a, b) => compareIds(a.id, b.id));
  return offers[0] ?? null;
}

/**
 * The handoff request to Position `to` (rows 13, 14), `[]` without a route, or `[{ refuse }]`.
 * @param {object} extra `{ trigger?, released?, frequency? }` from the entry
 */
function handoff(c, world, ctx, to, when, extra) {
  const found = routeTo(c, world, ctx, to, when);
  if (found === null) return [];
  if (found.refusal) return [{ refuse: found }];
  const already = offeredTo(world, c.subjectId, to);
  const offered = already?.transition.args ?? {};
  if (already && (!extra.frequency || offered.frequency)) return [{ refuse: refuse('BAD_TRANSITION', { detail: `the handoff to ${to} is already offered (${already.id})` }) }];
  const { holder, route } = found;
  const args = { receiving: { position: to }, route, trigger: extra.trigger ?? offered.trigger ?? route.controlAt ?? null,
    released: extra.released ?? offered.released ?? route.released ?? true };
  if (extra.frequency) args.frequency = extra.frequency;
  return [{ open: { subjectId: c.subjectId, fact: 'control', transition: { kind: 'agree', args }, from: holder, to } }];
}

/** Control agreed at once to an outside agency (row 15), `[]` without a route, or `[{ refuse }]`. */
function releaseOutside(c, world, ctx, outside, when, extra) {
  const found = routeTo(c, world, ctx, outside, when);
  if (found === null) return [];
  if (found.refusal) return [{ refuse: found }];
  const args = { receiving: { outside }, route: found.route, trigger: extra.trigger ?? found.route.controlAt ?? null };
  if (extra.released !== undefined) args.released = extra.released;
  return [input(c.subjectId, 'control', 'agree', args)];
}

/** The frequency fact's own check refuses this send as FREQ_CHANGE_RESTRICTED now (the track decides, frequency.js). */
function restrictedNow(c, world, ctx, args) {
  return restrictionOf(c, world, ctx, args) !== null;
}

/** That refusal, or null: the fact checks a send of any source but a controller's (row 13 decides that one). */
function restrictionOf(c, world, ctx, args) {
  const freq = factOf(world, c.subjectId, 'frequency');
  if (!freq) return null;
  const here = { ...ctx, world, subjectId: c.subjectId, hat: null, source: 'effect' };
  const got = FLIGHT_FACTS.frequency.transitions.send(freq, args, here);
  return got.refusal === 'FREQ_CHANGE_RESTRICTED' ? got : null;
}

/** The way from `from` to `to` over the Positions of one controller alone, as one route, or null; only over routes where control goes at once. */
function ownWay(c, world, ctx, from, to) {
  const flight = flightOf(world, c.subjectId);
  const hats = c.input.sessionHats;
  const ways = [{ at: from, last: null }];
  const seen = new Set([from]);
  for (const { at, last } of ways) {
    if (at === to) return { ...last, from };
    for (const next of hats.filter(h => !seen.has(h))) {
      const { route } = pickRoute({ from: at, to: next, flight, world }, ctx);
      if (!route || ![null, 'CHECK_IN'].includes(route.controlAt ?? null)) continue;
      seen.add(next);
      ways.push({ at: next, last: route });
    }
  }
  return null;
}

/** The receiving Position of a control `agree`, or null (an outside agency). */
const agreedTo = (c) => (factChange(c, 'control', ['agree']) ? c.args.receiving?.position ?? null : null);
/** The receiver an offer names: `{ position }`, `{ outside }` or null. */
const offerReceiver = (c, world, ctx) => knownReceiver(ctx.lookups, factOf(world, c.subjectId, 'control')?.values?.holder ?? null, c.args.to);

module.exports = [
  // A send that stands (no route makes it an offer) is refused while the change is restricted (4-7-4): the fact leaves a
  // controller's send to this row, since the offer is no frequency change and goes now; the accept sends the frequency
  // only once it may (row 26, M15).
  row('13', 'H205, H214; H212 (no route: frequency only); 4-7-4, M15', (c, world, ctx) => {
    if (!factChange(c, 'frequency', ['send']) || controllerHat(c) === null) return [];
    const no = airborneToGround(c, world, ctx, c.args.position);
    if (no) return [{ refuse: no }];
    const derived = c.args.position === undefined ? []
      : handoff(c, world, ctx, c.args.position, c.args.when, { frequency: { mode: c.args.mode, at: c.args.at ?? null } });
    if (derived.some(d => d.open || d.refuse)) return derived.map(d => (d.open ? { replace: d } : d));
    const early = sentTooEarly(c, world, ctx);
    if (early) return [{ refuse: early }];
    const restriction = c.args.mode === 'STAYS' ? null : restrictionOf(c, world, ctx, c.args);
    return restriction ? [{ refuse: restriction }] : derived;
  }),

  row('14', '5-4-5, H205', (c, world, ctx) => {
    if (!factChange(c, 'control', ['offer'])) return [];
    const to = offerReceiver(c, world, ctx);
    const no = to?.position ? airborneToGround(c, world, ctx, to.position) : null;
    if (no) return [{ refuse: no }];
    return to && to.position ? handoff(c, world, ctx, to.position, c.args.when, c.args) : [];
  }),

  row('15', 'H213', (c, world, ctx) => {
    if (factChange(c, 'frequency', ['send']) && c.args.outside !== undefined) return releaseOutside(c, world, ctx, c.args.outside, c.args.when, {});
    if (!factChange(c, 'control', ['offer'])) return [];
    const to = offerReceiver(c, world, ctx);
    return to && to.outside ? releaseOutside(c, world, ctx, to.outside, c.args.when, c.args) : [];
  }),

  // The receiver takes the identification over with the target on their display (5-4-5); a coasting label is none (5-3-4 a 2),
  // so the flight comes to them with radar contact lost, theirs to identify.
  row('16', '5-4-5, 5-3-4 a 2', (c, world, ctx) => {
    const position = agreedTo(c);
    if (!position || factOf(world, c.subjectId, 'radarId')?.state !== 'IDENTIFIED') return [];
    return ctx.lookups.track(c.subjectId)?.coasting === true ? [input(c.subjectId, 'radarId', 'lost')]
      : [input(c.subjectId, 'radarId', 'handedTo', { position })];
  }),

  row('17', 'H205; local (DES §5.8)', (c, world) => {
    const hat = controllerHat(c);
    const freq = factOf(world, c.subjectId, 'frequency');
    if (factChange(c, 'frequency', ['send']) && c.from.values.position !== hat) return []; // only now told to call them
    return hat !== null && freq && freq.state === 'SENT' && freq.values.position === hat
      ? [input(c.subjectId, 'frequency', 'confirm')] : [];
  }),

  // A PROPOSED one ends too: its transferring Position no longer holds the flight, so nobody would approve it for the
  // new holder (5-4-7 a: the transferring controller's duty; final review 2 #14). Its open request is voided by step 8.
  row('21', 'local (DES §11b: the point-out ends when the flight is handed off); M2; 5-4-7 a', (c, world) => {
    if (!factChange(c, 'control', ['move'])) return [];
    return relationsWhere(world, 'pointOut', ['PROPOSED', 'APPROVED'], r => r.parties.some(p => p.role === 'flight' && p.flightId === c.subjectId))
      .map(r => relationInput(c.subjectId, 'pointOut', r.id, 'end', { reason: 'handedOff' }));
  }),

  // Ruling M15: the accept is the receiver's act; a restriction on the transferring controller's frequency change
  // (4-7-4, 3-9-3 b 2, 10-1-7) does not block it. While the send would be FREQ_CHANGE_RESTRICTED the accept agrees
  // control only and the frequency stays; the holder says "contact" later with FC <receiver> (row 13 skips: control
  // is TRANSFER_AGREED, Q19).
  row('26', 'H214; M15 (4-7-4, 3-9-3 b 2, 10-1-7)', (c, world, ctx) => {
    const position = agreedTo(c);
    const f = c.args.frequency;
    if (!position || !f) return [];
    const args = { position, mode: f.mode, ...(f.at ? { at: f.at } : {}) };
    if (restrictedNow(c, world, ctx, args)) return [];
    return [input(c.subjectId, 'frequency', 'send', args)];
  }),

  row('59', '7210.3 2-6-5; H199 (combined Positions move at once)', (c, world, ctx) => {
    const hat = controllerHat(c);
    if (hat === null || !factChange(c, 'surface', ['taxi', 'luaw', 'takeoff'])) return [];
    const { state, values: { holder } } = factOf(world, c.subjectId, 'control') ?? { values: {} };
    const hats = c.input.sessionHats ?? [];
    if (state !== 'HELD' || holder === hat || !hats.includes(holder)) return [];
    const route = ownWay(c, world, ctx, holder, hat);
    return route === null ? [] : [{ open: { subjectId: c.subjectId, fact: 'control', from: holder, to: hat,
      transition: { kind: 'agree', args: { receiving: { position: hat }, route, trigger: null, released: true } } } }];
  }),
];
