'use strict';

// One command per flight-wire message type (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §7): a checked
// message (messages.js) whose hat the session holds, turned into the arguments of its command. What a command does, and
// every rule about it, is flight-runtime/commands.js; nothing here reads the world.
//   flight-create  `airborne` is required and a client's planRef stripped (Q13, messages.js); its code is drawn under the
//                  message's id
//   flight-view    the marks the message carries (VIEW_MARKS)

const { VIEW_MARKS } = require('./messages.js');

const marksOf = (m) => Object.fromEntries(VIEW_MARKS.filter(k => Object.hasOwn(m, k)).map(k => [k, m[k]]));

/** type -> handler(commands, message, sessionHats) -> outcome. flight-resync is the wire's own (a snapshot, index.js). */
const HANDLERS = Object.freeze({
  'flight-entry': (c, m, sessionHats) => c.enter({ hat: m.hat, sessionHats, subjectId: m.subjectId, text: m.text, basedOn: m.basedOn }),
  'flight-answer': (c, m, sessionHats) => c.answer({ hat: m.hat, sessionHats, requestId: m.requestId, answer: m.answer, args: m.args }),
  'flight-undo': (c, m, sessionHats) => c.undo({ hat: m.hat, sessionHats, subjectId: m.subjectId }),
  'flight-create': (c, m, sessionHats) => c.create({ hat: m.hat, sessionHats, callsign: m.callsign, rules: m.rules, airborne: m.airborne,
    aircraft: m.aircraft, codeOwner: `create ${m.clientMutationId}` }),
  'flight-end': (c, m, sessionHats) => c.end({ hat: m.hat, sessionHats, subjectId: m.subjectId }),
  'flight-bind': (c, m, sessionHats) => c.bind({ hat: m.hat, sessionHats, subjectId: m.subjectId, trackId: m.trackId }),
  'flight-view': (c, m, sessionHats) => c.view({ hat: m.hat, sessionHats, subjectId: m.subjectId, marks: marksOf(m) }),
});

module.exports = { HANDLERS };
