// The channel rule for a station frequency (ADR 0131 §4, DES-SSOT-P05-FREQ §4): 30 to 400 MHz; in 118 to 137 MHz a
// 25 kHz channel or an 8.33 kHz channel name (within each 25 kHz block the names end .x00, .x05, .x10, .x15; .x20
// is not one); elsewhere the 25 kHz grid. crc-sync keeps no copy; crc-desktop's frequency-state.js keeps its typing
// check under a parity test (tests/frequency-channel-parity.test.ts).

export const MIN_MHZ = 30;
export const MAX_MHZ = 400;
const AIRBAND_MIN_MHZ = 118;
const AIRBAND_MAX_MHZ = 137;
const NAMES_8_33 = [0, 5, 10, 15];

/** Null when `mhz` may be a station frequency, else why not. */
export function channelProblem(mhz: number): string | null {
  if (!Number.isFinite(mhz) || mhz < MIN_MHZ || mhz > MAX_MHZ) {
    return `mhz must be a number from ${String(MIN_MHZ)} to ${String(MAX_MHZ)}`;
  }
  const khz = Math.round(mhz * 1000);
  if (Math.abs(mhz * 1000 - khz) > 1e-6) return `${String(mhz)} is not a whole kHz`;
  const offset = khz % 25;
  if (mhz >= AIRBAND_MIN_MHZ && mhz < AIRBAND_MAX_MHZ) {
    return NAMES_8_33.includes(offset) ? null : `${mhz.toFixed(3)} is not a 25 or 8.33 kHz channel`;
  }
  return offset === 0 ? null : `${mhz.toFixed(3)} is not on the 25 kHz grid`;
}
