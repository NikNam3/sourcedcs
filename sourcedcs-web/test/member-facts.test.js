'use strict';

/* The pure functions on a member of the roster. */

const test = require('node:test');
const assert = require('node:assert/strict');
const facts = require('../member-facts');

/* ══════════════════════════════════════════════════════════
   resolvedSquadron / resolvedRole
══════════════════════════════════════════════════════════ */

test('resolvedSquadron: override wins over auto-assignment', () => {
  assert.equal(facts.resolvedSquadron({ squadronOverride: 'vfa-1', autoSquadron: 'vfa-2' }), 'vfa-1');
  assert.equal(facts.resolvedSquadron({ autoSquadron: 'vfa-2' }), 'vfa-2');
  assert.equal(facts.resolvedSquadron({}), '');
  assert.equal(facts.resolvedSquadron(null), '');
});

test('resolvedRole: override wins over auto-assignment, falls back to legacy .role', () => {
  assert.equal(facts.resolvedRole({ roleOverride: 'Flight Lead', autoRole: 'Pilot' }), 'Flight Lead');
  assert.equal(facts.resolvedRole({ autoRole: 'Pilot' }), 'Pilot');
  assert.equal(facts.resolvedRole({ role: 'Legacy Role' }), 'Legacy Role');
  assert.equal(facts.resolvedRole({}), '');
});

/* ══════════════════════════════════════════════════════════
   isCurrentlyOnVacation / validateVacationRange
══════════════════════════════════════════════════════════ */

test('isCurrentlyOnVacation: inside/outside a range, malformed entries ignored', () => {
  const now = Date.parse('2026-06-15T00:00:00Z');
  assert.equal(facts.isCurrentlyOnVacation([
    { from: '2026-06-01T00:00:00Z', until: '2026-06-30T00:00:00Z' },
  ], now), true);
  assert.equal(facts.isCurrentlyOnVacation([
    { from: '2026-07-01T00:00:00Z', until: '2026-07-30T00:00:00Z' },
  ], now), false);
  assert.equal(facts.isCurrentlyOnVacation([{ from: 'not-a-date', until: 'also-not' }], now), false);
  assert.equal(facts.isCurrentlyOnVacation(null, now), false);
});

test('validateVacationRange: rejects invalid dates and until <= from', () => {
  assert.deepEqual(facts.validateVacationRange('not-a-date', '2026-06-30'), { ok: false, error: 'Invalid date' });
  assert.deepEqual(
    facts.validateVacationRange('2026-06-30T00:00:00Z', '2026-06-01T00:00:00Z'),
    { ok: false, error: '"Until" must be after "from"' }
  );
  assert.deepEqual(facts.validateVacationRange('2026-06-01T00:00:00Z', '2026-06-30T00:00:00Z'), { ok: true });
});

/* ══════════════════════════════════════════════════════════
   computeMemberStatus
══════════════════════════════════════════════════════════ */

test('computeMemberStatus: LEFT_DISCORD and ON_VACATION override the score label', () => {
  assert.equal(facts.computeMemberStatus({ active: false }, { current: { label: 'active' } }), 'LEFT_DISCORD');
  assert.equal(
    facts.computeMemberStatus(
      { active: true, vacations: [{ from: '2020-01-01T00:00:00Z', until: '2099-01-01T00:00:00Z' }] },
      { current: { label: 'active' } }
    ),
    'ON_VACATION'
  );
  assert.equal(facts.computeMemberStatus({ active: true }, { current: { label: 'stale' } }), 'STALE');
  assert.equal(facts.computeMemberStatus({ active: true }, null), 'ACTIVE');
});

/* ══════════════════════════════════════════════════════════
   findRosterEntry / findLinkedPilot
══════════════════════════════════════════════════════════ */

test('findRosterEntry: casdoorSub link wins over callsign/name matching', () => {
  const members = [
    { id: '1', casdoorSub: 'sub-a', callsign: 'VIPER', active: true },
    { id: '2', callsign: 'GHOST', username: 'ghostuser', active: true },
  ];
  assert.equal(facts.findRosterEntry({ sub: 'sub-a', callsign: 'GHOST' }, members).id, '1');
  assert.equal(facts.findRosterEntry({ callsign: 'ghost' }, members).id, '2');
  assert.equal(facts.findRosterEntry({ callsign: 'nobody' }, members), null);
});

test('findLinkedPilot: manual casdoorSub link reports pending if not yet registered', () => {
  const accounts = { 'sub-a': { sub: 'sub-a', name: 'A Pilot', callsign: 'VIPER' } };
  assert.deepEqual(
    facts.findLinkedPilot({ casdoorSub: 'sub-a' }, accounts),
    { sub: 'sub-a', name: 'A Pilot', callsign: 'VIPER', manual: true }
  );
  assert.deepEqual(
    facts.findLinkedPilot({ casdoorSub: 'sub-unknown' }, accounts),
    { sub: 'sub-unknown', name: null, callsign: null, manual: true, pending: true }
  );
  assert.equal(facts.findLinkedPilot({ callsign: 'nomatch' }, accounts), null);
});
