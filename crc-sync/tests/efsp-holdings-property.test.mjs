// The role rules as properties over generated holdings (DES-ROLES §7, H156; ROLES-PLAN-S7 Task P2), with fast-check.
// Each run is one world (tests/helpers/holdings.mjs: the shipped files plus generated fields, carriers and tactical
// Facilities, Strips seeded by NLA), one createEfsp, one holding (1-4 controllers, each Primary at 1-4 Positions of any
// Facilities, some Observers) and a sequence of ops through handleMessage. After every op:
//   Board scope    only the acting Position's Facility's Board moves, plus for an accepted HANDOFF or a cross-Facility
//                  NLA handoff the one peer Facility, which the topology names (handoffTargetsFor); a refusal moves none.
//   Facility       an op naming another Facility is FACILITY_MISMATCH and moves no Board (no store either).
//   NLA status     an in-Facility transfer lands on the role in the Strip's own Facility, a `receivers` list is the pick
//                  of the present ones; a cross-Facility one (`handoffTo`) names only present topology targets.
//   Topology       a HANDOFF to a Position outside handoffTargetsFor is NOT_IN_TOPOLOGY, also when the same controller
//                  holds it; one inside, which can hold the replica, is taken.
//   Holding        an op from a Position the session is not Primary at (unheld, or Observer there) is NOT_HOLDING_POSITION.
// An exhaustive pass then holds every role pair × {same Facility, other Facility} the world can hold, once, and runs
// the same checks; every hard case is counted and each count must be > 0 (Review Focus 1).
//
// Replay: CRCSYNC_PROPERTY_SEED=<seed> CRCSYNC_PROPERTY_PATH=<path> (both from the failure message);
// CRCSYNC_PROPERTY_RUNS=<n> sets the runs (default 50, under 60 s on one core; 200 at release).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { createRequire } from 'node:module';
import {
  worldArb, holdingArb, opArb, buildWorld, signOnHolding, signOnAll, sessionOf, setPositions, mutate, lapse, cmid,
} from './helpers/holdings.mjs';

const require = createRequire(import.meta.url);
const authority = require('../src/efsp/authority/index.js');
const { handoffTargetsOf } = require('../src/efsp/facility-rules.js');
const { NO_RECEIVER } = require('../src/efsp/authority/strip-types/nla-common.js');

const RUNS = Number(process.env.CRCSYNC_PROPERTY_RUNS || 50);
const SEED = process.env.CRCSYNC_PROPERTY_SEED === undefined ? undefined : Number(process.env.CRCSYNC_PROPERTY_SEED);
const PATH = process.env.CRCSYNC_PROPERTY_PATH || undefined;

// ── counted cases (Review Focus 1) ──
const COUNTS = Object.fromEntries([
  'nlaWithChoices', 'nlaHandoff', 'nlaRefusedPick', 'acceptedInTopology', 'proposedInTopology', 'notInTopology',
  'handoffToSameController', 'roleAtTwoFacilities', 'observer', 'observerActs', 'twoCarriersHeld', 'twoTacC2Held',
  'noApDeparture', 'foreignFacility', 'hatAccept', 'hatAcrossFacilities', 'setPositions', 'carrierOp', 'carrierMismatch',
  'runwayOp', 'notHolding', 'transfer', 'pairsSame', 'pairsOther', 'towerAccept',
].map(k => [k, 0]));
const count = (k) => { COUNTS[k] += 1; };

// ── reading the world ──
const facilityIds = (w) => [...w.model.facilities.keys()];
const facOf = (w, p) => w.model.facilityOf.get(p);
const roleOf = (w, p) => w.model.roleOf.get(p);
const live = (w, f) => w.efsp.boardStoreFor(f).getAll().filter(s => s.state !== 'DROPPED');
const seqs = (w) => new Map(facilityIds(w).map(f => [f, w.efsp.boardStoreFor(f).currentSeq]));
const moved = (before, after) => [...after].filter(([f, s]) => before.get(f) !== s).map(([f]) => f);
const primaryOf = (w, p) => w.efsp.positionStoreFor(facOf(w, p)).primaryOf(p);
const heldBy = (w, id) => w.model.positions.filter(p => primaryOf(w, p) === id);
const observedBy = (w, id) => w.model.positions.filter(p => w.efsp.positionStoreFor(facOf(w, p)).observersOf(p).some(o => o.controllerId === id));
const present = (w, p) => { const ps = w.efsp.positionStoreFor(facOf(w, p)); return ps.isStaffed(p) || !!ps.consolidatedAt(p); };
const isCoordinationBay = (bayId) => /coordination$/.test(bayId || '');
const carrierHull = (w, f) => (f === 'CARRIER' ? 'CVN-72' : (/^CARRIER(\d+)$/.test(f) ? w.hulls[Number(f.slice(7)) - 1] : null));
const hasRunwayStatus = (w, f) => !!w.efsp.runwayStatusStore.getRunwayStatus(f);
const stripsOf = (w) => facilityIds(w).map(f => [f, live(w, f).map(s => s.stripId).sort().join(',')]);

/** The ack's own text, the holding and the op: what a failure prints beside fast-check's seed and path. */
function where(ctx, what) {
  return `${what}\n  world #${ctx.worldIndex} (${ctx.w.fields.length} fields, ${ctx.w.spec.carriers} extra carriers, ${ctx.w.spec.tacticals} extra tactical)`
    + `\n  holding ${JSON.stringify(ctx.holding)}\n  op ${JSON.stringify(ctx.op)}\n  msg ${JSON.stringify(ctx.msg)}\n  ack ${JSON.stringify(ctx.ack && { ok: ctx.ack.ok, reason: ctx.ack.reason, detail: ctx.ack.detail })}`;
}

// ── the NLA status oracle ──

/** Every live Strip of Facility `f`: its NLA status as the properties say it must be. */
function checkStatuses(ctx, f) {
  const { w } = ctx;
  const board = w.efsp.boardStoreFor(f);
  const fac = w.model.facilities.get(f);
  for (const s of live(w, f)) {
    if (s.coordination && (s.coordination.state === 'INITIATED' || s.coordination.state === 'ACTIVE')) continue;
    const st = board.nlaStatusFor(s);
    if (!st) continue;
    const owner = s.ownerPositionId;
    const family = authority.stripTypeFamily(s.stripType);
    const role = family && family.transfersTo ? family.transfersTo[s.state] : undefined;
    const say = (m) => where(ctx, `${f}/${s.stripType}@${s.state} owned by ${owner}: ${m}; status ${JSON.stringify(st)}`);
    if (st.transferTo) {
      assert.equal(facOf(w, st.transferTo), f, say('transferTo is a Position of the Strip\'s own Facility'));
      if (role) assert.equal(roleOf(w, st.transferTo), role, say(`transferTo has the role ${role}`));
    }
    if (st.handoffTo) {
      assert.ok(role, say('a cross-Facility NLA hands on a transfer'));
      assert.ok(!fac.positions.some(p => fac.roles[p] === role), say(`handoffTo only where the Facility has no ${role}`));
      const topo = w.efsp.facilityConfig.topology.handoffTargetsFor(owner, authority.handoffDirectionOf(s.stripType));
      for (const t of st.handoffTo) {
        assert.ok(topo.some(x => x.facilityId === t.facilityId && x.positionId === t.positionId), say(`${t.positionId} is a topology target`));
      }
      if (st.inhibited) {
        assert.ok(st.handoffTo.every(t => !present(w, t.positionId)), say('inhibited: no target present'));
      } else {
        assert.ok(st.handoffTo.every(t => present(w, t.positionId)), say('every target named is present'));
        if (st.handoffTo.length > 1) assert.deepEqual(st.transferChoices, st.handoffTo.map(t => t.positionId), say('several targets are the pick'));
        else assert.equal(st.transferChoices, undefined, say('one target is no pick'));
      }
      continue;
    }
    if (role && st.reason !== 'PERMISSION_DENIED' && fac.roles[owner] !== role && !fac.positions.some(p => fac.roles[p] === role) && f !== 'CENTER') {
      // no Position of the role here: the transfer leaves the Facility along the topology (`handoffTo`, handled above),
      // or, with no target, it is inhibited for want of a receiver; never a Position of another Facility found by role
      assert.equal(st.transferTo, undefined, say(`${f} has no ${role}: no transferTo`));
      assert.equal(st.transferChoices, undefined, say(`${f} has no ${role}: no pick`));
      assert.equal(handoffTargetsOf(w.efsp.facilityConfig)(owner, s.stripType).length, 0, say('with topology targets the status names them (handoffTo)'));
      assert.equal(st.inhibited, NO_RECEIVER, say(`no ${role} and no target: inhibited for want of a receiver`));
      continue;
    }
    if (!role || !(st.transferTo !== undefined || st.transferChoices || st.inhibited === NO_RECEIVER)) continue;
    if (fac.roles[owner] === role) {
      if (!st.inhibited) assert.equal(st.transferTo, owner, say('the owner has the role: kept'));
      continue;
    }
    const list = fac.receivers[owner] && fac.receivers[owner][role];
    if (list && !Array.isArray(list)) continue; // an alternate rotation: the carrier stack feeds it
    if (Array.isArray(list)) {
      const choices = list.filter(p => present(w, p));
      if (choices.length) {
        assert.ok(!st.transferTo, say('a receivers list never resolves to one'));
        assert.deepEqual(st.transferChoices, choices, say(`the pick is the file's receivers ∩ the present (${choices})`));
      } else {
        assert.equal(st.inhibited, NO_RECEIVER, say('nobody of the receivers list is present'));
      }
      continue;
    }
    const holders = fac.positions.filter(p => fac.roles[p] === role);
    if (holders.length === 1 && present(w, holders[0])) {
      assert.equal(st.transferTo, holders[0], say(`the Facility's one ${role} is present`));
    } else if (holders.length === 1 || holders.length > 1) {
      assert.equal(st.inhibited, NO_RECEIVER, say(holders.length === 1 ? `its one ${role} is not present` : `several ${role} and no receivers: never a pick`));
    }
  }
}

// ── one op ──

/**
 * A HANDOFF link of `acting`'s Strip runs along the topology: sender → receiver, whichever end `acting` is. The direction
 * is the sender's strip type's: a receiver's replica may be another strip type (the Marshal's recovery, docs/adr/0101).
 */
function linkInTopology(w, stripType, acting, c) {
  const peer = c.mintedForCoordination ? w.efsp.boardStoreFor(c.peerFacilityId).getStrip(c.peerStripId) : null;
  const direction = authority.handoffDirectionOf(peer ? peer.stripType : stripType);
  const [from, to] = c.mintedForCoordination ? [c.peerPositionId, acting] : [acting, c.peerPositionId];
  return w.efsp.facilityConfig.topology.handoffTargetsFor(from, direction).some(t => t.positionId === to);
}

/** Board scope, and a refusal moves nothing. `extra` is the one peer Facility the op may also move. */
function checkScope(ctx, before, home, extra = null) {
  const m = moved(before, seqs(ctx.w));
  if (!ctx.ack || ctx.ack.ok !== true) {
    assert.deepEqual(m, [], where(ctx, 'a refused op moves no Board'));
    return;
  }
  const allowed = new Set([home, ...(extra ? [extra] : [])]);
  for (const f of m) assert.ok(allowed.has(f), where(ctx, `${f}'s Board moved; only ${[...allowed].join(', ')} may`));
}

function run(ctx, session, msg) {
  ctx.msg = msg;
  const res = ctx.w.efsp.handleMessage(session, msg);
  ctx.ack = res && res.ack;
  return ctx.ack;
}

const pick = (list, n) => list[n % list.length];

/** Resolves and runs one op; the controllers are `ctx.controllers` (ids). */
function runOp(ctx, op) {
  const { w } = ctx;
  ctx.op = op; ctx.msg = null; ctx.ack = null;
  const me = pick(ctx.controllers, op.c);
  const session = sessionOf(me);
  // `op.acting` (the exhaustive pass) narrows the held Positions to that one
  const held = heldBy(w, me).filter(p => !op.acting || p === op.acting);
  const before = seqs(w);
  lapse(w);
  const topology = w.efsp.facilityConfig.topology;

  switch (op.kind) {
    case 'nla': case 'nlaPick': {
      const candidates = held.flatMap(p => live(w, facOf(w, p)).filter(s => s.ownerPositionId === p).map(s => [p, s]));
      if (!candidates.length) return;
      const [acting, s] = pick(candidates, op.a);
      const f = facOf(w, acting);
      const st = w.efsp.boardStoreFor(f).nlaStatusFor(s) || {};
      const allowed = new Set([...(st.transferChoices || []), ...(st.transferTo ? [st.transferTo] : []), ...(st.handoffTo || []).map(t => t.positionId)]);
      let toPositionId;
      if (op.kind === 'nlaPick') {
        if (st.inhibited || !allowed.size) return;
        toPositionId = w.model.positions.filter(p => !allowed.has(p))[op.b % (w.model.positions.length - allowed.size)];
      } else if (st.transferChoices) {
        toPositionId = pick(st.transferChoices, op.b);
        count('nlaWithChoices');
      }
      if (s.stripType === 'DEPARTURE' && /^FLD/.test(f) && !w.model.facilities.get(f).positions.some(p => roleOf(w, p) === 'AP')) count('noApDeparture');
      const linkedBefore = s.coordination ? JSON.parse(JSON.stringify(s.coordination)) : null; // `s` is the Board's own record: read before
      const ack = run(ctx, session, { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), actingPositionId: acting, stripId: s.stripId, baseRev: s.rev, op: { kind: 'InvokeNla', ...(toPositionId ? { toPositionId } : {}) } });
      if (op.kind === 'nlaPick') {
        assert.equal(ack.ok, false, where(ctx, `${toPositionId} is none of ${[...allowed]}: refused`));
        assert.equal(ack.reason, 'NOT_A_RECEIVER', where(ctx, 'a pick outside the receivers'));
        count('nlaRefusedPick');
      }
      let extra = null;
      const linked = (ack.ok && ack.strip && ack.strip.coordination) || linkedBefore;
      if (ack.ok && linked && linked.primitive === 'HANDOFF') {
        // the press that opened the cross-Facility HANDOFF, or one on a Strip already linked (its Drop mirrors to the peer)
        const c = linked;
        if (!linkedBefore) count('nlaHandoff');
        assert.ok(linkInTopology(w, s.stripType, acting, c), where(ctx, 'the NLA hands off only along the topology'));
        extra = c.peerFacilityId;
      }
      checkScope(ctx, before, f, extra);
      checkStatuses(ctx, f);
      if (extra) checkStatuses(ctx, extra);
      return;
    }

    case 'propose': {
      const candidates = held.flatMap(p => live(w, facOf(w, p)).filter(s => s.ownerPositionId === p
        && authority.COORDINATION_ELIGIBLE_STATES[s.stripType] === s.state && !isCoordinationBay(s.bayId)
        && !(s.coordination && ['INITIATED', 'ACTIVE'].includes(s.coordination.state))
        && ['AP', 'CTR'].includes(roleOf(w, p))).map(s => [p, s]));
      if (!candidates.length) return;
      const [acting, s] = pick(candidates, op.a);
      const f = facOf(w, acting);
      const topo = topology.handoffTargetsFor(acting, authority.handoffDirectionOf(s.stripType));
      const takers = handoffTargetsOf(w.efsp.facilityConfig)(acting, s.stripType);
      let target;
      let inTopology = op.flag && takers.length > 0;
      if (inTopology) {
        // `op.to` (the exhaustive pass's scenarios) names the topology target
        target = (op.to && takers.find(t => t.positionId === op.to)) || pick(takers, op.b);
      } else {
        const outside = w.model.positions.filter(p => facOf(w, p) !== f && !topo.some(t => t.positionId === p));
        const mine = outside.filter(p => primaryOf(w, p) === me);
        target = { positionId: (mine.length && op.b % 2 === 0) ? pick(mine, op.b) : pick(outside, op.b) };
        target.facilityId = facOf(w, target.positionId);
      }
      const sameController = primaryOf(w, target.positionId) === me;
      const targetPresent = present(w, target.positionId);
      const ack = run(ctx, session, { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), actingPositionId: acting, stripId: s.stripId, baseRev: s.rev, op: { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: target.facilityId, toPositionId: target.positionId } });
      if (inTopology && !targetPresent) {
        assert.equal(ack.reason, 'NO_RECEIVING_POSITION', where(ctx, `${target.positionId} is in the topology but nobody is there or offered it`));
        checkScope(ctx, before, f);
      } else if (inTopology) {
        assert.equal(ack.ok, true, where(ctx, `${target.positionId} is a topology target that holds the replica, present: taken`));
        count('proposedInTopology');
        if (ack.strip.coordination.state === 'ACTIVE') count('acceptedInTopology');
        checkScope(ctx, before, f, target.facilityId);
      } else {
        assert.equal(ack.reason, 'NOT_IN_TOPOLOGY', where(ctx, `${target.positionId} is outside ${acting}'s topology`));
        count('notInTopology');
        checkScope(ctx, before, f);
      }
      if (sameController) count('handoffToSameController');
      return;
    }

    case 'accept': {
      const replicas = facilityIds(w).flatMap(f => live(w, f).filter(s => s.coordination && s.coordination.mintedForCoordination
        && s.coordination.primitive === 'HANDOFF' && s.coordination.state === 'INITIATED' && primaryOf(w, s.ownerPositionId)));
      if (!replicas.length) return;
      const r = pick(replicas, op.a);
      const acting = r.ownerPositionId;
      const f = facOf(w, acting);
      const sender = r.coordination.peerPositionId;
      const ack = run(ctx, sessionOf(primaryOf(w, acting)), { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), actingPositionId: acting, stripId: r.stripId, baseRev: r.rev, op: { kind: 'HANDOFF', action: 'ACCEPT' } });
      assert.equal(ack.ok, true, where(ctx, 'the receiver accepts a proposed HANDOFF'));
      if (roleOf(w, acting) === 'LC') count('towerAccept'); // Center's arrival at a field without AP (ruling 2026-12-03)
      const topo = topology.handoffTargetsFor(sender, authority.handoffDirectionOf(r.stripType));
      assert.ok(topo.some(t => t.positionId === acting), where(ctx, `${acting} is in ${sender}'s topology`));
      count('acceptedInTopology');
      checkScope(ctx, before, f, r.coordination.peerFacilityId);
      return;
    }

    case 'transfer': {
      const candidates = held.flatMap(p => live(w, facOf(w, p)).filter(s => s.ownerPositionId === p).map(s => [p, s]));
      if (!candidates.length) return;
      const [acting, s] = pick(candidates, op.a);
      const f = facOf(w, acting);
      const others = w.model.facilities.get(f).positions.filter(p => p !== acting);
      if (!others.length) return;
      const to = pick(others, op.b);
      const bays = w.efsp.facilityConfig.getBaysFor(to, f).filter(b => !isCoordinationBay(b.bayId) && (!b.impliesState || b.impliesState === s.state));
      if (!bays.length) return;
      const bay = pick(bays, op.c);
      // a Strip in a HANDOFF moves its record on the peer's Strip too (the separation ref follows the new holder, handoff-control.js)
      const peerFacility = s.coordination && s.coordination.primitive === 'HANDOFF' ? s.coordination.peerFacilityId : null;
      run(ctx, session, { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), actingPositionId: acting, stripId: s.stripId, baseRev: s.rev, op: { kind: 'TransferStrip', toPositionId: to, bayId: bay.bayId, rackId: bay.rackIds[0] } });
      count('transfer');
      checkScope(ctx, before, f, peerFacility);
      checkStatuses(ctx, f);
      return;
    }

    case 'foreign': {
      if (!held.length) return;
      const acting = pick(held, op.a);
      const f = facOf(w, acting);
      const other = pick(facilityIds(w).filter(x => x !== f), op.b);
      const strips = live(w, f);
      const s = strips.length ? pick(strips, op.c) : null;
      const runwayFamily = op.flag && hasRunwayStatus(w, f);
      const before2 = JSON.stringify(w.efsp.runwayStatusStore.getAll ? w.efsp.runwayStatusStore.getAll() : null);
      const ack = runwayFamily
        ? run(ctx, session, { version: 1, type: 'efsp-runway-status-mutation', clientMutationId: cmid(), facilityId: other, actingPositionId: acting, op: { kind: 'CloseRunway', runwayId: '05/23' } })
        : run(ctx, session, { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), facilityId: other, actingPositionId: acting, stripId: s ? s.stripId : undefined, baseRev: s ? s.rev : undefined, op: { kind: 'InvokeNla' } });
      assert.equal(ack.reason, 'FACILITY_MISMATCH', where(ctx, `${acting} is ${f}'s, the message names ${other}`));
      if (runwayFamily) assert.equal(JSON.stringify(w.efsp.runwayStatusStore.getAll ? w.efsp.runwayStatusStore.getAll() : null), before2, where(ctx, 'no runway record moved'));
      count('foreignFacility');
      checkScope(ctx, before, f);
      return;
    }

    case 'hat': {
      const offers = [];
      for (const p of w.model.positions) {
        if (w.efsp.positionStoreFor(facOf(w, p)).isStaffed(p)) continue;
        for (const q of topology.hatCandidatesOf(p)) {
          const x = primaryOf(w, q);
          if (x && ctx.controllers.includes(x)) offers.push([p, q, x]);
        }
      }
      if (!offers.length) return;
      const [p, q, x] = pick(offers, op.a);
      const f = facOf(w, p);
      const owned = live(w, f).filter(s => s.ownerPositionId === p).map(s => s.stripId).sort();
      const list = [...new Set([...heldBy(w, x), ...observedBy(w, x)].filter(id => facOf(w, id) === f).concat(p))];
      const ack = run(ctx, sessionOf(x), { version: 1, type: 'efsp-set-positions', facilityId: f, signedOn: list });
      assert.ok(ack.signedOn.includes(p), where(ctx, `${x} takes ${p}'s hat by signing on there`));
      assert.equal(primaryOf(w, p), x, where(ctx, `${x} is Primary at ${p}`));
      assert.deepEqual(live(w, f).filter(s => s.ownerPositionId === p).map(s => s.stripId).sort(), owned, where(ctx, `${p}'s Strips stay ${p}'s, on ${f}'s Board`));
      count('hatAccept');
      if (facOf(w, q) !== f) count('hatAcrossFacilities');
      checkStatuses(ctx, f);
      return;
    }

    case 'setPositions': {
      const f = pick(facilityIds(w), op.a);
      const own = w.model.facilities.get(f).positions;
      const signedOn = own.filter((_, i) => (op.b >> i) & 1);
      if (op.flag) {
        const foreign = pick(w.model.positions.filter(p => facOf(w, p) !== f), op.b);
        const staffing = JSON.stringify(w.model.positions.map(p => primaryOf(w, p)));
        const ack = run(ctx, session, { version: 1, type: 'efsp-set-positions', facilityId: f, signedOn: [...signedOn, foreign] });
        assert.equal(ack.reason, 'FACILITY_MISMATCH', where(ctx, `${foreign} is not ${f}'s`));
        assert.equal(JSON.stringify(w.model.positions.map(p => primaryOf(w, p))), staffing, where(ctx, 'a refused sign-on changes no staffing'));
        assert.deepEqual(moved(before, seqs(w)), [], where(ctx, 'and moves no Board'));
        count('foreignFacility');
      } else {
        const stripsBefore = stripsOf(w);
        run(ctx, session, { version: 1, type: 'efsp-set-positions', facilityId: f, signedOn });
        assert.deepEqual(stripsOf(w), stripsBefore, where(ctx, 'a sign-on or sign-off moves no Strip to another Board'));
        count('setPositions');
      }
      return;
    }

    case 'carrier': {
      const carriers = held.filter(p => carrierHull(w, facOf(w, p)));
      if (!carriers.length) return;
      const acting = pick(carriers, op.a);
      const own = carrierHull(w, facOf(w, acting));
      const others = w.hulls.filter(h => h !== own);
      const hullId = op.flag ? pick(others, op.b) : undefined;
      const records = () => JSON.stringify(w.hulls.filter(h => h !== own).map(h => w.efsp.carrierStore.getRecord(h)));
      const recordsBefore = records();
      const ack = run(ctx, session, { version: 1, type: 'efsp-carrier-mutation', clientMutationId: cmid(), hullId, actingPositionId: acting, op: { kind: 'SetCarrierState', field: 'altimeter', value: 29.9 + (op.b % 10) / 100 } });
      if (op.flag) {
        assert.equal(ack.reason, 'FACILITY_MISMATCH', where(ctx, `${hullId} is not ${acting}'s carrier`));
        count('carrierMismatch');
      } else if (ack.ok) {
        assert.equal(ack.carrier.hullId, own, where(ctx, 'a carrier op is about its own hull'));
      }
      assert.equal(records(), recordsBefore, where(ctx, 'no other hull changes'));
      count('carrierOp');
      assert.deepEqual(moved(before, seqs(w)), [], where(ctx, 'a carrier op moves no Board'));
      return;
    }

    case 'runway': {
      const fields = held.filter(p => hasRunwayStatus(w, facOf(w, p)));
      if (!fields.length) return;
      const acting = pick(fields, op.a);
      const f = facOf(w, acting);
      const others = () => JSON.stringify(facilityIds(w).filter(x => x !== f).map(x => w.efsp.runwayStatusStore.getRunwayStatus(x)));
      const othersBefore = others();
      const ack = run(ctx, session, { version: 1, type: 'efsp-runway-status-mutation', clientMutationId: cmid(), actingPositionId: acting, op: { kind: op.flag ? 'CloseRunway' : 'OpenRunway', runwayId: '05/23' } });
      if (ack.ok) assert.equal(ack.runwayStatus.facilityId, f, where(ctx, 'the record is the acting Position\'s field'));
      assert.equal(ack.facilityId, f, where(ctx, 'the ack names the acting Position\'s Facility'));
      assert.equal(others(), othersBefore, where(ctx, 'no other field\'s record changes'));
      assert.deepEqual(moved(before, seqs(w)), [], where(ctx, 'a runway op moves no Board'));
      count('runwayOp');
      return;
    }

    case 'notHolding': {
      const observing = observedBy(w, me).filter(p => primaryOf(w, p) !== me);
      const notMine = w.model.positions.filter(p => primaryOf(w, p) !== me);
      const acting = op.flag && observing.length ? pick(observing, op.a) : pick(notMine, op.a);
      if (observing.includes(acting)) count('observerActs');
      const f = facOf(w, acting);
      const strips = live(w, f);
      const s = strips.find(x => x.ownerPositionId === acting) || (strips.length ? pick(strips, op.b) : null);
      const runwayFamily = op.b % 3 === 0 && hasRunwayStatus(w, f);
      const ack = runwayFamily
        ? run(ctx, session, { version: 1, type: 'efsp-runway-status-mutation', clientMutationId: cmid(), actingPositionId: acting, op: { kind: 'CloseRunway', runwayId: '05/23' } })
        : run(ctx, session, { version: 1, type: 'efsp-mutation', clientMutationId: cmid(), actingPositionId: acting, stripId: s ? s.stripId : undefined, baseRev: s ? s.rev : undefined, op: { kind: 'InvokeNla' } });
      assert.equal(ack.reason, 'NOT_HOLDING_POSITION', where(ctx, `${me} is not Primary at ${acting}`));
      count('notHolding');
      checkScope(ctx, before, f);
      return;
    }
    default: throw new Error(`unknown op ${op.kind}`);
  }
}

/** What the holding says, checked and counted: who is Primary and Observer where. */
function checkHolding(ctx, resolved) {
  const { w } = ctx;
  for (const c of resolved.controllers) {
    for (const p of c.primary) assert.equal(primaryOf(w, p), c.id, where(ctx, `${c.id} is Primary at ${p}`));
    for (const p of c.observing) {
      assert.ok(w.efsp.positionStoreFor(facOf(w, p)).observersOf(p).some(o => o.controllerId === c.id), where(ctx, `${c.id} observes ${p}`));
      count('observer');
    }
    const byRole = new Map();
    for (const p of c.primary) {
      const r = roleOf(w, p);
      if (!byRole.has(r)) byRole.set(r, new Set());
      byRole.get(r).add(facOf(w, p));
    }
    if ([...byRole.values()].some(fs => fs.size > 1)) count('roleAtTwoFacilities');
  }
  const heldAll = resolved.controllers.flatMap(c => c.primary);
  if (new Set(heldAll.filter(p => carrierHull(w, facOf(w, p))).map(p => facOf(w, p))).size > 1) count('twoCarriersHeld');
  if (heldAll.filter(p => roleOf(w, p) === 'TAC_C2').length > 1) count('twoTacC2Held');
}

let worldIndex = 0;

test(`role rules hold over generated holdings (${RUNS} runs${SEED === undefined ? '' : `, seed ${SEED}`}${PATH ? `, path ${PATH}` : ''})`, () => {
  fc.assert(fc.property(worldArb(fc, { maxFields: 12 }), holdingArb(fc), fc.array(opArb(fc), { minLength: 1, maxLength: 12 }), (spec, holding, ops) => {
    const w = buildWorld(spec);
    const ctx = { w, worldIndex: worldIndex++, holding, controllers: [] };
    const resolved = signOnHolding(w, holding);
    ctx.controllers = resolved.controllers.map(c => c.id);
    checkHolding(ctx, resolved);
    for (const f of facilityIds(w)) checkStatuses(ctx, f);
    for (const op of ops) runOp(ctx, op);
    for (const f of facilityIds(w)) checkStatuses(ctx, f);
  }), { numRuns: RUNS, seed: SEED, path: PATH, endOnFailure: true, includeErrorInReport: true });
});

test('fifty fields: the same properties on worlds of fifty fields (H156)', () => {
  fc.assert(fc.property(
    fc.record({ fields: fc.array(fc.record({ ap: fc.boolean(), twoGc: fc.boolean(), handoff: fc.boolean(), consolCtr: fc.boolean() }), { minLength: 50, maxLength: 50 }), carriers: fc.integer({ min: 1, max: 3 }), tacticals: fc.integer({ min: 1, max: 2 }) }),
    holdingArb(fc), fc.array(opArb(fc), { minLength: 8, maxLength: 16 }),
    (spec, holding, ops) => {
      const w = buildWorld(spec);
      const ctx = { w, worldIndex: worldIndex++, holding, controllers: [] };
      const resolved = signOnHolding(w, holding);
      ctx.controllers = resolved.controllers.map(c => c.id);
      checkHolding(ctx, resolved);
      for (const op of ops) runOp(ctx, op);
      for (const f of facilityIds(w)) checkStatuses(ctx, f);
    }), { numRuns: 2, seed: SEED, path: PATH, endOnFailure: true, includeErrorInReport: true });
});

// ── the exhaustive pass (H156 "any pair") ──

/** One field of each kind, the first without AP but with two GC and a departureHandoff (the hard ones go first). */
const EXHAUSTIVE_SPEC = {
  fields: [
    { ap: false, twoGc: true, handoff: true, consolCtr: true },
    { ap: true, twoGc: false, handoff: false, consolCtr: true },
    { ap: false, twoGc: false, handoff: true, consolCtr: false },
    { ap: true, twoGc: true, handoff: false, consolCtr: false },
    { ap: false, twoGc: false, handoff: false, consolCtr: true },
  ],
  carriers: 2, tacticals: 1,
};

test('exhaustive: every role pair × {same Facility, other Facility} the world can hold, once', () => {
  const w = buildWorld(EXHAUSTIVE_SPEC);
  const ctx = { w, worldIndex: worldIndex++, holding: null, controllers: [] };
  // the generated fields first: they have the Strips
  const order = [...w.model.positions].sort((a, b) => Number(!/^F\d/.test(a)) - Number(!/^F\d/.test(b)));
  const roles = [...new Set(order.map(p => roleOf(w, p)))];
  let n = 0;
  for (let i = 0; i < roles.length; i++) {
    for (let j = i; j < roles.length; j++) {
      for (const same of [true, false]) {
        let pair = null;
        for (const p1 of order.filter(p => roleOf(w, p) === roles[i])) {
          const p2 = order.find(p => p !== p1 && roleOf(w, p) === roles[j] && (facOf(w, p) === facOf(w, p1)) === same);
          if (p2) { pair = [p1, p2]; break; }
        }
        if (!pair) continue;
        count(same ? 'pairsSame' : 'pairsOther');
        const x = { id: `x${n}`, primary: pair, observing: [] };
        const y = { id: `y${n}`, primary: [], observing: [pair[0]] };
        n += 1;
        signOnAll(w, x);
        signOnAll(w, y);
        ctx.holding = { pair, same };
        ctx.controllers = [x.id, y.id];
        checkHolding(ctx, { controllers: [x, y] });
        const ops = [];
        for (const [k, acting] of pair.entries()) {
          const o = (kind, a, b, flag) => ({ kind, acting, a, b, c: 0, flag });
          ops.push(o('nlaPick', 0, k, false), o('propose', 0, 0, false), o('propose', 1, 1, false), o('propose', 0, 1, true), o('propose', 1, 0, true),
            o('transfer', 0, k, false), o('foreign', 0, k, k === 1), o('carrier', 0, 1, k === 0), o('runway', 0, 0, true), o('runway', 0, 0, false),
            { kind: 'setPositions', a: n + k, b: 0, c: 0, flag: true });
          for (const a of [0, 1, 2, 3]) ops.push(o('nla', a, k, false));
        }
        ops.push({ kind: 'notHolding', a: 0, b: 1, c: 1, flag: true }, { kind: 'notHolding', a: 0, b: 0, c: 0, flag: false }, { kind: 'hat', a: 0, b: 0, c: 0, flag: false });
        for (const op of ops) runOp(ctx, op);
        for (const f of new Set(pair.map(p => facOf(w, p)))) checkStatuses(ctx, f);
        for (const f of new Set([...heldBy(w, x.id), ...observedBy(w, x.id), ...observedBy(w, y.id), ...pair].map(p => facOf(w, p)))) {
          setPositions(w, sessionOf(x.id), f, []);
          setPositions(w, sessionOf(y.id), f, []);
        }
      }
    }
  }

  // The pairs above use up the seeded Strips; the hard cases again, each on a fresh Strip of a second world.
  const v = buildWorld(EXHAUSTIVE_SPEC);
  const vtx = { w: v, worldIndex: worldIndex++, holding: null, controllers: [] };
  const scenario = (holding, steps) => {
    for (const c of holding) signOnAll(v, { observing: [], ...c });
    vtx.holding = holding;
    for (const [controller, op] of steps) { vtx.controllers = [controller]; runOp(vtx, { a: 0, b: 0, c: 0, flag: false, ...op }); }
    for (const c of holding) for (const f of new Set(c.primary.map(p => facOf(v, p)))) setPositions(v, sessionOf(c.id), f, []);
  };
  // a field without AP: its DEPARTED press hands the departure to CTR across Facilities
  scenario([{ id: 'lc', primary: ['F3_LC'] }, { id: 'ctr', primary: ['CTR'] }], [['lc', { kind: 'nla', acting: 'F3_LC' }], ['ctr', { kind: 'accept' }]]);
  // a field AP's HANDED_OFF departure to CTR (the topology's), CTR's own controller accepts
  scenario([{ id: 'ap', primary: ['F2_AP'] }, { id: 'ctr', primary: ['CTR'] }], [['ap', { kind: 'propose', acting: 'F2_AP', flag: true }], ['ctr', { kind: 'accept' }]]);
  // a field without AP: CTR hands its arrival to the tower, which accepts (the human's ruling of 2026-12-03)
  scenario([{ id: 'ctr', primary: ['CTR'] }, { id: 'lc', primary: ['F3_LC'] }], [['ctr', { kind: 'propose', acting: 'CTR', flag: true, to: 'F3_LC' }], ['lc', { kind: 'accept' }]]);
  // the pick of two GC, and a transfer inside the Facility
  scenario([{ id: 'cd', primary: ['F1_CD', 'F1_GC1', 'F1_GC2'] }], [['cd', { kind: 'nla', acting: 'F1_CD' }], ['cd', { kind: 'transfer', acting: 'F1_GC1' }], ['cd', { kind: 'transfer', acting: 'F1_GC2' }],
    ['cd', { kind: 'setPositions', a: facilityIds(v).indexOf('FLD1'), b: 0b11 }]]);

  // a world whose only AP is the shipped Incirlik's: a field without AP never finds that one by role
  const u = buildWorld({ fields: [{ ap: false, twoGc: false, handoff: true, consolCtr: false }, { ap: false, twoGc: true, handoff: false, consolCtr: true }], carriers: 1, tacticals: 1 });
  const utx = { w: u, worldIndex: worldIndex++, holding: { all: true }, controllers: [] };
  signOnAll(u, { id: 'all', primary: u.model.positions.filter(p => /^(F\d+_|AP$|CTR$)/.test(p)), observing: [] });
  for (const f of facilityIds(u)) checkStatuses(utx, f);

  const zero = Object.entries(COUNTS).filter(([, v]) => v === 0).map(([k]) => k);
  assert.deepEqual(zero, [], `every case is made at least once: ${JSON.stringify(COUNTS)}`);
});

// The defect this generator found (ROLES-S6-S7-QUESTIONS, proof lane's question 2): CTR's ARRIVAL topology offered a
// tower whose file names CTR in `arrivalFrom`, but the PROPOSE refused it (LC's grant took no HANDOFF). The human ruled
// on 2026-12-03 that the tower takes it (FAA: Center provides approach control at a field without one): every generated
// field without AP now names CTR in its tower's arrivalFrom, and the properties above hold for it. Here, the one walk.
test('a field without AP: CTR\'s ARRIVAL is offered to its tower, the PROPOSE is taken, the tower ACCEPTs at HANDED_TO_TOWER', () => {
  const w = buildWorld({ fields: [{ ap: false, twoGc: false, handoff: true, consolCtr: false }], carriers: 1, tacticals: 1 });
  assert.ok(handoffTargetsOf(w.efsp.facilityConfig)('CTR', 'ARRIVAL').some(t => t.positionId === 'F1_LC'), 'offered');
  assert.ok(w.efsp.snapshotFor().facilityTopology.find(f => f.facilityId === 'FLD1').positions.find(p => p.positionId === 'F1_LC').receives.includes('ARRIVAL'));
  const s = w.efsp.boardStoreFor('CENTER').getAll().find(x => x.stripType === 'ARRIVAL' && x.ownerPositionId === 'CTR' && x.state === 'INBOUND');
  assert.ok(s, 'CTR holds the field\'s arrival');
  setPositions(w, sessionOf('ctr'), 'CENTER', ['CTR']);
  setPositions(w, sessionOf('lc'), 'FLD1', ['F1_LC']);
  const proposed = mutate(w, sessionOf('ctr'), 'CTR', s, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'FLD1', toPositionId: 'F1_LC' }).ack;
  assert.equal(proposed.ok, true, JSON.stringify(proposed));
  const r = w.efsp.boardStoreFor('FLD1').getStrip(proposed.strip.coordination.peerStripId);
  assert.equal(r.state, 'HANDED_TO_TOWER');
  const accepted = mutate(w, sessionOf('lc'), 'F1_LC', r, { kind: 'HANDOFF', action: 'ACCEPT' }).ack;
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.equal(accepted.strip.bayId, 'f1-lc-arrivals');
});
