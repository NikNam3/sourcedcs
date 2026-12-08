'use strict';

// The mission reset (STATE-MODEL-PLAN-S2 Task 14; S6; docs/adr/0108): when the SOT says the mission rolled over with a
// reset (MissionSession#onMissionReset: never for a reconnect or a restart onto the same mission), the flight store
// archives every record of the ended session and starts a world of initial places (store/archive.js; its frames go out
// through the flight wire's sink); then the plans in their window post again at once, not on the next tick (ADR 0175,
// DES-V26 §3.3). A new session without a reset keeps the flights.

const log = require('../log').logger('flight:mission-reset');

/**
 * @param {{ missionSession: { onMissionReset, missionId }, store: { resetForMission }, planLink: { tick } }} deps
 * @returns {() => void} unsubscribe
 */
function wireMissionReset({ missionSession, store, planLink }) {
  return missionSession.onMissionReset((session) => {
    store.resetForMission(missionSession.missionId());
    try { planLink.tick(); } catch (err) { log.error('mission reset: plan posting failed', { error: err && err.message }); }
    log.info('mission reset: the flight world archived and started again', { missionSession: session.seq, sessionReason: session.reason });
  });
}

module.exports = { wireMissionReset };
