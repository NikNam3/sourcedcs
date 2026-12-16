'use strict';
/* Removing a pilot removes what is stored about their training. */
const accounts = require('./accounts');
const grades = require('./grades');
const gradingRequests = require('./grading-requests');
const { refused } = require('./answers');

/* The account goes last: after a refusal on the way the pilot is still listed,
   and the removal can be repeated. */
async function removePilot(sub) {
  const account = await accounts.get(sub);
  if (account.state !== 'OK') return refused(0, account.reason);
  if (!account.value) return refused(404, 'Pilot not found');
  for (const collection of [grades, gradingRequests]) {
    const sent = await collection.removePilot(sub);
    if (!sent.ok) return sent;
  }
  return accounts.remove(sub);
}

module.exports = { removePilot };
