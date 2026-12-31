'use strict';

// Asks what takes long about a flight deck (flight/ship/deck/thoughts.js) in another thread, so that nobody else waits for it (docs/adr/0235).
//   of(ship, question, deck, args, { isOldGood }) -> the answer, or null: there is none yet, or it is one for another deck than this. `isOldGood`: to be shown only, the
//             last one will do. Asking is what starts the work: one of a kind for each ship at a time, a second later its answer is there
//   reset()   another mission · close()  the thread ends
// createThinker({ run })   run(job, done): done(error, answer) once. `runHere` works it out at once (tests), `createThread` in two worker threads; one that breaks is
//                          started anew with the next question.

const { Worker } = require('node:worker_threads');
const path = require('node:path');
const { answerTo, keyOf, againMs, kindOf } = require('../../../flight/ship/deck/thoughts.js');

const runHere = ({ question, deck, args }, done) => done(null, answerTo(question, deck, args));

/** @param {{ run?: Function, close?: Function }} [d] */
function createThinker({ run = runHere, close = () => {} } = {}) {
  let known = new Map(); // ship and question -> { key, answer, isOpen, asked }

  function of(ship, question, deck, args = {}, { isOldGood = false } = {}) {
    const name = `${ship} ${question} ${kindOf(question, args)}`, key = keyOf(question, deck, args), all = known;
    if (!all.has(name)) all.set(name, { key: null, answer: null, isOpen: false, asked: null });
    const mine = all.get(name), had = mine.key === key ? mine.answer : null, ms = againMs(question, deck), isOld = ms !== Infinity && !(args.now - mine.asked < ms);
    if (!mine.isOpen && (mine.key !== key || isOld)) {
      mine.isOpen = true;
      run({ question, deck, args }, (error, answer) => { mine.isOpen = false; if (!error) Object.assign(mine, { key, answer, asked: args.now ?? null }); });
    }
    return mine.key === key && !mine.isOpen ? mine.answer : had ?? (isOldGood ? mine.answer : null);
  }

  return { of, reset() { known = new Map(); }, close };
}

const LONG = Object.freeze(['wing', 'layout', 'end', 'stock']); // the planner's take many seconds: they have a thread of their own, so that nobody who is led or towed waits for them

/** `run` in worker threads. @param {{ warn }} log */
function createThread(log) {
  const threads = [oneThread(log), oneThread(log)], of = (question) => threads[LONG.includes(question) ? 1 : 0];
  return { run: (job, done) => of(job.question).run(job, done), close: () => Promise.all(threads.map(t => t.close())) };
}

function oneThread(log) {
  let worker = null, last = 0;
  const open = new Map(); // job number -> done

  function start() {
    const mine = new Worker(path.join(__dirname, 'think-worker.js'));
    const ended = (why) => {
      if (worker !== mine) return;
      worker = null;
      log.warn(`[deck] the thread that looks for places and ways ended: ${why}`);
      const all = [...open.values()];
      open.clear();
      for (const done of all) done(new Error(why));
    };
    mine.on('message', ({ id, error, answer }) => {
      const done = open.get(id);
      open.delete(id);
      if (error) log.warn(`[deck] ${error}`);
      done?.(error ? new Error(error) : null, answer);
    });
    mine.on('error', e => ended(e.stack ?? String(e)));
    mine.on('exit', code => ended(`code ${code}`));
    mine.unref();
    return mine;
  }

  return {
    run({ question, deck, args }, done) {
      worker ??= start();
      const { plan, planName, ...rest } = deck, id = ++last;
      open.set(id, done);
      worker.postMessage({ id, question, planName, deck: rest, args });
    },
    async close() { const w = worker; worker = null; open.clear(); await w?.terminate(); },
  };
}

module.exports = { createThinker, createThread };
