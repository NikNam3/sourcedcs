'use strict';
// A respot under way by its plan (plan.js): what each tug and elevator does now and how far it may go. Pure. `work` is the fact deckJets' { tasks, order, at: { by: number } }, `at` how many of its tasks each has done.
//   taskOf(work, by)        [id, task] what it does now or next; null: nothing more
//   freeOf(work, id, come)  how far on its way that one may go now (lists.js freeM); `come(id, task)` how far the one that is being done has come, in metres, -1: not begun
//   towOf(work, side)       [id, task] the next tow of that jet; null: none
//   teamsNext(work, most)   the tows whose people are called next, in the order of the plan: only tugs' first tows, so that a team never waits for one that comes after it
//   isAllDone(work)

const { freeM } = require('./lists.js');

const OVER = Infinity;
const taskOf = (work, by) => { const id = work.order[by]?.[work.at[by] ?? 0]; return id ? [id, work.tasks[id]] : null; };

function comeOf(work, come) {
  return (id) => {
    const task = work.tasks[id], i = work.order[task.by].indexOf(id), at = work.at[task.by] ?? 0;
    return i < at ? OVER : i > at ? -1 : come(id, task);
  };
}
const freeOf = (work, id, come) => freeM({ needs: work.tasks[id].needs.map(([m, x, d]) => [m, x, d ?? OVER]) }, comeOf(work, come));

const isLeft = (work, id) => { const { by } = work.tasks[id]; return work.order[by].indexOf(id) >= (work.at[by] ?? 0); };
const numberOf = (id) => Number(id.slice(1)); // lists.js numbers them as they begin in the plan
const tows = (work) => Object.keys(work.tasks).filter(id => work.tasks[id].kind === 'TOW' && isLeft(work, id)).sort((a, b) => numberOf(a) - numberOf(b));
const towOf = (work, side) => { const id = tows(work).find(x => work.tasks[x].side === side); return id ? [id, work.tasks[id]] : null; };
const teamsNext = (work, most) => tows(work).slice(0, most).map(id => [id, work.tasks[id]]);
const isAllDone = (work) => Object.keys(work.order).every(by => taskOf(work, by) === null);

module.exports = { taskOf, freeOf, towOf, teamsNext, isAllDone };
