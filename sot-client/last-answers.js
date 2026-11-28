'use strict';
// The last OK answer per topic, in memory only. Never refreshed by itself and never written to disk: it is what
// `get` hands back, marked old, while the SOT cannot be reached.

function createLastAnswers() {
  const answers = new Map();
  return {
    remember(topic, answer) {
      answers.set(topic, answer);
    },
    // The remembered answer marked `old: true`, or undefined when there is none.
    recall(topic) {
      const answer = answers.get(topic);
      return answer === undefined ? undefined : { ...answer, old: true };
    },
  };
}

module.exports = { createLastAnswers };
