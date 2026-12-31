'use strict';
// What the way finder does step by step, for deck-steps.html: build-steps.mjs makes it write down what it looks at (globalThis.TR).
const CRC = 'crc', D = `${CRC}/src/flight/ship/deck/`, W = require(`${D}way.js`), R = require(`${D}way-room.js`), { lineOf } = require(`${D}way-line.js`), plan = require(`${D}plans/nimitz.js`), { withTug, turned } = require('./order.cjs')(CRC), { tugOf, toJet } = require('./road.cjs')(CRC), { gapOf } = require(`${D}outline.js`), { hasTugRoom } = require(`${D}crew-near.js`), C = require(`${D}cells.js`), G = require(`${D}geometry.js`);
const ANGLES = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75];
globalThis.steps = {
  tugOf,
  /** Every check of one place, one after the other, and what each says. */
  fit(p, type, others) {
    const jet = { ...p, type }, a = p.h * Math.PI / 180, beside = (m, s) => ({ f: p.f + m * Math.cos(a) - s * Math.sin(a), r: p.r + m * Math.sin(a) + s * Math.cos(a) }), half = { FA18: 4.2, F14: 5.1, E2: 4.5, S3: 4.5 };
    const wheels = [[5.5, 0], [-2, 2.8], [-2, -2.8]].map(([m, s]) => { const w = beside(m, s); return { ...w, ok: C.isOnDeck(plan, w) }; }), circles = R.circlesOf(p).map(c => ({ f: c.f, r: c.r, reach: half[type] })), { wallPoints } = C.cellsOf(plan), isWall = circles.some(c => wallPoints.some(w => G.gap(w, c) < half[type] + 0.4));
    const near = others.map((o) => { const hull = R.hullOf(o), isRough = circles.some(c => hull.some(b => G.gap(b, c) < c.reach + b.reach + 1.3)); return { id: o.id, isRough, hull, gap: isRough ? gapOf(jet, o) : null }; }).filter(o => o.isRough);
    const tugs = ANGLES.map(deg => ({ ...tugOf({ ...jet, deg }), deg, ok: hasTugRoom({ plan, jets: {}, teams: null }, jet, others, [deg]) }));
    return { wheels, circles, isWall, near, tugs, isWheels: wheels.every(w => w.ok), isJets: near.every(o => o.gap >= 1), isTug: tugs.some(t => t.ok) };
  },
  run({ jet, goal, others }) {
    const TR = globalThis.TR = { stage: '', curves: [], shots: [], bends: [], visited: [], far: null, raw: null, line: lineOf({ plan, from: jet, to: goal, type: jet.type, others }).corners }, t0 = performance.now(), q = { plan, from: jet, to: goal, type: jet.type, others, towed: [], by: new Set(), isShut: withTug(plan, jet.type, others, [jet, goal], () => false), effort: { left: 60000 } }, legs = W.findWay(q); globalThis.TR = null;
    return { ...TR, ms: performance.now() - t0, legs: legs && turned(plan, jet.type, legs, others) };
  },
};
