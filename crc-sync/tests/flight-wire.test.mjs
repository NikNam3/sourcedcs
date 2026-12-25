// The flight wire: one handler per message, the ack, and the one delta per store change (STATE-MODEL-PLAN-S2 Task 12;
// docs/wip/DES-STATE-MODEL.md §5.1, §5.4, §5.7, §7, §8; Review Focus 2; questions.md Q6, Q9, Q13, Q27, Q35, Q37, Q41).
// A real flight store over the fixture lookups, two or more hub-like sessions; every round trip's frames go through
// filterForSession for every session, as WsHub#deliverEfsp does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { wireKit } from './helpers/flight-wire-kit.mjs';
import { INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { ROLES } = require('../src/facility/roles.js');

const IFR = { rules: 'IFR', airborne: false };

/** CD's session and GC's; VIPER11 made by CD (HELD by CD, S3) and offered to GC, so both see it. */
function offered(opts) {
  const w = wireKit(opts);
  const cd = w.session('alice', ['CD']);
  const gc = w.session('bob', ['GC']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'HO GC'));
  return { w, cd, gc, f };
}

const only = (out, s) => {
  const got = out.get(s);
  assert.equal(got.length, 1, `one frame, got ${JSON.stringify(got)}`);
  return got[0];
};

test('entry applies and both sessions get one delta (DES §5.7, §8; Q41)', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  const gc = w.session('bob', ['GC']);
  assert.equal(cd.snapshot.type, 'flight-snapshot');

  const made = w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  assert.equal(made.frames.length, 1);
  const cdMade = only(made.out, cd);
  assert.equal(cdMade.type, 'flight-delta');
  assert.deepStrictEqual(cdMade.records.updated.map(r => r.id), [f]);
  assert.equal(cdMade.items[0].id, made.ack.itemId);
  // GC is no party yet: its delta is empty but keeps its sequence with the heartbeat's
  const gcMade = only(made.out, gc);
  assert.deepStrictEqual(gcMade.records, { updated: [], removed: [] });
  assert.equal(gcMade.flightSeq, w.wire.heartbeat().flightSeq);

  w.ok(cd, 'flight-entry', w.entry('CD', f, 'HO GC'));
  const r = w.ok(cd, 'flight-entry', w.entry('CD', f, '120 CW GC'));
  assert.deepStrictEqual(Object.keys(r.ack).sort(), ['clientMutationId', 'itemId', 'ok', 'type', 'version']);
  assert.equal(r.ack.type, 'flight-ack');
  assert.equal(r.frames.length, 1, 'handle answers the ack; the delta is the store change\'s one frame');
  for (const s of [cd, gc]) {
    const d = only(r.out, s);
    assert.deepStrictEqual(d.records.updated.map(x => [x.id, x.facts.vertical.state, x.facts.vertical.version]), [[f, 'ASSIGNED', 1]]);
    assert.deepStrictEqual(d.items.map(i => i.id), [r.ack.itemId]);
    assert.equal(d.flightSeq, w.store.seq);
    assert.equal(d.flightEpoch, w.store.epoch);
    assert.equal(d.options[f][s === cd ? 'CD' : 'GC'].vertical.version, 1);
  }
  assert.deepStrictEqual(w.outside, [], 'nothing went past the round trip');
});

test('second writer is stale, both get the delta (Review Focus 2; DES §5.1 versions)', () => {
  const { w, cd, gc, f } = offered();
  const first = w.entry('CD', f, '120 CW GC');
  const second = w.entry('GC', f, '150');          // based on the same version, before the first landed
  const a = w.ok(cd, 'flight-entry', first);
  const b = w.send(gc, 'flight-entry', second);
  assert.equal(b.ack.ok, false);
  assert.equal(b.ack.refusal.code, 'STALE_FACT');
  assert.match(b.ack.refusal.detail, /version 1, the entry was based on 0/);
  assert.deepStrictEqual(b.frames, [], 'a refusal changes nothing and sends nothing');
  for (const s of [cd, gc]) assert.equal(only(a.out, s).records.updated[0].facts.vertical.values.alt, 120);
  assert.equal(w.store.world().flights[f].facts.vertical.values.alt, 120);
});

test('the message is checked (DES §5.7; Q41)', () => {
  const { w, cd, f } = offered();
  const seq = w.store.seq;
  const refused = (body, type = 'flight-entry') => {
    const r = w.send(cd, type, body);
    assert.equal(r.ack.ok, false, JSON.stringify(body));
    assert.deepStrictEqual(r.frames, []);
    return r.ack.refusal;
  };
  const body = w.entry('CD', f, '120');
  const { basedOn, ...none } = body;
  assert.equal(refused(none).detail, 'flight-entry: basedOn is required');
  assert.deepStrictEqual(refused({ ...body, basedOn: { facts: {}, relations: {} } }), { code: 'BAD_ARGS', detail: 'basedOn names no version of vertical' });
  assert.equal(refused({ ...body, kind: 'maintain' }).detail, 'flight-entry: unknown key kind', 'no client names a kind');
  for (const bad of [{ facts: { vertical: -1 }, relations: {} }, { facts: {} }, { facts: {}, relations: {}, places: {} }, 3]) {
    assert.equal(refused({ ...body, basedOn: bad }).detail, 'flight-entry: basedOn is { facts, relations }, each the versions by name');
  }
  assert.equal(refused({ ...body, text: '060 '.repeat(200) }).detail, 'flight-entry: text is text of at most 500 characters');
  assert.equal(refused({ ...body, subjectId: 'f999' }).code, 'UNKNOWN_SUBJECT');
  assert.equal(refused({ ...body, text: 'ZZZZ' }).code, 'UNKNOWN_TOKEN');
  const old = w.wire.handle(cd, { type: 'flight-entry', version: 2, clientMutationId: 'x', hat: 'CD', subjectId: f, text: '120' });
  assert.deepStrictEqual(old.ack.refusal, { code: 'BAD_ARGS', detail: 'flight-entry: version is 1' });
  assert.equal(old.ack.clientMutationId, 'x');
  assert.equal(w.store.seq, seq);
});

test('unknown hat (UNKNOWN_POSITION: only the session\'s own hats)', () => {
  const { w, cd, f } = offered();
  const seq = w.store.seq;
  const r = w.send(cd, 'flight-entry', w.entry('GC', f, '120'));
  assert.equal(r.ack.refusal.code, 'UNKNOWN_POSITION');
  assert.deepStrictEqual(r.frames, []);
  const nobody = w.wire.handle({}, { type: 'flight-undo', version: 1, clientMutationId: 'y', hat: 'CD', subjectId: f });
  assert.equal(nobody.ack.refusal.code, 'UNKNOWN_POSITION', 'a session with no controller holds no hat');
  assert.equal(w.store.seq, seq);
});

test('answer grants the release (4-3-4 b; H202; DES §5.4; Q9: RQD typed on the runway end)', () => {
  const w = wireKit();
  const ap = w.session('carol', ['AP']);
  const cd = w.session('alice', ['CD']);
  const gc = w.session('bob', ['GC']);
  w.ok(ap, 'flight-entry', w.entry('AP', 'LTAG/05', 'HFR'));
  assert.equal(w.store.world().places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');

  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER21', ...IFR });
  const f = w.flightNamed('VIPER21').id;
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'C'));
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'GC'));
  const [handoff] = w.openTo('GC');
  w.ok(gc, 'flight-answer', { hat: 'GC', requestId: handoff.id, answer: 'grant' });
  w.ok(gc, 'flight-entry', w.entry('GC', f, 'T A 05'));
  const queued = w.ok(gc, 'flight-entry', w.entry('GC', f, 'HS 05'));
  const [release] = w.openTo('AP');
  assert.deepStrictEqual([release.fact, release.from, release.transition.kind], ['clearance', 'system', 'released']);
  // AP's session is now shown the flight, with the request as a cue on its options (DES §5.7 "requests ride as none")
  const apSees = only(queued.out, ap);
  assert.deepStrictEqual(apSees.records.updated.map(r => r.id), [f]);
  assert.deepStrictEqual(apSees.options[f].AP.requests, [{ requestId: release.id, fact: 'clearance', kind: 'released', from: 'system', shape: 'none' }]);
  assert.deepStrictEqual(apSees.requests.updated.map(r => r.id), [release.id]);

  // GC may not release (H202), and a grant needs the addressee
  assert.equal(w.send(gc, 'flight-answer', { hat: 'GC', requestId: release.id, answer: 'grant' }).ack.refusal.code, 'NOT_ADDRESSEE');
  const granted = w.ok(ap, 'flight-answer', { hat: 'AP', requestId: release.id, answer: 'grant' });
  assert.equal(w.store.world().flights[f].facts.clearance.state, 'RELEASED');
  const d = only(granted.out, ap);
  // the answered request was AP's only link: the flight leaves AP's session (DES §11 "AP sees a departure at its release
  // request"; it sees it again when LC hands it off)
  assert.deepStrictEqual(d.requests.removed, [release.id]);
  assert.deepStrictEqual(d.records.removed, [f]);
  assert.equal(d.options[f], null);
  assert.deepStrictEqual(only(granted.out, gc).records.updated.map(r => [r.id, r.facts.clearance.state]), [[f, 'RELEASED']]);
});

test('undo (DES §7; S7)', () => {
  const { w, cd, f } = offered();
  w.ok(cd, 'flight-entry', w.entry('CD', f, '120 CW GC'));
  const r = w.ok(cd, 'flight-undo', { hat: 'CD', subjectId: f });
  const v = w.store.world().flights[f].facts.vertical;
  assert.deepStrictEqual([v.state, v.values.alt, v.version], ['ASSIGNED', null, 2], 'the old content, a new version (H226)');
  assert.equal(only(r.out, cd).records.updated[0].facts.vertical.values.alt, null);
  assert.equal(w.send(cd, 'flight-undo', { hat: 'CD', subjectId: 'f999' }).ack.refusal.code, 'NOT_UNDOABLE');
});

test('create and end (Q13, Q35, DES §5.1; ADR 0175 §7)', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  // IFR: a code from the allocator; VFR: none (ADR 0175 §7). A client's planRef is stripped (Q13; ADR 0175 §3)
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR, planRef: 'dd1801/9', aircraft: { type: 'F16', wake: 'L', military: true } });
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'N123', rules: 'VFR', airborne: true });
  const ifr = w.flightNamed('VIPER11');
  const vfr = w.flightNamed('N123');
  assert.match(ifr.beacon, /^[0-7]{4}$/);
  assert.equal(w.kit.codeAllocator.holderOf(ifr.beacon), ifr.id);
  assert.equal(vfr.beacon, null);
  assert.equal(ifr.planRef, null);
  assert.equal(vfr.facts.surface.state, 'AIRBORNE');
  assert.deepStrictEqual(w.adopted.map(a => [a.hat, a.create.callsign, Object.hasOwn(a.create, 'planRef')]), [['CD', 'VIPER11', false], ['CD', 'N123', false]]);

  // a refused create gives its code back, and its refusal is not spread over the ack (mid review: heldBy)
  const held = w.kit.codeAllocator.snapshot();
  const dup = w.send(cd, 'flight-create', { hat: 'CD', callsign: 'viper11', ...IFR });
  assert.deepStrictEqual(dup.ack.refusal, { code: 'CALLSIGN_IN_USE', heldBy: ifr.id, detail: 'VIPER11' });
  assert.equal(Object.hasOwn(dup.ack, 'subjectId'), false);
  assert.deepStrictEqual(w.kit.codeAllocator.snapshot(), held);
  assert.equal(w.send(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', rules: 'IFR' }).ack.refusal.detail,
    'flight-create: airborne is required');
  assert.equal(w.send(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', ...IFR, beacon: '1234' }).ack.refusal.detail,
    'flight-create: unknown key beacon');

  const ended = w.ok(cd, 'flight-end', { hat: 'CD', subjectId: ifr.id });
  assert.deepStrictEqual(w.store.world().flights[ifr.id].life, { state: 'ENDED', reason: 'DROPPED' });
  const d = only(ended.out, cd);
  assert.deepStrictEqual(d.records.removed, [ifr.id]);
  assert.equal(d.options[ifr.id], null);
  assert.equal(d.sections[ifr.id], null);
});

test('bind (S5; Q37; local: the holder, else any party)', () => {
  const { w, cd, gc, f } = offered();
  assert.deepStrictEqual(w.send(gc, 'flight-bind', { hat: 'GC', subjectId: f, trackId: 't7' }).ack.refusal, { code: 'NOT_WRITER', by: 'CD' });
  assert.deepStrictEqual(w.feed.calls, [], 'a refused writer never reaches the feed');
  const r = w.ok(cd, 'flight-bind', { hat: 'CD', subjectId: f, trackId: 't7' });
  assert.deepStrictEqual(w.feed.calls, [[f, 't7']], 'the world feed binds by hand (Task 10 owns Q37)');
  assert.equal(r.ack.itemId, undefined, 'a binding writes no item (S5)');
  assert.equal(only(r.out, gc).records.updated[0].bindings.track, 't7');

  // the feed's refusal is the ack's (Q37: a track another flight holds by hand)
  w.feed.answer = { refusal: 'BAD_ARGS', detail: 'bound to VIPER12' };
  const no = w.send(cd, 'flight-bind', { hat: 'CD', subjectId: f, trackId: 't9' });
  assert.deepStrictEqual(no.ack.refusal, { code: 'BAD_ARGS', detail: 'bound to VIPER12' });
  assert.deepStrictEqual(no.frames, []);
  w.feed.answer = null;
  w.ok(cd, 'flight-bind', { hat: 'CD', subjectId: f, trackId: null });
  assert.deepStrictEqual(w.feed.calls.at(-1), [f, null], 'null unbinds');
  assert.equal(w.send(cd, 'flight-bind', { hat: 'CD', subjectId: f }).ack.refusal.detail, 'flight-bind: trackId is required');
  assert.equal(w.send(cd, 'flight-bind', { hat: 'CD', subjectId: 'f999', trackId: 't1' }).ack.refusal.code, 'UNKNOWN_SUBJECT');
});

test('view marks are per Facility (DES §5.1 View; Q27)', () => {
  const w = wireKit({ over: { roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR } } });
  const cd = w.session('alice', ['CD']);
  const ctr = w.session('dave', ['CTR']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'CTR')); // CTR is a party through the frequency

  const a = w.ok(cd, 'flight-view', { hat: 'CD', subjectId: f, colour: 'amber', order: 1 });
  assert.deepStrictEqual(only(a.out, cd).views, { INCIRLIK: { [f]: { colour: 'amber', order: 1 } } });
  assert.deepStrictEqual(only(a.out, ctr).views, {});
  const b = w.ok(ctr, 'flight-view', { hat: 'CTR', subjectId: f, remarks: 'VIA TARSU' });
  assert.deepStrictEqual(only(b.out, ctr).views, { CENTER: { [f]: { remarks: 'VIA TARSU' } } });
  assert.deepStrictEqual(only(b.out, cd).views, {});
  assert.deepStrictEqual(w.store.views(), { INCIRLIK: { [f]: { colour: 'amber', order: 1 } }, CENTER: { [f]: { remarks: 'VIA TARSU' } } });

  // the holder's Facility does not dismiss (Q27); another Facility's dismissal takes the flight off its sessions only
  assert.deepStrictEqual(w.send(cd, 'flight-view', { hat: 'CD', subjectId: f, dismissed: true }).ack.refusal,
    { code: 'BAD_ARGS', detail: 'you hold control: end it' });
  const gone = w.ok(ctr, 'flight-view', { hat: 'CTR', subjectId: f, dismissed: true });
  assert.deepStrictEqual(only(gone.out, ctr).records.removed, [f]);
  assert.deepStrictEqual(only(gone.out, cd).records, { updated: [], removed: [] });
  assert.equal(w.send(cd, 'flight-view', { hat: 'CD', subjectId: f }).ack.refusal.detail,
    'flight-view: names one of order, colour, remarks, dismissed');
});

test('a change frame sent without its filter carries nothing; other frames pass (DES §8)', () => {
  const { w, cd, f } = offered();
  const r = w.send(cd, 'flight-entry', w.entry('CD', f, '120 CW GC'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.frames[0])),
    { version: 1, type: 'flight-delta', flightSeq: w.store.seq, flightEpoch: w.store.epoch });
  const other = { version: 1, type: 'efsp-heartbeat' };
  assert.equal(w.wire.filterForSession(cd, other), other);
  assert.equal(w.wire.handles('flight-entry'), true);
  assert.equal(w.wire.handles('efsp-mutation'), false);
});

test('a resent clientMutationId applies nothing and answers the first ack (ADR 0081; replay.js)', () => {
  const { w, cd, f } = offered();
  const msg = { type: 'flight-entry', version: 1, clientMutationId: 'dup1', ...w.entry('CD', f, '120 CW GC') };
  const first = w.wire.handle(cd, msg);
  assert.equal(first.ack.ok, true);
  assert.equal(first.frames.length, 1);
  const seq = w.store.seq;
  const reconnected = { controllerId: 'alice' };            // a new socket, the same controller
  const again = w.wire.handle(reconnected, { ...msg });
  assert.deepStrictEqual(again.ack, first.ack);
  assert.deepStrictEqual(again.frames, []);
  assert.equal(w.store.seq, seq);

  // a refusal is answered again as it was, and applies nothing either
  const stale = { ...msg, clientMutationId: 'dup2' };
  const r1 = w.wire.handle(cd, stale);
  assert.equal(r1.ack.refusal.code, 'STALE_FACT');
  assert.deepStrictEqual(w.wire.handle(cd, stale).ack, r1.ack);
  // another controller's clientMutationId is its own
  w.setHats('bob', ['GC']);
  const other = w.wire.handle({ controllerId: 'bob' }, { ...msg, hat: 'GC' });
  assert.notDeepStrictEqual(other.ack, first.ack);
  // a hat refusal is not remembered: once the hat is held, the same message applies
  const undo = { type: 'flight-undo', version: 1, clientMutationId: 'u1', hat: 'GC', subjectId: f };
  assert.equal(w.wire.handle(cd, undo).ack.refusal.code, 'UNKNOWN_POSITION');
  const u = { ...undo, hat: 'CD' };
  const undone = w.wire.handle(cd, u);
  assert.equal(undone.ack.ok, true);
  const afterUndo = w.store.seq;
  assert.deepStrictEqual(w.wire.handle(cd, u).ack, undone.ack, 'one undo, not two');
  assert.equal(w.store.seq, afterUndo);
  // past the retry window (10 min, wall time) the id is new again
  w.kit.t.wall += 10 * 60 * 1000 + 1;
  const late = w.wire.handle(cd, u);
  assert.notDeepStrictEqual(late.ack, undone.ack);
});

test('an item carries only what the session is shown (DES §6.1 read scope; item-scope.js)', () => {
  const { w, cd, gc, f } = offered();
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', ...IFR });
  const f2 = w.flightNamed('VIPER12').id;
  // an item wholly on a flight GC is not shown: GC's delta only moves flightSeq
  const r = w.ok(cd, 'flight-entry', w.entry('CD', f2, '120'));
  const d = only(r.out, gc);
  assert.deepStrictEqual([d.items, d.records, d.options], [[], { updated: [], removed: [] }, {}]);
  assert.equal(d.flightSeq, w.store.seq);
  assert.ok(w.wire.snapshotFor(gc).items.every(i => i.changes.every(c => c.ref.subjectId === undefined || c.ref.subjectId === f)));

  // one item over two flights, GC shown one: the other's change and the cause go
  const { scopedItem } = require('../src/flight-runtime/wire/item-scope.js');
  const item = { id: 'h99', at: 0, source: 'controller', hat: 'CD', cause: { subjectId: f2, fact: 'vertical', kind: 'maintain' },
    changes: [{ ref: { type: 'fact', subjectId: f2, fact: 'vertical' }, from: null, to: null },
      { ref: { type: 'fact', subjectId: f, fact: 'vertical' }, from: null, to: null },
      { ref: { type: 'request', id: 'r50' }, from: null, to: { subjectId: f2, to: 'CD', from: 'system' } },
      { ref: { type: 'relation', id: 'rel51' }, from: null, to: { parties: [{ role: 'a', flightId: f2 }, { role: 'b', positionId: 'GC' }] } }] };
  const seen = scopedItem(item, { subjects: new Set([f]), hats: ['GC'] });
  assert.deepStrictEqual(seen.changes.map(c => c.ref.type + ':' + (c.ref.subjectId ?? c.ref.id)), [`fact:${f}`, 'relation:rel51']);
  assert.equal(seen.cause, null);
  assert.equal(scopedItem(item, { subjects: new Set(), hats: ['AP'] }), null, 'nothing left: not sent');
  assert.equal(scopedItem(item, { subjects: new Set([f, f2]), hats: ['CD'] }), item, 'all shown: the item as it is');
});

// End review R3b M2: a refusal never names a flight or Position the session does not see; a view write needs the flight
// seen by a hat of the session in the hat's Facility.
test('a session learns nothing of a flight it does not see, and cannot mark it (R3b M2)', () => {
  const w = wireKit({ over: { mayCreate: () => true } });
  const cd = w.session('alice', ['CD']);
  const lc = w.session('dave', ['LC']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  assert.deepStrictEqual(w.wire.snapshotFor(lc).records, [], 'LC does not see CD\'s flight');

  const dup = w.send(lc, 'flight-create', { hat: 'LC', callsign: 'VIPER11', ...IFR });
  assert.deepStrictEqual(dup.ack.refusal, { code: 'CALLSIGN_IN_USE', detail: 'callsign in use' }, 'no heldBy: LC does not see it');
  assert.deepStrictEqual(w.send(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR }).ack.refusal.heldBy, f,
    'the session that sees it is told which flight');

  const before = JSON.stringify(w.store.views());
  const v = w.send(lc, 'flight-view', { hat: 'LC', subjectId: f, remarks: 'SEEN YOU' });
  assert.deepStrictEqual(v.ack.refusal, { code: 'UNKNOWN_SUBJECT', detail: f });
  assert.equal(JSON.stringify(w.store.views()), before, 'no mark is written');
  w.ok(cd, 'flight-view', { hat: 'CD', subjectId: f, remarks: 'MINE' });

  const e = w.send(lc, 'flight-entry', { ...w.entry('CD', f, '120'), hat: 'LC' });
  assert.equal(e.ack.ok, false);
  assert.equal(Object.hasOwn(e.ack.refusal, 'by'), false, 'no `by`: the Position working a hidden flight is not named');
  assert.equal(Object.hasOwn(e.ack.refusal, 'candidates'), false);
});

// End review R3b M3: one guard over every flight message.
test('a throwing handler answers INTERNAL_ERROR, is logged and not remembered; what it raised is delivered (R3b M3)', async (t) => {
  const crcLog = (await import('../src/log.js')).default;
  const cap = crcLog.capture(); t.after(() => cap.stop());
  const { w, cd, f } = offered();
  const bind = w.feed.bindByHand;
  w.feed.bindByHand = (flightId, trackId) => { bind(flightId, trackId); throw new Error('boom'); };
  const msg = { type: 'flight-bind', version: 1, clientMutationId: 'same', hat: 'CD', subjectId: f, trackId: 't9' };
  const r = w.wire.handle(cd, msg);
  assert.deepStrictEqual(r.ack, { version: 1, type: 'flight-ack', clientMutationId: 'same', ok: false,
    refusal: { code: 'INTERNAL_ERROR', detail: 'internal error: the message was not applied' } });
  assert.deepStrictEqual(r.frames.length, 1, 'the store\'s change before the throw goes out after the ack');
  assert.ok(cap.lines.some(l => /a flight message threw/.test(l) && /boom/.test(l)), 'logged');
  w.feed.bindByHand = bind;
  assert.equal(w.wire.handle(cd, msg).ack.ok, true, 'not remembered: the same clientMutationId is applied again');
  w.store.world = () => { throw new Error('world gone'); };
  assert.equal(w.wire.handle(cd, { type: 'flight-resync', version: 1 }).ack.refusal.code, 'INTERNAL_ERROR', 'every message');
});

test('a CODE_IN_USE detail names the holder only to a session that sees it, by callsign (R3b M2)', () => {
  const w = wireKit({ over: { mayCreate: () => true } });
  const cd = w.session('alice', ['CD']);
  const lc = w.session('dave', ['LC']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const held = w.flightNamed('VIPER11').beacon;
  // the engine's own words, which the wire scopes (engine/create.js)
  const engine = w.store.apply({ source: 'controller', hat: 'CD', sessionHats: ['CD'],
    create: { callsign: 'VIPER12', ...IFR, beacon: held } });
  assert.equal(engine.refusal.detail, `${held} is held by ${w.flightNamed('VIPER11').id}`);

  const codes = w.kit.codeAllocator;
  const { allocate, release } = codes;
  codes.allocate = () => held;   // the allocator hands out a code a flight holds
  codes.release = () => {};
  try {
    assert.deepStrictEqual(w.send(lc, 'flight-create', { hat: 'LC', callsign: 'VIPER12', ...IFR }).ack.refusal,
      { code: 'CODE_IN_USE', detail: `code ${held} in use` }, 'LC does not see VIPER11');
    assert.deepStrictEqual(w.send(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', ...IFR }).ack.refusal,
      { code: 'CODE_IN_USE', detail: `code ${held} in use by VIPER11` }, 'CD sees it: named by callsign, never by id');
  } finally { codes.allocate = allocate; codes.release = release; }
});

test('flight-suggest: the words valid now, to the sender alone, afresh each time; a flight not seen is UNKNOWN_SUBJECT', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  const gc = w.session('bob', ['GC']);
  const ap = w.session('carol', ['AP']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  const ask = (s, hat, subjectId, id) => w.wire.handle(s, { type: 'flight-suggest', version: 1, clientMutationId: id, hat, subjectId });
  const seq = w.store.seq;
  const got = ask(cd, 'CD', f, 's1');
  assert.deepStrictEqual([got.ack.type, got.ack.version, got.ack.clientMutationId, got.ack.hat, got.ack.subjectId, got.ack.flightSeq, got.frames],
    ['flight-suggestions', 1, 's1', 'CD', f, seq, []]);
  assert.ok(got.ack.parts[0].words.some(x => x.text === 'C' && x.open === false && x.fact === 'clearance'));
  assert.equal(w.store.seq, seq);
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'C'));
  assert.notDeepStrictEqual(ask(cd, 'CD', f, 's1').ack.parts[0].words, got.ack.parts[0].words, 'the same id is asked again, not replayed');
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'HO GC'));
  assert.ok(ask(gc, 'GC', f, 's2').ack.parts[0].words.some(x => x.text === 'UN'), 'the open offer can be answered');
  const hidden = ask(ap, 'AP', f, 's3').ack;
  assert.deepStrictEqual([hidden.type, hidden.ok, hidden.refusal.code], ['flight-ack', false, 'UNKNOWN_SUBJECT']);
  assert.equal(ask(ap, 'CD', f, 's4').ack.refusal.code, 'UNKNOWN_POSITION');
  assert.deepStrictEqual(ask(ap, 'AP', 'LTAG/05', 's5').ack.parts[0].words.map(x => x.text), ['HFR']);
});

test('a CHOOSE comes back with whole entries that answer it', () => {
  const w = wireKit({ over: { fieldsOf: (p) => (p === 'AP' ? ['LTAG', 'LTAN'] : ['LTAG']), mayCreate: () => true } });
  const ap = w.session('alice', ['AP']);
  w.ok(ap, 'flight-create', { hat: 'AP', callsign: 'VIPER11', rules: 'IFR', airborne: true });
  const f = w.flightNamed('VIPER11').id;
  const { ack } = w.send(ap, 'flight-entry', w.entry('AP', f, 'ILS 05'));
  assert.equal(ack.refusal.code, 'CHOOSE');
  assert.deepStrictEqual(ack.refusal.entries, ['ILS LTAG/05']);
});

test('a line of actions: one item, one delta, all or nothing; one undo (H290)', () => {
  const w = wireKit({ over: { mayCreate: () => true } });
  const ap = w.session('alice', ['AP']);
  w.ok(ap, 'flight-create', { hat: 'AP', callsign: 'VIPER11', rules: 'IFR', airborne: true });
  const f = w.flightNamed('VIPER11').id;
  const facts = () => w.store.world().flights[f].facts;
  const line = w.ok(ap, 'flight-entry', w.entry('AP', f, 'L090 060 S210'));
  const d = only(line.out, ap);
  assert.deepStrictEqual(d.items.map(i => [i.id, i.cause.line.map(c => c.kind)]), [[line.ack.itemId, ['heading', 'assign']]]);
  assert.deepStrictEqual([facts().lateral.values.heading, facts().vertical.values.alt, facts().speed.values.kt], [90, 60, 210]);

  const seq = w.store.seq;
  const world = w.store.world();
  const no = w.send(ap, 'flight-entry', w.entry('AP', f, 'R180 S250 TO 05'));
  assert.equal(no.ack.refusal.action, 'TO 05');
  assert.deepStrictEqual([no.frames, w.store.seq, w.store.world() === world], [[], seq, true], 'nothing of it is left');

  const read = w.entry('AP', f, 'R180 S250');
  w.ok(ap, 'flight-entry', w.entry('AP', f, 'S230'));
  const stale = w.send(ap, 'flight-entry', read).ack.refusal;
  assert.deepStrictEqual([stale.code, stale.action], ['STALE_FACT', 'S250']);
  assert.equal(facts().lateral.values.heading, 90);

  w.ok(ap, 'flight-entry', w.entry('AP', f, 'R180 S250'));
  w.ok(ap, 'flight-undo', { hat: 'AP', subjectId: f });
  assert.deepStrictEqual([facts().lateral.values.heading, facts().speed.values.kt], [90, 230], 'one undo, the whole line');
});

test('an action another own hat may make is made as that hat; without that hat it is refused (H290)', () => {
  const w = wireKit({ over: { mayCreate: () => true } });
  const twr = w.session('alice', ['GC', 'LC']);
  w.ok(twr, 'flight-create', { hat: 'LC', callsign: 'DUKE1', rules: 'VFR', airborne: true });
  const f = w.flightNamed('DUKE1').id;
  w.ok(twr, 'flight-entry', w.entry('GC', f, 'LD 05'));
  assert.equal(w.store.items(f).at(-1).hat, 'LC');
  w.setHats('alice', ['GC']);
  assert.deepStrictEqual(w.send(twr, 'flight-entry', w.entry('GC', f, 'TG 05')).ack.refusal, { code: 'NOT_WRITER' },
    'no `by`: GC alone does not see the flight');
});

test('a CHOOSE inside a line comes back with whole lines (H290)', () => {
  const w = wireKit({ over: { fieldsOf: (p) => (p === 'AP' ? ['LTAG', 'LTAN'] : ['LTAG']), mayCreate: () => true } });
  const ap = w.session('alice', ['AP']);
  w.ok(ap, 'flight-create', { hat: 'AP', callsign: 'VIPER11', rules: 'IFR', airborne: true });
  const f = w.flightNamed('VIPER11').id;
  const { ack } = w.send(ap, 'flight-entry', w.entry('AP', f, 'L090 ILS 05 030 S180 LC'));
  assert.deepStrictEqual([ack.refusal.code, ack.refusal.entries], ['CHOOSE', ['L090 ILS LTAG/05 030 S180 LC']]);
  assert.deepStrictEqual(Object.keys(ack.refusal).sort(), ['action', 'candidates', 'code', 'detail', 'entries']);
  w.ok(ap, 'flight-entry', w.entry('AP', f, ack.refusal.entries[0]));
});

test('flight-suggest behind finished words: the words that go on, and those that come next (H290)', () => {
  const w = wireKit({ over: { mayCreate: () => true } });
  const ap = w.session('alice', ['AP']);
  w.ok(ap, 'flight-create', { hat: 'AP', callsign: 'VIPER11', rules: 'IFR', airborne: true });
  const f = w.flightNamed('VIPER11').id;
  const parts = w.send(ap, 'flight-suggest', { hat: 'AP', subjectId: f, text: 'L090 060 S210' }).ack.parts;
  assert.deepStrictEqual(parts.map(p => p.before), ['L090 060 ', 'L090 060 S210 ']);
});

test('an FC with no route is the frequency alone, and its ack says no handoff was made (H212)', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', ...IFR });
  const along = w.ok(cd, 'flight-entry', w.entry('CD', w.flightNamed('VIPER11').id, 'FC GC'));
  assert.equal(along.ack.note, undefined, 'along a route it is the offer');
  const alone = w.ok(cd, 'flight-entry', w.entry('CD', w.flightNamed('VIPER12').id, 'FC AP'));
  assert.equal(alone.ack.note, 'frequency only, no handoff to AP');
  assert.equal(w.flightNamed('VIPER12').facts.frequency.values.position, 'AP');
});

test('SAY: offered and taken only when the pilot has something to say again, by the hats of the session; no history item', () => {
  let heardBy = null;
  const asked = [];
  const canRepeat = (_id, hats) => hats.includes(heardBy);
  const w = wireKit({ pilotVoices: { canRepeat, repeat: (id, hats) => canRepeat(id, hats) && asked.push(id) > 0 } });
  const cd = w.session('alice', ['CD']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  const f = w.flightNamed('VIPER11').id;
  const words = (text) => w.send(cd, 'flight-suggest', { hat: 'CD', subjectId: f, ...(text ? { text } : {}) }).ack.parts.flatMap(p => p.words).filter(x => x.fact === 'say');
  assert.deepStrictEqual(words(), []);
  assert.equal(w.send(cd, 'flight-entry', w.entry('CD', f, 'SAY')).ack.refusal.code, 'NOTHING_SAID');
  heardBy = 'CD';
  assert.deepStrictEqual(words(), [{ text: 'SAY', open: false, fact: 'say' }]);
  assert.deepStrictEqual(words('120'), [], 'alone on its line');
  const { seq } = w.store;
  assert.equal(w.send(cd, 'flight-entry', w.entry('CD', f, 'say ')).ack.ok, true);
  assert.deepStrictEqual([asked, w.store.seq], [[f], seq]);
});
