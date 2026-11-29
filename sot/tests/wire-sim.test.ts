import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DcsLinkEvents } from '../src/sim/dcs-link.ts';
import { missionFingerprint } from '../src/sim/fingerprint.ts';
import { wireSim } from '../src/sim/wire-sim.ts';

function rig() {
  const calls: string[] = [];
  const handlers = new Map<string, (...args: never[]) => void>();
  const link = {
    on<E extends keyof DcsLinkEvents>(event: E, fn: DcsLinkEvents[E]) {
      handlers.set(event, fn);
    },
  };
  const fire = (event: keyof DcsLinkEvents, ...args: unknown[]): void => {
    (handlers.get(event) as (...a: unknown[]) => void)(...args);
  };
  const clock = {
    forget: () => calls.push('clock.forget'),
    sample: (d: string) => (calls.push(`clock.sample ${d}`), true),
    setTheater: (t: string | null) => calls.push(`clock.setTheater ${String(t)}`),
    setLink: (up: boolean) => calls.push(`clock.setLink ${String(up)}`),
  };
  const tracker = {
    noteMissionStart: () => calls.push('tracker.noteMissionStart'),
    observeClock: () => (calls.push('tracker.observeClock'), Promise.resolve()),
    noteLoad: (t: string, f: string | null) => (calls.push(`tracker.noteLoad ${t} ${String(f)}`), Promise.resolve()),
  };
  wireSim({ link, clock, tracker });
  return { calls, fire };
}

test('mission-start makes the clock forget its sample, then tells the tracker', () => {
  const { calls, fire } = rig();
  fire('mission-start');
  assert.deepEqual(calls, ['clock.forget', 'tracker.noteMissionStart']);
});

test('time samples the clock, then the tracker observes it', () => {
  const { calls, fire } = rig();
  fire('time', '2016-06-21T02:40:07Z');
  assert.deepEqual(calls, ['clock.sample 2016-06-21T02:40:07Z', 'tracker.observeClock']);
});

test('load sets the theater, then notes the load with its fingerprint; a null theater skips the tracker', () => {
  const { calls, fire } = rig();
  const fields = { sortie: 'Op One' };
  fire('load', 'Syria', fields);
  fire('load', null, null);
  assert.deepEqual(calls, [
    'clock.setTheater Syria',
    `tracker.noteLoad Syria ${String(missionFingerprint('Syria', fields))}`,
    'clock.setTheater null',
  ]);
});

test('link sets the clock link', () => {
  const { calls, fire } = rig();
  fire('link', true);
  fire('link', false);
  assert.deepEqual(calls, ['clock.setLink true', 'clock.setLink false']);
});
