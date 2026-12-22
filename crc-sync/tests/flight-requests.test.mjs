// Requests, the pending transitions (STATE-MODEL-PLAN-S1 Task 9; docs/wip/DES-STATE-MODEL.md §5.4; questions.md Q12 b,
// Q21/H214, Q23; ruling R4). One table row per answer, each cited, plus Review Focus 4 (`answer after close`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { openRequest, answerRequest, voidIfMoved, rebase, oldestFor, compareIds, isOpen } = require('../src/flight/requests.js');
const { isRefusal } = require('../src/flight/refusal.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

// GC offers f1 to LC (a handoff); LC asks AP for f2's release.
// `state` in `over` stands for the answers that got the request there.
const opened = (base, { state, ...over }) => {
  const r = openRequest({ ...base, ...over });
  return state ? { ...r, state } : r;
};
const handoff = (over = {}) => opened({ id: 'r1', subjectId: 'f1', fact: 'control',
  transition: { kind: 'agree', args: { to: 'LC' } }, from: 'GC', to: 'LC', basedOnVersion: 3 }, over);
const releaseReq = (over = {}) => opened({ id: 'r2', subjectId: 'f2', fact: 'clearance',
  transition: { kind: 'released', args: {} }, from: 'LC', to: 'AP', basedOnVersion: 1 }, over);
const pointOut = () => openRequest({ id: 'r3', subjectId: 'f1', relation: { kind: 'pointOut', id: 'x9' },
  transition: { kind: 'approve', args: {} }, from: 'GC', to: 'AP', basedOnVersion: 0 });

const grantOf = (fact, kind, args) => ({ source: 'grant', subjectId: 'f1', fact, kind, args });

// [cite, request, answer, want]; want: { state, restrictions?, apply (null = none), rebase? } or a refusal code.
const ROWS = [
  ['2-1-18; DES §5.4', handoff(), { hat: 'LC', answer: 'grant' },
    { state: 'GRANTED', apply: grantOf('control', 'agree', { to: 'LC' }) }],
  ['2-1-18; DES §5.4', handoff(), { hat: 'LC', answer: 'grant', args: { at: 12 } },
    { state: 'GRANTED', apply: grantOf('control', 'agree', { to: 'LC', at: 12 }) }],
  ['2-1-18; 5-4-6 b; 5-4-5 i', handoff(), { hat: 'LC', answer: 'grantWithRestrictions', args: { restrictions: 'MAINT 040' } },
    { state: 'GRANTED_WITH_RESTRICTIONS', restrictions: 'MAINT 040',
      apply: grantOf('control', 'agree', { to: 'LC', restrictions: 'MAINT 040' }) }],
  ['2-1-18; 5-4-7 b 3', pointOut(), { hat: 'AP', answer: 'grantWithRestrictions', args: { restrictions: 'AOB 030' } },
    { state: 'GRANTED_WITH_RESTRICTIONS', restrictions: 'AOB 030',
      apply: { source: 'grant', subjectId: 'f1', relation: 'pointOut', relationId: 'x9', kind: 'approve',
        args: { restrictions: 'AOB 030' } } }],
  ['2-1-18', handoff(), { hat: 'LC', answer: 'grantWithRestrictions', args: { restrictions: '  ' } }, 'BAD_ARGS'],
  ['2-1-18', handoff(), { hat: 'LC', answer: 'grantWithRestrictions', args: {} }, 'BAD_ARGS'],
  // restrictions are their own answer (2-1-18 "(restrictions) APPROVED")
  ['2-1-18', handoff(), { hat: 'LC', answer: 'grant', args: { restrictions: 'MAINT 040' } }, 'BAD_ARGS'],
  // "stand by" is not an approval or denial: the request stays, nothing applies
  ['2-1-18', handoff(), { hat: 'LC', answer: 'standBy' }, { state: 'STANDING_BY', apply: null }],
  ['2-1-18; questions.md Q4 a', handoff({ state: 'STANDING_BY' }), { hat: 'LC', answer: 'standBy' }, 'BAD_TRANSITION'],
  // HOLD n: stand by with an expected delay, which holds the release and re-bases the request (Q12 b)
  ['2-1-18; 4-3-4 b', releaseReq(), { hat: 'AP', answer: 'standBy', args: { expectedDelay: 10 } },
    { state: 'STANDING_BY', rebase: true,
      apply: { source: 'grant', subjectId: 'f2', fact: 'clearance', kind: 'holdRelease', args: { expectedDelay: 10 } } }],
  ['2-1-18; 4-3-4 b', releaseReq({ state: 'STANDING_BY' }), { hat: 'AP', answer: 'standBy', args: { expectedDelay: 20 } },
    { state: 'STANDING_BY', rebase: true,
      apply: { source: 'grant', subjectId: 'f2', fact: 'clearance', kind: 'holdRelease', args: { expectedDelay: 20 } } }],
  ['2-1-18; 4-3-4 b', handoff(), { hat: 'LC', answer: 'standBy', args: { expectedDelay: 10 } }, 'BAD_ARGS'],
  // UN changes only the request (H214)
  ['2-1-18; H214', handoff(), { hat: 'LC', answer: 'unable' }, { state: 'REFUSED', apply: null }],
  ['2-1-18; H214', handoff({ state: 'STANDING_BY' }), { hat: 'LC', answer: 'unable' }, { state: 'REFUSED', apply: null }],
  ['2-1-18', handoff(), { hat: 'LC', answer: 'unable', args: { why: 'x' } }, 'BAD_ARGS'],
  // a grant adds args, it never rewrites the proposal's (the grant Input skips authority; mid review finding 9)
  ['2-1-18; DES §5.4', handoff(), { hat: 'LC', answer: 'grant', args: { to: 'AP' } }, 'BAD_ARGS'],
  ['2-1-18; DES §5.4', handoff(), { hat: 'LC', answer: 'grant', args: { to: 'LC' } },
    { state: 'GRANTED', apply: grantOf('control', 'agree', { to: 'LC' }) }],
  ['2-1-18; 5-4-6 b', handoff(), { hat: 'LC', answer: 'grantWithRestrictions', args: { restrictions: 'X', to: 'AP' } }, 'BAD_ARGS'],
  // after HOLD n the release is granted from STANDING_BY (Q12 a, b)
  ['2-1-18; 4-3-4 b-d', releaseReq({ state: 'STANDING_BY' }), { hat: 'AP', answer: 'grant', args: { voidAt: 5 } },
    { state: 'GRANTED', apply: { source: 'grant', subjectId: 'f2', fact: 'clearance', kind: 'released', args: { voidAt: 5 } } }],
  ['DES §5.4', handoff(), { hat: 'GC', answer: 'withdraw' }, { state: 'WITHDRAWN', apply: null }],
  ['DES §5.4', handoff({ state: 'STANDING_BY' }), { hat: 'GC', answer: 'withdraw' }, { state: 'WITHDRAWN', apply: null }],
  ['DES §5.4', handoff(), { hat: 'LC', answer: 'withdraw' }, 'NOT_PROPOSER'],
  ['DES §5.4', handoff(), { hat: 'AP', answer: 'grant' }, 'NOT_ADDRESSEE'],
  ['DES §5.4', handoff(), { hat: 'GC', answer: 'grant' }, 'NOT_ADDRESSEE'],
  ['DES §5.4', handoff(), { hat: 'AP', answer: 'grantWithRestrictions', args: { restrictions: 'X' } }, 'NOT_ADDRESSEE'],
  ['DES §5.4', handoff(), { hat: 'AP', answer: 'standBy' }, 'NOT_ADDRESSEE'],
  ['DES §5.4', handoff(), { hat: 'AP', answer: 'unable' }, 'NOT_ADDRESSEE'],
  ['DES §5.4', handoff(), { hat: 'LC', answer: 'accept' }, 'UNKNOWN_KIND'],
  ['DES §5.4', handoff({ state: 'GRANTED' }), { hat: 'LC', answer: 'grant' }, 'REQUEST_CLOSED'],
  ['DES §5.4', handoff({ state: 'REFUSED' }), { hat: 'LC', answer: 'unable' }, 'REQUEST_CLOSED'],
  ['DES §5.4', handoff({ state: 'WITHDRAWN' }), { hat: 'GC', answer: 'withdraw' }, 'REQUEST_CLOSED'],
  ['DES §5.4', handoff({ state: 'VOID' }), { hat: 'LC', answer: 'standBy' }, 'REQUEST_CLOSED'],
];

test('answerRequest: one row per answer, each cited', (t) => {
  const failures = [];
  ROWS.forEach(([cite, req, input, want], i) => {
    if (typeof cite !== 'string' || !cite.trim()) throw new Error(`row ${i}: no cite`);
    try {
      const got = answerRequest(deepFreeze(req), deepFreeze(input));
      if (typeof want === 'string') {
        assert.ok(isRefusal(got) && got.refusal === want, `expected ${want}, got ${JSON.stringify(got)}`);
        return;
      }
      assert.ok(!isRefusal(got), `expected ${want.state}, got ${JSON.stringify(got)}`);
      assert.equal(got.request.state, want.state);
      assert.equal(got.request.restrictions, want.restrictions ?? req.restrictions);
      assert.deepEqual(got.apply, want.apply);
      assert.equal(got.rebase, want.rebase === true);
      assert.deepEqual({ ...got.request, state: req.state, restrictions: req.restrictions }, req, 'only state and restrictions change');
    } catch (e) {
      failures.push(`row ${i} ${input.answer} (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  t.diagnostic(`${ROWS.length} rows`);
});

test('answer after close (Review Focus 4): grant twice, void then grant -> REQUEST_CLOSED', () => {
  const first = answerRequest(deepFreeze(handoff()), { hat: 'LC', answer: 'grant' });
  assert.equal(first.request.state, 'GRANTED');
  const again = answerRequest(deepFreeze(first.request), { hat: 'LC', answer: 'grant' });
  assert.equal(again.refusal, 'REQUEST_CLOSED');
  assert.equal(again.apply, undefined, 'nothing applied');

  const voided = voidIfMoved(deepFreeze(handoff()), 4);
  assert.equal(voided.state, 'VOID');
  const late = answerRequest(deepFreeze(voided), { hat: 'LC', answer: 'grant' });
  assert.equal(late.refusal, 'REQUEST_CLOSED');
});

test('voidIfMoved: VOID only when open and the version moved (DES §5.4)', () => {
  const open = deepFreeze(handoff());
  assert.equal(voidIfMoved(open, 3), open, 'same version: unchanged');
  assert.equal(voidIfMoved(open, 4).state, 'VOID');
  assert.equal(voidIfMoved(deepFreeze(handoff({ state: 'STANDING_BY' })), 5).state, 'VOID');
  const granted = deepFreeze(handoff({ state: 'GRANTED' }));
  assert.equal(voidIfMoved(granted, 9), granted, 'a closed request stays as it closed');
});

test('rebase: a stood-by release follows its fact (questions.md Q12 b)', () => {
  const sb = deepFreeze(releaseReq({ state: 'STANDING_BY' }));
  const moved = rebase(sb, 2);
  assert.equal(moved.basedOnVersion, 2);
  assert.equal(voidIfMoved(moved, 2).state, 'STANDING_BY');
  assert.throws(() => rebase(deepFreeze(releaseReq({ state: 'GRANTED' })), 2), /closed/);
});

test('openRequest: OPEN, exactly one of fact or relation, programming errors throw', () => {
  const r = handoff();
  assert.deepEqual(r, { id: 'r1', subjectId: 'f1', fact: 'control', transition: { kind: 'agree', args: { to: 'LC' } },
    from: 'GC', to: 'LC', restrictions: null, state: 'OPEN', basedOnVersion: 3 });
  assert.deepEqual(pointOut().relation, { kind: 'pointOut', id: 'x9' });
  assert.equal(Object.hasOwn(pointOut(), 'fact'), false);
  assert.throws(() => handoff({ relation: { kind: 'pointOut', id: 'x9' } }), /exactly one/);
  assert.throws(() => handoff({ fact: undefined }), /exactly one/);
  assert.throws(() => handoff({ to: '' }), /to/);
  assert.throws(() => handoff({ basedOnVersion: -1 }), /basedOnVersion/);
  assert.deepEqual(handoff({ transition: { kind: 'released' } }).transition, { kind: 'released', args: {} }, 'args default {}');
  assert.throws(() => handoff({ transition: { kind: 'agree', args: 5 } }), /transition/);
  assert.throws(() => handoff({ from: 7 }), /from/);
  assert.throws(() => handoff({ answer: 'grant' }), /unknown key answer/);
});

test('oldestFor: the oldest open request to the hat, ids in natural order (R4, DES §5.4)', () => {
  const world = emptyWorld();
  const put = (r) => { world.requests[r.id] = r; };
  put(handoff({ id: 'r10' }));
  put(handoff({ id: 'r2', state: 'STANDING_BY' }));
  put(handoff({ id: 'r1', state: 'GRANTED' }));
  put(handoff({ id: 'r3', to: 'AP' }));
  put(handoff({ id: 'r4', subjectId: 'f9' }));
  deepFreeze(world);
  assert.equal(oldestFor(world, 'f1', 'LC').id, 'r2');
  assert.equal(oldestFor(world, 'f1', 'AP').id, 'r3');
  assert.equal(oldestFor(world, 'f1', 'GC'), null);
  assert.equal(oldestFor(world, 'f2', 'LC'), null);
  assert.ok(compareIds('r2', 'r10') < 0 && compareIds('r10', 'r2') > 0 && compareIds('r2', 'r2') === 0);
  assert.ok(compareIds('h9', 'r1') < 0, 'prefix first');
  assert.equal(isOpen(handoff()), true);
  assert.equal(isOpen(handoff({ state: 'VOID' })), false);
});
