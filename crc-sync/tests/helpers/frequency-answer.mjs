// A frequencies.all answer for tests (docs/wip/DES-SSOT-P05-FREQ.md §5.2): crc-sync keeps no frequency of its own, so a
// test that needs a Position's or an SFA Rack's frequency hands the EFSP an answer, as the SOT would. SHIPPED are the
// values the facility files carried before the move (docs/adr/0105, 0117).

export const SHIPPED = Object.freeze({
  'LTAG/GND': 275.8,
  'LTAG/TWR': 251,
  'LTAG/SFA-1': 232.1,
  'LTAG/SFA-2': 233.1,
  'LTAG/SFA-3': 234.1,
  'LTAG/SFA-4': 235.1,
  'LTAG/SFA-5': 236.1,
});

/**
 * A sot-client Known for frequencies.all: `{ state: 'OK', value: [{ key, record }] }` sorted by key.
 * @param {Record<string, number>} [mhzByKey]
 * @param {{old?: boolean, setBy?: string}} [opts]
 */
export function frequencyAnswer(mhzByKey = SHIPPED, { old = false, setBy = 'test' } = {}) {
  const value = Object.keys(mhzByKey).sort().map(key => ({ key, record: { mhz: mhzByKey[key], setAt: '2026-12-01T12:00:00.000Z', setBy } }));
  return { state: 'OK', value, asOf: '2026-12-01T12:00:00.000Z', ...(old ? { old: true } : {}) };
}

/** Hands `efsp` (createEfsp's facade) an answer; SHIPPED by default. */
export function giveFrequencies(efsp, mhzByKey = SHIPPED, opts) {
  efsp.serviceFrequencies.noteAnswer(frequencyAnswer(mhzByKey, opts));
  return efsp;
}
