'use strict';
/* Who is in a voice call, and since when: live state, taken from Discord's
   snapshot on every connect and never stored. Time in a call goes to
   records/voice-activity.js as minutes per UTC hour.

   Every function here changes the clocks before its first `await`, so two of
   them at once cannot credit the same time twice. */
const log = require('./logger');
const voiceActivity = require('./records/voice-activity');

const HOUR_MS = 3600000;
const inCallSince = new Map(); /* member -> ms */

const isInCall = (member) => inCallSince.has(member);

/* The minutes of [startMs, endMs), one entry per UTC hour it touches, each rounded. */
function minutesOf(member, startMs, endMs) {
  const entries = [];
  for (let cursor = startMs; cursor < endMs;) {
    const hourStart = Math.floor(cursor / HOUR_MS) * HOUR_MS;
    const segmentEnd = Math.min(endMs, hourStart + HOUR_MS);
    const minutes = Math.round((segmentEnd - cursor) / 60000);
    if (minutes > 0) entries.push({ member, hourStart: new Date(hourStart).toISOString(), minutes });
    cursor = segmentEnd;
  }
  return entries;
}

function endCall(member, endMs) {
  const minutes = minutesOf(member, inCallSince.get(member), endMs);
  inCallSince.delete(member);
  return { minutes, callEnd: { member, at: new Date(endMs).toISOString() } };
}

async function keep(minutes, callEnds) {
  const sent = await voiceActivity.checkpoint({ minutes, callEnds });
  if (!sent.ok) log.error('[voice-calls] checkpoint not saved:', sent.error);
}

/* Discord's full snapshot of the guild's voice states. Someone newly seen starts
   now (their true join time is unknown). Someone who is no longer there has left
   while we were disconnected: their call ends now, or their next one would be
   credited with the whole gap. */
async function reconcile(voiceStates) {
  const now = Date.now();
  const present = new Set(voiceStates.filter(vs => vs.channel_id && vs.user_id).map(vs => vs.user_id));
  for (const member of present) {
    if (!isInCall(member)) inCallSince.set(member, now);
  }
  const ended = [...inCallSince.keys()].filter(member => !present.has(member)).map(member => endCall(member, now));
  await keep(ended.flatMap(e => e.minutes), ended.map(e => e.callEnd));
}

/* One member's change. Discord also sends one for mute, deafen, video and a move
   to another channel: the call goes on. */
async function update({ user_id: member, channel_id: channel }) {
  if (!member || Boolean(channel) === isInCall(member)) return;
  if (channel) {
    inCallSince.set(member, Date.now());
    return;
  }
  const { minutes, callEnd } = endCall(member, Date.now());
  await keep(minutes, [callEnd]);
}

/* Credits the running calls up to now, so a long one shows before it ends and
   little is lost in a crash. Also saves what an earlier checkpoint could not. */
async function checkpoint() {
  const now = Date.now();
  const minutes = [...inCallSince].flatMap(([member, startMs]) => minutesOf(member, startMs, now));
  for (const member of inCallSince.keys()) inCallSince.set(member, now);
  await keep(minutes, []);
}

module.exports = { reconcile, update, checkpoint, isInCall };
