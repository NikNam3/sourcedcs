'use strict';
const log = require('./logger');

/* Minimal Discord Gateway v10 client — hand-rolled over `ws`, mirroring this
   repo's existing style of hand-rolled REST over `https` (see
   discord-client.js) rather than pulling in discord.js for a single event
   type. It keeps the socket up and hands one guild's voice states to
   voice-calls.js. */

const WebSocket = require('ws');
const voiceCalls = require('./voice-calls');
const voiceActivity = require('./records/voice-activity');

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const INTENTS = 1 /* GUILDS */ | 128 /* GUILD_VOICE_STATES */;

const CHECKPOINT_INTERVAL_MS = 5 * 60 * 1000;
const PRUNE_INTERVAL_MS      = 60 * 60 * 1000;
const MAX_BACKOFF_MS         = 30 * 1000;

/* Discord close codes that mean "config is broken, retrying won't help" */
const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
/* Close codes after which the next connection must IDENTIFY fresh, not RESUME */
const NEEDS_FRESH_IDENTIFY_CODES = new Set([4007, 4009]);

function safe(fn) {
  return (...args) => {
    try { fn(...args); }
    catch (err) { log.error('[voice-gateway] handler error:', (err && err.stack) || err); }
  };
}

/* Runs an async step nobody waits for. */
function track(promise) {
  promise.catch((err) => log.error('[voice-gateway] handler error:', (err && err.stack) || err));
}

/* ─── Gateway connection ────────────────────────────────── */
let ws = null;
let botToken = null;
let identifiedGuildId = null;

let heartbeatIntervalMs = null;
let heartbeatTimer = null;
let ackReceived = true;

let sessionId = null;
let resumeGatewayUrl = null;
let lastSeq = null;

let reconnectAttempt = 0;
let reconnectTimer = null;

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function clearHeartbeatTimers() {
  if (heartbeatTimer) { clearTimeout(heartbeatTimer); clearInterval(heartbeatTimer); heartbeatTimer = null; }
}

function sendHeartbeat() {
  if (!ackReceived) {
    /* Zombie connection — no ACK since the last beat. Don't wait for TCP to
       notice; force-close and let the close handler schedule a reconnect. */
    log.warn('[voice-gateway] heartbeat ACK missing — terminating zombie connection');
    if (ws) ws.terminate();
    return;
  }
  ackReceived = false;
  send({ op: 1, d: lastSeq });
}

function startHeartbeat(intervalMs) {
  clearHeartbeatTimers();
  heartbeatIntervalMs = intervalMs;
  ackReceived = true;
  const jitter = Math.random() * intervalMs;
  heartbeatTimer = setTimeout(() => {
    sendHeartbeat();
    heartbeatTimer = setInterval(sendHeartbeat, intervalMs);
  }, jitter);
}

function identify() {
  send({
    op: 2,
    d: {
      token: botToken,
      intents: INTENTS,
      properties: { os: process.platform, browser: 'sourcedcs-web', device: 'sourcedcs-web' },
    },
  });
}

function resume() {
  send({ op: 6, d: { token: botToken, session_id: sessionId, seq: lastSeq } });
}

function handleDispatch(t, d) {
  switch (t) {
    case 'READY':
      sessionId = d.session_id;
      resumeGatewayUrl = d.resume_gateway_url;
      reconnectAttempt = 0;
      log.info('[voice-gateway] READY');
      break;
    case 'RESUMED':
      reconnectAttempt = 0;
      log.info('[voice-gateway] RESUMED');
      break;
    case 'GUILD_CREATE':
      if (String(d.id) === String(identifiedGuildId)) track(voiceCalls.reconcile(d.voice_states || []));
      break;
    case 'VOICE_STATE_UPDATE':
      if (String(d.guild_id) === String(identifiedGuildId)) track(voiceCalls.update(d));
      break;
  }
}

function handleMessage(raw) {
  const msg = JSON.parse(raw);
  if (msg.s != null) lastSeq = msg.s;

  switch (msg.op) {
    case 10: /* HELLO */
      startHeartbeat(msg.d.heartbeat_interval);
      if (sessionId && lastSeq != null) resume(); else identify();
      break;
    case 0: /* DISPATCH */
      handleDispatch(msg.t, msg.d);
      break;
    case 7: /* RECONNECT — close so the close handler resumes on reconnect */
      if (ws) ws.close(4000, 'server requested reconnect');
      break;
    case 9: /* INVALID_SESSION */
      setTimeout(() => {
        if (msg.d === true && sessionId && lastSeq != null) resume();
        else { sessionId = null; lastSeq = null; identify(); }
      }, 1000 + Math.random() * 4000);
      break;
    case 11: /* HEARTBEAT ACK */
      ackReceived = true;
      break;
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return; /* single-flight guard — never two live sockets */
  const delay = Math.min(MAX_BACKOFF_MS, 1000 * Math.pow(2, reconnectAttempt++));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectGateway();
  }, delay);
}

function connectGateway() {
  const canResume = !!(sessionId && lastSeq != null);
  const url = canResume && resumeGatewayUrl ? resumeGatewayUrl + '/?v=10&encoding=json' : GATEWAY_URL;

  ws = new WebSocket(url);
  ws.on('message', safe((data) => handleMessage(data)));
  ws.on('error', safe((err) => log.error('[voice-gateway] socket error:', err.message)));
  ws.on('close', safe((code) => {
    clearHeartbeatTimers();
    log.warn('[voice-gateway] connection closed, code=' + code);
    if (FATAL_CLOSE_CODES.has(code)) {
      log.error('[voice-gateway] fatal close code ' + code + ' — not reconnecting; check DISCORD_BOT_TOKEN / intents');
      return;
    }
    if (NEEDS_FRESH_IDENTIFY_CODES.has(code)) { sessionId = null; lastSeq = null; }
    scheduleReconnect();
  }));
}

function startGateway(token, guildId) {
  botToken = token;
  identifiedGuildId = guildId;
  connectGateway();
  setInterval(() => track(voiceCalls.checkpoint()), CHECKPOINT_INTERVAL_MS);
}

/* ─── Init ──────────────────────────────────────────────── */
/* Opens the connection only when both token and guildId are given; the stored
   history is served either way. */
function init({ token, guildId }) {
  track(voiceActivity.prune());
  setInterval(() => track(voiceActivity.prune()), PRUNE_INTERVAL_MS);

  if (token && guildId) {
    startGateway(token, guildId);
  } else {
    log.warn('[voice-gateway] DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set — voice activity tracking disabled');
  }
}

/* Credits the running calls before the process ends. */
async function flushAndSave() {
  await voiceCalls.checkpoint();
}

module.exports = { init, flushAndSave };
