'use strict';
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const discordClient = require('../discord-client');
const voiceCalls = require('../voice-calls');
const activityDailyJob = require('../activity-daily-job');
const accounts = require('../records/accounts');
const members = require('../records/members');
const voiceActivity = require('../records/voice-activity');
const { removePilot } = require('../records/pilot-removal');
const facts = require('../member-facts');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const PILOTS = 'pilots';
const MEMBERS = 'members';
const VOICE = 'voice activity';

const MAX_PILOT_NAME_LEN = 64;
const MAX_PILOT_CALLSIGN_LEN = 32;

const isEmpty = (value) => value === null || value === undefined || value === '';

/* Works the score out again right after a vacation edit, instead of with the next
   daily rebuild. The vacation is stored already, so a failure is only logged. */
async function rebuildMemberScore(id) {
  try {
    await activityDailyJob.rebuildOne(id);
  } catch (err) {
    log.error('[activity-score] rebuild for ' + id + ' failed:', err.message);
  }
}

/* ── My squadron (resolves the logged-in pilot's squadron from the roster) ── */
router.get('/my-squadron', auth.requireAuth, route(async (req, res) => {
  const pilot = take(res, await accounts.get(req.user.sub), PILOTS);
  if (pilot === undefined) return;
  if (!pilot) return res.json({ squadron: null });

  await discordClient.ensureMembersFresh();
  const list = take(res, await members.list(), MEMBERS);
  if (list === undefined) return;

  const entry = facts.findRosterEntry(pilot, list);
  res.json({ squadron: entry ? (facts.resolvedSquadron(entry) || null) : null });
}));

/* ── Pilot Registry (admin read / delete) ── */
router.get('/skill-pilots', auth.requireAuth, auth.requireSkillAdmin, route(async (_req, res) => {
  const all = take(res, await accounts.all(), PILOTS);
  if (all !== undefined) res.json(all);
}));

/* Returns { [sub]: squadronId | null } — resolves each registered pilot's squadron
   via the unified members store (auto-assignment + admin override), matched
   by callsign/name (same logic as /my-squadron). */
router.get('/skill-pilots-squadrons', auth.requireAuth, auth.requireSkillAdmin, route(async (_req, res) => {
  await discordClient.ensureMembersFresh();
  const all = take(res, await accounts.all(), PILOTS);
  if (all === undefined) return;
  const list = take(res, await members.list(), MEMBERS);
  if (list === undefined) return;
  const result = {};
  for (const [sub, pilot] of Object.entries(all)) {
    const entry = facts.findRosterEntry(pilot, list);
    result[sub] = entry ? (facts.resolvedSquadron(entry) || null) : null;
  }
  res.json(result);
}));

/* ── Members (unified Discord roster + squadron assignment) ──
   Single source of truth for squadron membership: consumed by the wing
   admin page, the public roster/squadron pages, and the skills page. */
router.get('/members', auth.requireAuth, auth.requireSkillAdmin, route(async (_req, res) => {
  await discordClient.ensureMembersFresh();
  const all = take(res, await accounts.all(), PILOTS);
  if (all === undefined) return;
  const known = take(res, await members.list(), MEMBERS);
  if (known === undefined) return;
  const callEnds = take(res, await voiceActivity.lastCallEnds(), VOICE);
  if (callEnds === undefined) return;
  const list = known.map(m => {
    const linkedPilot = facts.findLinkedPilot(m, all);
    const nameMismatch = !!(linkedPilot && !linkedPilot.manual && linkedPilot.callsign && m.callsign &&
      linkedPilot.callsign.toLowerCase() !== m.callsign.toLowerCase());
    const scoreRec = activityDailyJob.getMemberScore(m.id);
    return {
      id: m.id,
      username: m.username,
      globalName: m.globalName,
      callsign: m.callsign,
      role: facts.resolvedRole(m) || null,
      autoRole: m.autoRole || m.role || null,
      roleOverride: m.roleOverride || null,
      autoSquadron: m.autoSquadron || null,
      squadronOverride: m.squadronOverride || null,
      squadron: facts.resolvedSquadron(m) || null,
      active: m.active !== false,
      status: facts.computeMemberStatus(m, scoreRec),
      vacations: Array.isArray(m.vacations) ? m.vacations : [],
      lastSeen: m.lastSeen || null,
      inCall: voiceCalls.isInCall(m.id),
      lastCallEnd: callEnds[m.id] || null,
      activityScore: scoreRec ? scoreRec.current.score : null,
      activityLabel: scoreRec ? scoreRec.current.label : null,
      activityDelta7d: scoreRec ? scoreRec.delta7d : null,
      activityProvisional: scoreRec ? scoreRec.current.provisional : null,
      linkedPilot,
      nameMismatch,
    };
  }).sort((a, b) => a.callsign.localeCompare(b.callsign));
  res.json(list);
}));

/* Per-member voice-activity heatmap source: { "YYYY-MM-DD": minutes } for
   whatever history is retained (rolling ~1 year). */
router.get('/voice-activity/member/:id', auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const id = req.params.id;
  const member = take(res, await members.get(id), MEMBERS);
  if (member === undefined) return;
  if (!member) return res.status(404).json({ error: 'Member not found' });
  const days = take(res, await voiceActivity.memberDays(id), VOICE);
  if (days !== undefined) res.json({ days });
}));

/* Per-member activity score: current score/label/7-day trend, and whether
   it's still provisional (<21 days of history). See ACTIVITY_SCORE.md. */
router.get('/activity-score/:id', auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const id = req.params.id;
  const member = take(res, await members.get(id), MEMBERS);
  if (member === undefined) return;
  if (!member) return res.status(404).json({ error: 'Member not found' });
  res.json(activityDailyJob.getMemberScore(id) || { current: null, delta7d: null, updatedAt: null });
}));

/* Squadron-wide activity graph: daily/weekly totals or an hour-of-day
   aggregate, over a trailing window of `range` days. */
router.get('/voice-activity/overview', auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const mode = ['daily', 'weekly', 'hourly'].includes(req.query.mode) ? req.query.mode : 'daily';
  const range = [30, 90, 365].includes(Number(req.query.range)) ? Number(req.query.range) : 90;
  const overview = take(res, await voiceActivity.overview(mode, range), VOICE);
  if (overview !== undefined) res.json(overview);
}));

/* Admin: force-refresh the members store from Discord */
router.post('/members/refresh', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (_req, res) => {
  try {
    await discordClient.refreshMembers();
  } catch (err) {
    return res.status(502).json({ error: 'Discord refresh failed: ' + err.message });
  }
  const list = take(res, await members.list(), MEMBERS);
  if (list !== undefined) res.json({ ok: true, count: list.length });
}));

/* Set or clear (squadron_id null/empty) a member's squadron override */
router.put('/members/:id/squadron', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sqId = req.body.squadron_id;
  const sent = await members.setSquadron(req.params.id, isEmpty(sqId) ? null : String(sqId));
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  const member = sent.result;
  res.json({ id: member.id, squadron_id: member.squadronOverride || null, squadron: facts.resolvedSquadron(member) || null });
}));

/* Fixed list of role labels selectable as a manual override (see store.ROLE_LABELS) */
router.get('/role-labels', auth.requireAuth, auth.requireSkillAdmin, (_req, res) => {
  res.json(store.ROLE_LABELS);
});

/* Set or clear (role null/empty) a member's role override */
router.put('/members/:id/role', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sent = await members.setRole(req.params.id, isEmpty(req.body.role) ? null : req.body.role);
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  const member = sent.result;
  res.json({ id: member.id, role_override: member.roleOverride || null, role: facts.resolvedRole(member) || null });
}));

/* Link (or clear) a member's site account by `sub`, one that has logged in before. */
router.put('/members/:id/casdoor-link', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const all = take(res, await accounts.all(), PILOTS, { fresh: true });
  if (all === undefined) return;
  const sub = typeof req.body.sub === 'string' ? req.body.sub.trim() : '';
  const sent = await members.linkAccount(req.params.id, sub || null);
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  const member = sent.result;
  res.json({ id: member.id, casdoor_sub: member.casdoorSub || null, linkedPilot: facts.findLinkedPilot(member, all) });
}));

/* Vacation marking — a history of { id, from, until } ranges per member
   (not a single slot), admin-only. Days inside any range are excluded from
   the activity score entirely (see activity-score.js's recomputeMember)
   and, while today falls inside one, the member's merged status shows
   ON_VACATION regardless of their score (see computeMemberStatus). */
const givenTime = (value) => (typeof value === 'string' && value ? value : undefined);

router.post('/members/:id/vacation', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sent = await members.addVacation(req.params.id, {
    from: givenTime(req.body.from) ?? new Date().toISOString(),
    until: givenTime(req.body.until) ?? new Date(Date.now() + 7 * 86400000).toISOString(),
  });
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  const { vacation, member } = sent.result;
  await rebuildMemberScore(member.id);
  res.json({ id: vacation.id, vacations: member.vacations });
}));

router.put('/members/:id/vacation/:vacationId', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const { id, vacationId } = req.params;
  const sent = await members.changeVacation(id, vacationId, { from: givenTime(req.body.from), until: givenTime(req.body.until) });
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  await rebuildMemberScore(id);
  res.json({ id: vacationId, vacations: sent.result.vacations });
}));

router.delete('/members/:id/vacation/:vacationId', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const { id, vacationId } = req.params;
  const sent = await members.removeVacation(id, vacationId);
  if (!sent.ok) return refuse(res, sent, MEMBERS);
  await rebuildMemberScore(id);
  res.json({ id: vacationId, vacations: sent.result.vacations });
}));

/* Fix a registered pilot's display name/callsign to match their Discord
   identity (surfaced as a mismatch on the wing admin page). Does not
   touch skill grades or the pilot's sub — only the display fields. */
router.put('/skill-pilots/:sub/name', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const { name, callsign } = req.body;
  const sent = await accounts.rename(req.params.sub, {
    name: name === undefined ? undefined : store.sanitizeStr(name, MAX_PILOT_NAME_LEN),
    callsign: callsign === undefined ? undefined : store.sanitizeStr(callsign, MAX_PILOT_CALLSIGN_LEN),
  });
  if (!sent.ok) return refuse(res, sent, PILOTS);
  res.json(sent.result);
}));

router.delete('/skill-pilots/:sub', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sent = await removePilot(req.params.sub);
  if (!sent.ok) return refuse(res, sent, PILOTS);
  res.json({ ok: true });
}));

module.exports = router;
