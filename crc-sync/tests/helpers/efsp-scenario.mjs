// Sign-on for the kept EFSP tests (src/efsp/index.js, STATE-MODEL-PLAN-S2 Task 14): one controller per Position, each
// declaring what it holds the way a real client does. The Board's scenario helpers (Strips, NLA, MARSA, the
// obligations monitor) went with the Board (Task 15).

/**
 * @param {object} efsp the kept facade (createEfsp)
 * @param {Object<string, string>} spec Position id -> its Facility id
 * @returns {Object<string, {session: object, facilityId: string}>}
 */
export function crew(efsp, spec) {
  const sessions = {};
  for (const [positionId, facilityId] of Object.entries(spec)) {
    const session = { controllerId: `c-${positionId}`, who: positionId };
    efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId, signedOn: [positionId] });
    sessions[positionId] = { session, facilityId };
  }
  return sessions;
}
