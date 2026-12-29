'use strict';

// The thread of thinker.js: one question at a time. The ship's drawing stays here, by its name; the rest of a deck comes with each question.

const { parentPort } = require('node:worker_threads');
const PLANS = require('../../../flight/ship/deck/plans/index.js');
const { answerTo } = require('../../../flight/ship/deck/thoughts.js');

parentPort.on('message', ({ id, question, planName, deck, args }) => {
  try {
    parentPort.postMessage({ id, answer: answerTo(question, { ...deck, plan: PLANS[planName] }, args) ?? null });
  } catch (e) {
    parentPort.postMessage({ id, error: `${question}: ${e.stack}` });
  }
});
