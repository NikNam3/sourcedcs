'use strict';

// A job at work: from step to step along the arrows of its flow (flows.js). Pure, and general: it knows no kind of job.
//   begin(flow)                    At [{ flow, step, since, isBegun }]: the step it is at in each flow it is in, the one called last at the end
//   advance(at, board, now)        { at, orders, isOver }   as far as the board lets it go now; `orders` [{ flow, step, … }] what somebody is to begin with. It is given once, `at` remembers it
//   board { look(look, frame), isDone(step, frame), standsMs() }   what the board says; `standsMs` how long the pilot has stood still, for a limit that counts only that
// A step is passed at most once in one call: a question that asks round and round goes on in the next second.

const MINUTE_MS = 60_000;

const frame = (flow, step, now) => ({ flow, step, since: now, isBegun: false });
const begin = (flows, id, now) => [frame(id, flows[id].start, now)];

const isLate = (s, f, board, now) => s.late !== undefined && (s.late.counts === 'standing' ? Math.min(now - f.since, board.standsMs()) : now - f.since) >= s.late.min * MINUTE_MS;

/** Where it goes from this step now: a step, or null: it stays. */
function nextOf(s, f, board, now) {
  if (s.act === 'ask') return board.look(s.look, f) ? s.yes : s.no;
  if (s.act === 'wait' ? board.look(s.look, f) : f.isBegun && board.isDone(s, f)) return s.next;
  return isLate(s, f, board, now) ? s.late.next : null;
}

function advance(flows, at, board, now) {
  const orders = [], passed = new Set();
  let all = at;
  while (all.length) {
    const f = all.at(-1), s = flows[f.flow].steps[f.step], below = all.slice(0, -1), key = `${all.length} ${f.flow} ${f.step}`;
    if (s.act === 'end') { // back to the one that called it, past the call
      const by = below.at(-1);
      all = by ? [...below.slice(0, -1), frame(by.flow, flows[by.flow].steps[by.step].next, now)] : [];
      continue;
    }
    if (passed.has(key)) break;
    if (s.act === 'call') { passed.add(key); all = [...below, { ...f, isBegun: true }, ...begin(flows, s.flow, now)]; continue; }
    if (!['ask', 'wait'].includes(s.act) && !f.isBegun) { orders.push({ flow: f.flow, step: f.step, ...s }); all = [...below, { ...f, isBegun: true }]; }
    const next = nextOf(s, all.at(-1), board, now);
    if (next === null) break;
    passed.add(key);
    all = [...below, frame(f.flow, next, now)];
  }
  return { at: all, orders, isOver: all.length === 0 };
}

module.exports = { begin, advance };
