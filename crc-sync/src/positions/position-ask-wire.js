'use strict';

// The three questions about Positions beside the sign-on itself (positions-wire.js), each answered by its `-ack`:
//   efsp-position-draft  { facilityId, positions, trim? }   changes nothing: may these be held together, and which one more or one
//                                                    less (`addable`, `droppable`). The rule is here alone; the client asks. With
//                                                    `trim` it answers for the largest part that hangs together (`positions`).
//   efsp-position-ask    { facilityId, positions }   asks their holders for them (position-ask.js); none withdraws
//   efsp-position-answer { askId, answer }           the holder's GIVE or KEEP
// The open asks go to the two they concern as `efsp-position-asks`, whole each time (ws-hub.js sendPositionAsks).

const { isConnected, trimmed } = require('./connected');
const { connectionRefusal } = require('./position-ask');
const { answerFrame } = require('../wire/answer');
const { createAnsweredOnce } = require('../wire/replay');
const { no, refused } = require('../wire/refusals');

const MESSAGES = Object.freeze({ draft: 'efsp-position-draft', ask: 'efsp-position-ask', answer: 'efsp-position-answer' });
const ACKS = Object.freeze(Object.values(MESSAGES).map(m => `${m}-ack`));
const ANSWERS = Object.freeze(['GIVE', 'KEEP']);

/** @returns {object|null} why the message's Facility and Positions are none */
function placeRefusal(directory, { facilityId, positions }) {
  if (!directory.facilityIds().includes(facilityId)) return no('VALIDATION_ERROR', `unknown facilityId: ${facilityId}`);
  if (!Array.isArray(positions)) return no('VALIDATION_ERROR', 'positions is a list');
  const foreign = positions.filter(p => directory.facilityOf(p) !== facilityId);
  return foreign.length ? no('VALIDATION_ERROR', `${foreign.join(' ')}: no Position of ${facilityId}`) : null;
}

/**
 * @param {object} d
 * @param {object} d.directory facility/directory.js
 * @param {object} d.asks position-ask.js
 * @param {{ now() }} d.wallClock
 * @param {() => void} d.onAsks the open asks changed
 * @param {(controllerIds: string[]) => void} d.onGiven Positions went from the first to the second
 */
function createPositionAskWire({ directory, asks, wallClock, onAsks, onGiven }) {
  const answerOnce = createAnsweredOnce({ wallClock });

  function draft({ facilityId, positions, trim }) {
    const all = [...new Set(positions)];
    const set = trim === true ? trimmed(directory.combinesWith(facilityId), all) : all;
    const refusal = connectionRefusal(directory, facilityId, set);
    if (refusal) return { ok: false, refusal };
    const holds = (some) => isConnected(directory.combinesWith(facilityId), some);
    return { ok: true, positions: set,
      addable: directory.positionsOf(facilityId).filter(p => !set.includes(p) && holds([...set, p])),
      droppable: set.filter(p => holds(set.filter(x => x !== p))) };
  }

  function make(session, msg) {
    if (msg.type === MESSAGES.answer) {
      if (!ANSWERS.includes(msg.answer)) return refused('VALIDATION_ERROR', `answer ${ANSWERS.join(' or ')}`);
      const out = asks.answer(session.controllerId, msg.askId, msg.answer);
      if (out.refusal) return { ok: false, refusal: out };
      if (out.gave) onGiven(out.gave);
    } else {
      const wrong = placeRefusal(directory, msg);
      if (wrong) return { ok: false, refusal: wrong };
      if (msg.type === MESSAGES.draft) return draft(msg);
      const refusal = asks.ask(session.controllerId, session.who, msg.facilityId, [...new Set(msg.positions)]);
      if (refusal) return { ok: false, refusal };
    }
    onAsks();
    return { ok: true };
  }

  return {
    handles: (type) => Object.values(MESSAGES).includes(type),
    async handle(session, msg) {
      const id = typeof msg.clientMutationId === 'string' ? msg.clientMutationId : null;
      const outcome = await answerOnce(session.controllerId, id, () => make(session, msg));
      const { positions, addable, droppable } = outcome;
      return answerFrame(`${msg.type}-ack`, id, outcome, msg.facilityId ? { facilityId: msg.facilityId } : {}, addable ? { positions, addable, droppable } : {});
    },
  };
}

module.exports = { createPositionAskWire, MESSAGES, ACKS };
