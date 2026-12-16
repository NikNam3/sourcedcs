'use strict';
/* Minutes in voice calls: {members: {[id]: {lastCallEnd, days: {[squadron day]:
   minutes}}}, overview: {byDateHour: {[squadron day]: [24 minutes by UTC hour]}}}.
   The hours are literal UTC: "when do people play", apart from the day boundary. */
const { localDateKey } = require('../squadron-day');
const { openJson } = require('./json-store');
const { ok, done } = require('./answers');

const RETENTION_DAYS = 370;
const DAY_MS = 86400000;

function upgrade(raw) {
  const members = {};
  for (const [id, { lastCallEnd = null, days = {} }] of Object.entries(raw.members || {})) members[id] = { lastCallEnd, days };
  return { members, overview: { byDateHour: (raw.overview && raw.overview.byDateHour) || {} } };
}

const file = openJson('voice-activity.json', {}, { upgrade });
let unsaved = false;

/* Adds minutes ([{member, hourStart (ISO, a full UTC hour), minutes}]) and notes
   ended calls ([{member, at (ISO)}]). What cannot be saved still counts, and goes
   to the file with the next checkpoint: never send it again. */
async function checkpoint({ minutes, callEnds }) {
  if (!minutes.length && !callEnds.length && !unsaved) return done({ added: 0 });
  const { members, overview } = structuredClone(file.get());
  const recordOf = (id) => (members[id] ??= { lastCallEnd: null, days: {} });
  for (const entry of minutes) {
    const hour = new Date(entry.hourStart);
    const day = localDateKey(hour.getTime());
    const { days } = recordOf(entry.member);
    days[day] = (days[day] || 0) + entry.minutes;
    overview.byDateHour[day] ??= new Array(24).fill(0);
    overview.byDateHour[day][hour.getUTCHours()] += entry.minutes;
  }
  for (const { member, at } of callEnds) recordOf(member).lastCallEnd = at;
  const refusal = file.put({ members, overview }, { keep: true });
  unsaved = Boolean(refusal);
  return refusal || done({ added: minutes.length });
}

async function memberDays(id) {
  return ok(file.get().members[id]?.days ?? {});
}

/* {[member]: {[day]: minutes}}, for who has any. */
async function allDays() {
  return ok(Object.fromEntries(Object.entries(file.get().members).map(([id, m]) => [id, m.days])));
}

/* {[member]: ISO time}, for who has ended a call. */
async function lastCallEnds() {
  const ended = Object.entries(file.get().members).filter(([, m]) => m.lastCallEnd);
  return ok(Object.fromEntries(ended.map(([id, m]) => [id, m.lastCallEnd])));
}

function weekStart(day) {
  const d = new Date(day + 'T00:00:00Z');
  const weekday = d.getUTCDay(); /* 0 = Sun .. 6 = Sat */
  d.setUTCDate(d.getUTCDate() + (weekday === 0 ? -6 : 1 - weekday));
  return d.toISOString().slice(0, 10);
}

/* Everyone's minutes over the last `rangeDays` days: mode 'hourly' {buckets: by
   UTC hour}, 'weekly' {weeks: [{weekStart, minutes}]}, 'daily' {days: [{date, minutes}]}. */
async function overview(mode, rangeDays) {
  const { byDateHour } = file.get().overview;
  const now = Date.now();
  const dates = Array.from({ length: rangeDays }, (_, i) => localDateKey(now - (rangeDays - 1 - i) * DAY_MS));

  if (mode === 'hourly') {
    const buckets = new Array(24).fill(0);
    for (const date of dates) (byDateHour[date] || []).forEach((minutes, hour) => { buckets[hour] += minutes; });
    return ok({ mode, buckets });
  }

  const days = dates.map(date => ({ date, minutes: (byDateHour[date] || []).reduce((a, b) => a + b, 0) }));
  if (mode !== 'weekly') return ok({ mode: 'daily', days });

  const byWeek = new Map();
  for (const { date, minutes } of days) byWeek.set(weekStart(date), (byWeek.get(weekStart(date)) || 0) + minutes);
  return ok({ mode, weeks: [...byWeek].map(([start, minutes]) => ({ weekStart: start, minutes })) });
}

/* Drops the days older than RETENTION_DAYS. */
async function prune() {
  const cutoff = localDateKey(Date.now() - RETENTION_DAYS * DAY_MS);
  const { members, overview: { byDateHour } } = structuredClone(file.get());
  let dropped = 0;
  for (const byDay of [...Object.values(members).map(m => m.days), byDateHour]) {
    for (const day of Object.keys(byDay)) {
      if (day < cutoff) { delete byDay[day]; dropped += 1; }
    }
  }
  if (!dropped) return done({ dropped });
  return file.put({ members, overview: { byDateHour } }) || done({ dropped });
}

module.exports = { checkpoint, memberDays, allDays, lastCallEnds, overview, prune };
