'use strict';
// A 503 whose body is the Answer NONE NOT_CONFIGURED: the SOT runs but has no app keys set. That is an operator
// problem, not an outage, so neither `get` nor `subscribe` treats it as one.

const NOT_CONFIGURED = 'NOT_CONFIGURED';

// Reads (and so consumes) the body of a 503. False for any other status, or a body that breaks off or is not it.
async function isNotConfigured(res) {
  if (res.status !== 503) return false;
  let text;
  try {
    text = await res.text();
  } catch {
    return false;
  }
  try {
    const body = JSON.parse(text);
    return body?.state === 'NONE' && body.reason === NOT_CONFIGURED;
  } catch {
    return false;
  }
}

module.exports = { NOT_CONFIGURED, isNotConfigured };
