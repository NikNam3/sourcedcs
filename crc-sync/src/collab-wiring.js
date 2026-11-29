'use strict';

// Ties the collaborative overlay to the mission session (docs/adr/0094). Kept
// apart from the feed handlers so the restart walk in
// tests/collab-persistence.test.mjs runs the very same wiring over a fake gRPC
// stream. The session follows the SOT's sim.mission (mission-session.js); the
// gRPC client only says which units exist.

function wireCollabSession({ grpcClient, missionSession, collabStore }) {
  collabStore.bindSession(() => missionSession.currentSeq());
  // A new session means new unit ids: nobody's declarations carry over.
  missionSession.onNewSession(() => collabStore.clear());
  // A restored overlay is shown once the session has followed a fresh answer.
  missionSession.onSettled(() => collabStore.noteSettled());
  grpcClient.on('unit', (u) => collabStore.observeUnit(u));
  grpcClient.on('gone', (id) => collabStore.release(id));
}

module.exports = { wireCollabSession };
