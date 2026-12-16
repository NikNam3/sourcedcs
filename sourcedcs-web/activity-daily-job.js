'use strict';
const log = require('./logger');

/* Every member's activity score, rebuilt once per squadron day (squadron-day.js)
   from their voice minutes and vacations, and kept in memory only.

   Always a full recompute, never an incremental update to a stored S_raw
   (see ACTIVITY_SCORE.md §4, "recompute, don't accumulate") — a missed
   tick just means the next one recomputes the same history again, so
   nothing can corrupt a member's score across restarts or a skipped run. */

const activityScore = require('./activity-score');
const members = require('./records/members');
const voiceActivity = require('./records/voice-activity');
const { localDateKey } = require('./squadron-day');

const CHECK_INTERVAL_MS = 15 * 60 * 1000;

let scores = new Map(); /* member -> {current, delta7d, updatedAt} */

/* Converts a member's raw vacation entries ({ from, until } ISO datetimes,
   see records/members.js) into the { fromDay, untilDay } 'YYYY-MM-DD'
   day-ranges activity-score.js's recomputeMember expects, using the same
   day-boundary function (`localDateKey`) records/voice-activity.js uses —
   so a vacation day and a voice_day bucket always mean the same "day". */
function toVacationDayRanges(vacations) {
  if (!Array.isArray(vacations)) return [];
  return vacations
    .map((v) => {
      const fromMs = Date.parse(v.from);
      const untilMs = Date.parse(v.until);
      if (isNaN(fromMs) || isNaN(untilMs)) return null;
      return { fromDay: localDateKey(fromMs), untilDay: localDateKey(untilMs) };
    })
    .filter(Boolean);
}

/* The value of a read; a score is never worked out from missing data. */
function need(answer, what) {
  if (answer.state !== 'OK') throw new Error('no ' + what + ': ' + answer.reason);
  return answer.value;
}

/* No start date is known per member (see the caveat on activity-score.js's
   recomputeMember), so it counts from their earliest recorded voice day. */
function scoreOf(member, days) {
  const { current, delta7d } = activityScore.recomputeMember(days, localDateKey(Date.now()), null, toVacationDayRanges(member.vacations));
  return { current, delta7d, updatedAt: new Date().toISOString() };
}

async function rebuildAll() {
  const list = need(await members.list(), 'members');
  const days = need(await voiceActivity.allDays(), 'voice activity');
  scores = new Map(list.map(m => [m.id, scoreOf(m, days[m.id] || {})]));
}

/* One member, right after a vacation edit, so their score and status show it. */
async function rebuildOne(id) {
  const member = need(await members.get(id), 'members');
  if (!member) return;
  scores.set(id, scoreOf(member, need(await voiceActivity.memberDays(id), 'voice activity')));
}

/* null until the first rebuild, and for an unknown member. */
function getMemberScore(id) {
  return scores.get(id) ?? null;
}

/* Rebuilds now and then once per squadron day: a cheap look at the clock every
   `checkIntervalMs`, not a real cron. A rebuild that failed leaves the day open,
   so the next look tries again. */
function init({ checkIntervalMs = CHECK_INTERVAL_MS } = {}) {
  let doneDay = null;
  async function tick() {
    const today = localDateKey(Date.now());
    if (today === doneDay) return;
    try {
      await rebuildAll();
      doneDay = today;
    } catch (err) {
      log.error('[activity-score] daily rebuild failed:', (err && err.stack) || err);
    }
  }
  tick();
  setInterval(tick, checkIntervalMs).unref();
}

module.exports = { init, rebuildAll, rebuildOne, getMemberScore };
