'use strict';
// Topic names as the SOT makes them, `<domain>.<item>`, each part a name: lower-case letters and digits in words
// joined by single hyphens (sot/src/names.ts). `subscribe` refuses anything else at once, since the SOT would
// answer it 400 on every retry.

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function isTopic(topic) {
  if (typeof topic !== 'string') return false;
  const parts = topic.split('.');
  return parts.length === 2 && parts.every((part) => NAME.test(part));
}

// Throws a TypeError naming the first bad topic, or for an empty list.
function checkTopics(topics) {
  if (!Array.isArray(topics) || topics.length === 0) {
    throw new TypeError('subscribe needs a non-empty array of topics');
  }
  const bad = topics.find((topic) => !isTopic(topic));
  if (bad !== undefined) throw new TypeError(`not a topic <domain>.<item>: ${JSON.stringify(bad)}`);
}

module.exports = { checkTopics, isTopic };
