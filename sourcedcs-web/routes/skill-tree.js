'use strict';
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const skillTree = require('../records/skill-tree');
const grades = require('../records/grades');
const trainingRules = require('../records/training-rules');
const discordClient = require('../discord-client');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const TREE = 'skill tree';
const GRADES = 'grades';

/* ── Skill Tree (public read, admin write) ── */
router.get('/skill-tree', route(async (_req, res) => {
  const tree = take(res, await skillTree.get(), TREE);
  if (tree !== undefined) res.json(tree);
}));

router.put('/skill-tree', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sent = await skillTree.replace(req.body);
  if (!sent.ok) return refuse(res, sent, TREE);
  res.json(sent.result);
}));

/* ── Skill Grades ── */
router.get('/skill-grades', auth.requireAuth, route(async (req, res) => {
  const sub = req.user.sub;
  if (auth.isSkillAdminUser(req)) {
    const all = take(res, await grades.all(), GRADES);
    if (all !== undefined) res.json(all);
    return;
  }
  const own = take(res, await grades.forPilot(sub), GRADES);
  if (own !== undefined) res.json({ [sub]: own });
}));

router.get('/skill-grades/:pilotId', auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const own = take(res, await grades.forPilot(req.params.pilotId), GRADES);
  if (own !== undefined) res.json(own);
}));

const MAX_GRADE_NOTES_LEN = 500;
router.put('/skill-grades/:pilotId/:itemId', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const { pilotId, itemId } = req.params;
  const { grade, notes } = req.body;

  if (!grade || !store.VALID_GRADES.has(grade)) {
    return res.status(400).json({ error: 'grade must be one of U, F, G, E' });
  }

  const sent = await trainingRules.setGrade(pilotId, itemId, {
    grade,
    notes: store.sanitizeStr(notes || '', MAX_GRADE_NOTES_LEN),
    gradedBy: req.user.name || req.user.preferred_username || req.user.sub || '',
  });
  if (!sent.ok) return refuse(res, sent, GRADES);
  sent.result.closed.forEach(deleteDiscordMessage);
  res.json(sent.result.grade);
}));

/* A closed request's message goes from the grading channel. */
function deleteDiscordMessage(request) {
  if (!request.discord_message_id || !discordClient.DISCORD_BOT_TOKEN || !discordClient.GRADING_CHANNEL_ID) return;
  discordClient.discordDelete('/channels/' + discordClient.GRADING_CHANNEL_ID + '/messages/' + request.discord_message_id)
    .catch(err => log.error('[grading] Discord message delete failed:', err.message));
}

router.delete('/skill-grades/:pilotId/:itemId', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const sent = await grades.remove(req.params.pilotId, req.params.itemId);
  if (!sent.ok) return refuse(res, sent, GRADES);
  res.json({ ok: true });
}));

module.exports = router;
