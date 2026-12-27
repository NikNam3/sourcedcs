'use strict';

// The plan link (STATE-MODEL-PLAN-S2 Task 11; ADR 0175 on flight records; H193; questions.md Q13, Q15, Q38-Q40):
// filed DD1801 plans become flight records, and the plan status the records reach goes back to the SOT.
//   onPlans(answer)   the `flight-plans.dd1801` answer (followCollection, Task 14): kept (filed-cache.js); a fresh one
//                     is followed on every linked live flight (linked.js: gone, amend, re-route), then `tick()`
//   tick()            post every cached plan postFor accepts (post.js; only while the last answer is fresh), purge the
//                     posted flights past their time (purge.js; any answer), and send the outbox (status-outbox.js)
//   adopt({ hat, create })  a controller's create spec, answered with the planRef the server gives it (adopt.js; Q13).
//                     The wire calls it before `store.apply`
//   planTargetOf(flightId, world?)  the Position the flight's plan routes to while the plan is FILED (Lookups.planTarget,
//                     Task 8: the clearance issuer and a party, DES §5.1, §5.7), else null
//   filedPlanOf(flightId, world?)   `{ departure, destination, route }` of the flight's plan (Lookups.filedPlan, fix lane A)
//   filedOf(flightId) the record view's `filed` block (Task 12): `{ route, altitude, departure, destination, eobtReal,
//                     eobtMission }` (the real P-time and the same instant on the mission clock, plan-time.js, ADR 0079),
//                     or null
//   filedBy(flightId) the `sub` of who filed the flight's plan, or null (the traffic knows its own by it, src/traffic/departures-spawner.js)
//   planNoteOf(flightId)  'CHANGED' | 'CANCELLED' | null (notes.js, Q39: derived, never stored)
//   adoptablePlanOf(flightId, hat, world?)  the planRef a flight with no plan adopts on hat's IFR clearance or `IFR`
//                     (adopt.js adoptableFor; Lookups.adoptablePlan, effect rows 11, 36; ADR 0191 §7), else null
//   hasOpenPlan(callsign)  whether an open filed plan has the callsign: the traffic draws another then (src/traffic/spawner.js)
// The store's onChange drives the rest: the statuses the store queued with the item (an item moving a planRef'd plan
// fact to ACTIVE, CLOSED, CANCELLED or PURGED, store/status-moves.js) are sent to the SOT; a record made with a planRef is linked (`consumed` when a controller made it: adopted, H193);
// a hand-made flight that adopted nothing consumes its plan (I6); a REROUTED end marks the link `rerouted` (ADR 0175 §9);
// an undone create unlinks; a plan fact change that sets a planRef links it, one that takes it away unlinks (VFR to IFR
// and its undo, ADR 0191 §7); a controller item on a linked flight acknowledges its note (I2). Every write goes through
// `store.apply` as a world input or through `store.planLinks`; nothing here waits for the SOT.

const { createFiledCache } = require('./filed-cache.js');
const { createStatusOutbox } = require('./status-outbox.js');
const { postDecision, post } = require('./post.js');
const { adoptCreate, adoptableFor, consumption } = require('./adopt.js');
const { purgeDue } = require('./purge.js');
const { linkedAction } = require('./linked.js');
const { GONE, versionOf, sameVersion, noteOf, noteOnAnswer, noteOnEntry } = require('./notes.js');
const { flightPlanId, planIdOf } = require('./plan-ref.js');
const { realDepartureMs, toMissionMs } = require('./plan-time.js');

const DEPS = ['store', 'routing', 'codes', 'clock', 'wallClock', 'log'];
const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);
const unlinked = (flightId) => ({ flightId, noted: null, acked: null, rerouted: false, consumed: false });

const NO_COVER = Object.freeze({ coverOf: () => [], centersOf: () => [] });

/**
 * @param {{ store, routing, sot: { send }|null, codes: CodeAllocator, clock: { now() }, wallClock: { now() },
 *           log: { warn }, cover?: { coverOf, centersOf } }} deps `routing` plans/routing.js's; `sot` null: nothing is
 *           sent; `cover` approach-cover.js's (lookups.js `lookupsFor.cover`; none: no approach is covered)
 */
function createPlanLink(deps) {
  for (const k of DEPS) if (!deps[k]) throw new Error(`createPlanLink: ${k} is required`);
  const { store, routing, sot = null, codes, clock, wallClock, log, cover = NO_COVER } = deps;
  const links = store.planLinks;
  const cache = createFiledCache();
  const outbox = createStatusOutbox({ store, sot, wallClock, log });
  const warned = new Set();   // `<what> <planId>`: logged once

  const warnOnce = (key, msg, data) => { if (!warned.has(key)) { warned.add(key); log.warn(msg, data); } };
  const controllerItems = (flightId) => store.items(flightId).filter(it => it.source === 'controller');
  const flightOf = (id, world) => own((world ?? store.world()).flights, id);

  /** `{ planId, link }` of a flight linked to its plan, or null. */
  function linkOf(flight) {
    const planId = flight ? flightPlanId(flight) : null;
    const link = planId === null ? null : links.get(planId);
    return link && link.flightId === flight.id ? { planId, link } : null;
  }

  function patch(planId, link, next) {
    if (next) links.set(planId, { ...link, ...next });
  }

  // --- the store's items -------------------------------------------------------------------------------------------

  function onRecord(change, item) {
    const { from, to } = change;
    if (from && !to) {                       // an undone create: the plan is free again
      for (const l of links.list()) if (l.flightId === from.id) links.remove(l.planId);
      return;
    }
    if (from || !to) return;
    const planId = flightPlanId(to);
    if (planId !== null) return links.set(planId, { ...unlinked(to.id), consumed: item.source === 'controller' });
    if (item.source !== 'controller') return;
    const consumed = consumption(to, item.hat, { cache, routing, links, cover });
    if (consumed !== null) links.set(consumed, { ...unlinked(to.id), consumed: true });
  }

  /** A plan fact change that moves its planRef (row 11 or 36 adopting, or its undo): the link follows (ADR 0191 §7). */
  function onPlanFact(change) {
    const before = planIdOf(change.from?.values?.planRef ?? null);
    const after = planIdOf(change.to?.values?.planRef ?? null);
    const flightId = change.ref.subjectId;
    if (before === after) return;
    if (before !== null && links.get(before)?.flightId === flightId) links.remove(before);
    if (after !== null && links.get(after)?.flightId !== flightId) links.set(after, { ...unlinked(flightId), consumed: true });
  }

  function onRerouted(change) {
    if (change.to?.state !== 'ENDED' || change.to.reason !== 'REROUTED') return;
    const l = linkOf(flightOf(change.ref.subjectId));
    if (l) patch(l.planId, l.link, { rerouted: true });
  }

  /** The flights an item is on: its cause's subject and every record its changes touch. */
  function flightsOf(item) {
    const ids = new Set(item.cause?.subjectId ? [item.cause.subjectId] : []);
    for (const c of item.changes) if (c.ref.subjectId) ids.add(c.ref.subjectId);
    return [...ids].map(id => flightOf(id)).filter(Boolean);
  }

  function onItem(item) {
    for (const change of item.changes) {
      if (change.ref.type === 'record' && (change.from ?? change.to).kind === 'flight') onRecord(change, item);
      else if (change.ref.type === 'life') onRerouted(change);
      else if (change.ref.type === 'fact' && change.ref.fact === 'plan') onPlanFact(change);
    }
    if (item.source !== 'controller') return;
    for (const flight of flightsOf(item)) {
      const l = linkOf(flight);
      if (l) patch(l.planId, l.link, noteOnEntry(l.link, versionOf(cache.get(l.planId))));
    }
  }

  store.onChange(({ items }) => {
    for (const item of items) onItem(item);
    if (items.length) outbox.kick();   // the store queued the item's statuses in its write (store/status-moves.js)
  });

  // --- the SOT's answers -------------------------------------------------------------------------------------------

  const linkedLive = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE')
    .map(f => ({ flight: f, l: linkOf(f) })).filter(x => x.l);

  function end(flight, reason) {
    const out = store.apply({ source: 'world', end: { subjectId: flight.id, reason } });
    if (!out.ok) warnOnce(`end ${flight.id}`, 'plan link: end refused', { flightId: flight.id, reason, refusal: out.refusal.refusal });
    return out.ok;
  }

  function postIt(decision) {
    const out = post(decision, { store, codes, wallClock, cover });
    if (out.refusal) warnOnce(`post ${decision.planId}`, 'filed plan not posted', { planId: decision.planId, ...out.refusal });
  }

  /** ADR 0175 §8: the end and the post in one decision, or a CHANGED note when the post would be refused. */
  function repost(flight, { planId, link }, entry) {
    const decision = postDecision(entry.plan, { links, routing, world: store.world(), wallNow: wallClock.now(), leaving: flight.id });
    if (decision && decision.kind === 'post') {
      if (end(flight, 'REROUTED')) postIt(decision);
      return;
    }
    const v = versionOf(entry);
    if (!sameVersion(v, link.noted)) patch(planId, link, { noted: v });
  }

  function follow() {
    for (const { flight, l } of linkedLive(store.world())) {
      const entry = cache.get(l.planId);
      const act = linkedAction({ flight, entry, touched: controllerItems(flight.id).length > 0, routing, cover });
      if (act === null) continue;
      if (act.kind === 'end') end(flight, act.reason);
      else if (act.kind === 'repost') repost(flight, l, entry);
      else patch(l.planId, l.link, noteOnAnswer(l.link, versionOf(entry) ?? { ...GONE }));
    }
    const kept = new Set(linkedLive(store.world()).map(x => x.l.planId));
    cache.forget(planId => kept.has(planId));
  }

  function postAll(wallNow) {
    for (const plan of cache.plans()) {
      const decision = postDecision(plan, { links, routing, world: store.world(), wallNow });
      if (decision === null) continue;
      if (decision.kind === 'passed') warnOnce(`passed ${decision.planId}`, 'filed plan past its time: not posted', { planId: decision.planId });
      else if (decision.kind === 'ship') warnOnce(`ship ${decision.planId}`, 'filed plan from a ship no facility file works: not posted', { planId: decision.planId });
      else postIt(decision);
    }
  }

  function purgeAll(wallNow, missionNow) {
    for (const { flight, l } of linkedLive(store.world())) {
      const ats = controllerItems(flight.id).map(it => it.at);
      const due = purgeDue({ flight, link: l.link, entry: cache.get(l.planId), routing, wallNow, missionNow,
        lastControllerAt: ats.length ? Math.max(...ats) : null });
      if (due) end(flight, 'PURGED');
    }
  }

  function tick() {
    const wallNow = wallClock.now();
    if (cache.fresh()) postAll(wallNow);
    purgeAll(wallNow, clock.now());
    outbox.kick();
  }

  function onPlans(answer) {
    if (cache.take(answer)) follow();
    tick();
  }

  // --- readers -----------------------------------------------------------------------------------------------------

  /** The cached plan of a flight, or null. */
  function planOf(flightId, world) {
    const planId = flightPlanId(flightOf(flightId, world));
    const entry = planId === null ? null : cache.get(planId);
    return entry ? entry.plan : null;
  }

  function planTargetOf(flightId, world) {
    const flight = flightOf(flightId, world);
    const plan = flight && flight.facts.plan.state === 'FILED' ? planOf(flightId, world) : null;
    return plan ? routing.routePlan(plan)?.positionId ?? null : null;
  }

  function filedPlanOf(flightId, world) {
    const plan = planOf(flightId, world);
    return plan ? { departure: plan.depAerodrome || null, destination: plan.destAerodrome || null, route: plan.route || null } : null;
  }

  function filedOf(flightId) {
    const plan = planOf(flightId);
    if (!plan) return null;
    const real = realDepartureMs(plan);
    return { route: plan.route || null, altitude: plan.levelValue ? `${plan.levelUnit ?? ''}${plan.levelValue}` : null,
      departure: plan.depAerodrome || null, destination: plan.destAerodrome || null, eobtReal: real,
      eobtMission: real === null ? null : toMissionMs(real, wallClock.now(), clock.now()) };
  }

  const filedBy = (flightId) => planOf(flightId)?.submittedBy?.sub ?? null;

  function planNoteOf(flightId) {
    const l = linkOf(flightOf(flightId));
    return l ? noteOf(l.link) : null;
  }

  const adopt = (made) => adoptCreate(made, { cache, routing, links, cover, wallNow: wallClock.now() });
  const adoptablePlanOf = (flightId, hat, world) => adoptableFor(flightOf(flightId, world), hat,
    { cache, routing, links, cover, wallNow: wallClock.now() });

  const hasOpenPlan = (callsign) => cache.byCallsign(callsign).length > 0;

  outbox.kick();   // entries a restart kept (Review Focus 4)
  return { onPlans, tick, adopt, adoptablePlanOf, planTargetOf, filedPlanOf, filedOf, filedBy, planNoteOf, hasOpenPlan };
}

module.exports = { createPlanLink };
