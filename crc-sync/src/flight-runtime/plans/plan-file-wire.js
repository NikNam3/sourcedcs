'use strict';

// OPS files a stereo route (docs/wip/DES-STEREO.md §5): one DD1801 in the SOT's flight-plans.dd1801, built from the SOT's
// routes.stereo record, which then posts where every filed plan posts (flight-runtime/plans/post.js). A request/answer
// wire like the airspace's (src/airspace/wire.js), answered once the SOT has answered:
//   efsp-plan-file     { clientMutationId, actingPositionId, callsign, aircraft, stereo, at? }
//   efsp-plan-file-ack { clientMutationId, stereo, facilityId, ok, planId? | refusal?: { code, detail } }, to the sender
// `aircraft` is Block 3 as typed (`F16`, `2/F16`, `2/F16/M`: aircraft-data.js parseAircraftData), `at` a mission time
// hhmm (the instant nearest now, grammar/time.js), none = now. The acting Position must be one the session works
// (flight-runtime/staffing.js hatsOf), then on the facility file's `file` list (MAY_NOT_FILE). Refusals made here, before
// the SOT: the message's shape (VALIDATION_ERROR), no routes answer or no SOT (SOT_UNAVAILABLE), a name the routes lack
// (UNKNOWN_STEREO) or do not offer (STEREO_INACTIVE). The SOT's own (an open plan holds the callsign) come back with its
// words (sot-outcome.js). The offered routes ride the snapshot (`stereoRoutes`); a change of them is efsp-stereo-delta.

const { parseAircraftData } = require('../../aircraft/aircraft-data');
const { outcomeOf } = require('../../wire/sot-outcome');
const { refused } = require('../../wire/refusals');
const { hhmmToMs } = require('../../flight/grammar/time.js');
const { stereoPlan } = require('./file-stereo.js');
const { answerFrame } = require('../../wire/answer');
const { createAnsweredOnce } = require('../../wire/replay');

const MESSAGE = 'efsp-plan-file';
const ACK = 'efsp-plan-file-ack';

/** DD1801 field 7: two to seven letters or digits, a letter first. */
const CALLSIGN_RE = /^[A-Z][A-Z0-9]{1,6}$/;

const text = (x) => (typeof x === 'string' ? x.trim().toUpperCase() : '');

/** `{ filing }` from the message's fields, or `{ outcome }` (a refusal). */
function read(msg, missionNow) {
  const no = (detail) => ({ outcome: refused('VALIDATION_ERROR', detail) });
  const callsign = text(msg.callsign);
  if (!CALLSIGN_RE.test(callsign)) return no(`${callsign || 'no callsign'}: a callsign is 2 to 7 letters or digits`);
  const aircraft = parseAircraftData(msg.aircraft);
  if (!aircraft.ok) return no(aircraft.detail);
  const stereo = text(msg.stereo);
  if (!stereo) return no('no stereo route named');
  let atMs = null;
  if (msg.at !== undefined && msg.at !== null && msg.at !== '') {
    atMs = hhmmToMs(String(msg.at), missionNow);
    if (atMs === null) return no(`${msg.at} is not a time: hhmm`);
  }
  return { filing: { callsign, aircraft, stereo, atMs } };
}

/**
 * @param {object} d
 * @param {object} d.directory the facility directory (facilityOf, mayFile)
 * @param {object} d.stereoRoutes stereo-routes.js
 * @param {{ send: Function }|null} d.sot the sot-client; null: none
 * @param {(controllerId: string) => string[]} d.hatsOf the Positions a controller works (flight-runtime/staffing.js)
 * @param {{ now() }} d.clock mission time  @param {{ now() }} d.wallClock real time (the plan's times, the replay window)
 * @returns {{ handles(type): boolean, handle(session, msg): Promise<object> }}
 */
function createPlanFileWire({ directory, stereoRoutes, sot, hatsOf, clock, wallClock }) {
  const answerOnce = createAnsweredOnce({ wallClock });

  async function file(session, msg) {
    const position = msg.actingPositionId;
    if (!hatsOf(session.controllerId).includes(position)) return refused('NOT_HOLDING_POSITION', `you do not work ${position}`);
    if (!directory.mayFile(position)) return refused('MAY_NOT_FILE', position);
    const { filing, outcome } = read(msg, clock.now());
    if (outcome) return outcome;
    if (!sot || !stereoRoutes.answered()) return refused('SOT_UNAVAILABLE', 'no stereo routes from the SOT');
    const record = stereoRoutes.byName(filing.stereo);
    if (!record) return refused('UNKNOWN_STEREO', filing.stereo);
    if (record.active !== true) return refused('STEREO_INACTIVE', filing.stereo);
    const user = { sub: session.user.sub, name: session.controllerId };
    const plan = stereoPlan(record, { ...filing, user, wallNow: wallClock.now(), missionNow: clock.now() });
    let answer;
    try { answer = await sot.send('flight-plans', 'dd1801', { op: 'file', plan }, user); } catch (err) {
      answer = { ok: false, status: 0, error: (err && err.message) || 'send failed' };
    }
    const result = outcomeOf(answer);
    return result.ok ? { ok: true, planId: answer.result?.id ?? null } : result;
  }

  return {
    handles: (type) => type === MESSAGE,
    async handle(session, msg) {
      const id = typeof msg.clientMutationId === 'string' ? msg.clientMutationId : null;
      const outcome = await answerOnce(session.controllerId, id, () => file(session, msg));
      const head = { stereo: msg.stereo, facilityId: directory.facilityOf(msg.actingPositionId) ?? null };
      return answerFrame(ACK, id, outcome, head, { planId: outcome.planId ?? null });
    },
  };
}

module.exports = { createPlanFileWire, MESSAGE, ACK };
