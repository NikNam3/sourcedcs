// A SOT that names one mission in one theater (docs/adr/0167): createApp's `deps.sot` for the tests that need the theater.
// sim.time and sim.mission answer OK; the stream is live at once, so the mission follower reads straight away. `answers` adds
// or replaces answers by topic (for example 'bookings.airspace').

export function fakeSot(theater, { zuluMs = Date.UTC(2026, 8, 30, 12), answers: extra = {} } = {}) {
  const answers = {
    'sim.time': { state: 'OK', asOf: 'test', value: { zuluMs, theater, state: 'RUNNING' } },
    'sim.mission': { state: 'OK', asOf: 'test', value: { id: 'm-1', seq: 1, reason: 'FIRST', theater, fingerprint: null, startedZuluMs: null, reset: 'NO' } },
    ...extra,
  };
  return {
    get: async (domain, item) => answers[`${domain}.${item}`] || { state: 'NONE', reason: 'UNKNOWN_TOPIC' },
    subscribe: (_topics, { onState } = {}) => { if (onState) queueMicrotask(() => onState('live')); return { close() {} }; },
  };
}
