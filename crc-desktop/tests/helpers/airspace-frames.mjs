/* The airspace frames as crc-sync sends them, from its own kit (crc-sync/tests/helpers/airspace-kit.mjs), so a client test reads the
   real shapes. The kit's clock is 1842 mission time. */
import { msl, fl } from '../../../crc-sync/tests/helpers/airspaces.mjs';
import { airspaceWireKit, booked, as, entered } from '../../../crc-sync/tests/helpers/airspace-kit.mjs';

export { booked, as, entered, msl, fl };
export const LOW = { floor: msl(5000), ceiling: msl(15000) };
export const HIGH = { floor: msl(16000), ceiling: msl(25000) };

/** @returns the kit, and `frame(...hats)`: a whole snapshot for those Positions */
export async function airspaceFrames(d) {
  const k = await airspaceWireKit(d);
  return { ...k, frame: (...hats) => k.wire.snapshotFor(as(...hats)) };
}
