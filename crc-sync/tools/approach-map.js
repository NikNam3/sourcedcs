#!/usr/bin/env node
'use strict';

// Draws an approaches file (sot/tools/import-approaches.ts's) as a page to compare with the charts (infra/RUNBOOK.md, "The
// approaches"): each procedure flown by the simulated pilot itself (traffic/fly.js), with its missed approach, seen from above and
// from the side. By hand: node tools/approach-map.js <file> <out.html> [windFrom windKt]
// The runway ends are the shipped facility files'. The page has published figures: like the file, not for the repository.

const fs = require('fs');
const path = require('path');
const { procedureFrom, onLine } = require('../src/flight/approach-procedure.js');
const { follow } = require('../src/traffic/fly.js');
const { projectPos, bearingDeg, haversineM } = require('../src/geo.js');
const { readShipped } = require('../src/tuning-file.js');

const CONFIG = path.join(__dirname, '../config');
const M_PER_NM = 1852;
const PX = 13; // to the nautical mile, from above
const LEG_COLOURS = { START: '#888', IN: '#888', ARC: '#c60', FINAL: '#06c', MISSED: '#090', HOLD: '#9c9' };

function runwayEnds() {
  const files = fs.readdirSync(CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(CONFIG, f), 'utf8')));
  return new Map(files.flatMap(f => Object.entries(f.fields ?? {})).flatMap(([field, { runways = [] }]) =>
    runways.flatMap(r => Object.entries(r.ends).map(([end, e]) => [`${field}/${end}`, e]))));
}

/** The procedure from `start` flown to the threshold, or, `goesAround`, missed 2 NM before it and held for a while. */
function flown(procedure, start, wind, goesAround) {
  const speeds = readShipped('traffic.json').militaryTypes.find(t => t.approach).approach;
  const env = { pointOf: () => null, magVarAt: () => 0, windOver: () => wind, speedsOf: () => speeds, procedureOf: () => procedure };
  const from = start.hold?.outboundTrue ?? 0;
  const [lat, lon] = projectPos(start.lat, start.lon, from, 5 * M_PER_NM);
  let ac = { lat, lon, levelFt: start.minFt, hdg: (from + 180) % 360, course: (from + 180) % 360, kt: 230, groundKt: 230, cruiseKt: 230, flown: null };
  const approach = { type: procedure.type, start: start.name, runwayEnd: procedure.end, maintainUntilEstablished: null, joins: null };
  const facts = (state, version) => ({ lateral: { version, state, values: { route: [start.fix], approach } }, vertical: { values: { alt: start.minFt / 100 } } });
  const way = [];
  let missedAtS = null;
  for (let s = 0; s < 3600; s++) {
    const { alongNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
    const isFinal = ac.approach?.leg === 'FINAL';
    if (isFinal && alongNm <= 0.02 && !goesAround) break;
    if (goesAround && missedAtS === null && isFinal && alongNm < 2) missedAtS = s;
    if (missedAtS !== null && s > missedAtS + 900) break;
    ac = follow(ac, missedAtS === null ? facts('APPROACH_CLEARED', 1) : facts('MISSED_APPROACH', 2), env, 1);
    way.push({ ...ac, leg: ac.approach?.leg ?? 'START', alongNm });
  }
  return way;
}

const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

/** `way` as lines, one a leg. */
function lines(way, xy) {
  const parts = [];
  for (const at of way) {
    if (parts.at(-1)?.leg !== at.leg) parts.push({ leg: at.leg, points: parts.length ? [parts.at(-1).points.at(-1)] : [] });
    parts.at(-1).points.push(xy(at).map(v => v.toFixed(1)).join());
  }
  return parts.map(p => `<polyline points="${p.points.join(' ')}" fill="none" stroke="${LEG_COLOURS[p.leg]}" stroke-width="2"/>`).join('');
}

function fromAbove(procedure, start, way) {
  const { navaid, threshold } = procedure;
  const middle = navaid ?? threshold;
  const xy = ({ lat, lon }) => {
    const nm = haversineM(middle.lat, middle.lon, lat, lon) / M_PER_NM;
    const deg = bearingDeg(middle.lat, middle.lon, lat, lon) * Math.PI / 180;
    return [350 + nm * Math.sin(deg) * PX, 350 - nm * Math.cos(deg) * PX];
  };
  const mark = (place, text) => { const [x, y] = xy(place); return `<circle cx="${x}" cy="${y}" r="3"/><text x="${x + 6}" y="${y - 5}">${esc(text)}</text>`; };
  const ring = start.arcNm && `<circle cx="350" cy="350" r="${start.arcNm * PX}" fill="none" stroke="#ddd"/>`;
  return `<svg viewBox="0 0 700 700" width="700">${ring || ''}${lines(way, xy)}${navaid ? mark(navaid, navaid.name) : ''}
${start.arcNm || !procedure.final.some(f => f.fix === start.fix) ? mark(start, `${start.fix} ${start.minFt}`) : ''}${procedure.final.map(f => mark(f, `${f.fix} ${f.minFt}`)).join('')}${mark(procedure.missed, `${procedure.missed.fix} (missed ${procedure.missed.climbFt})`)}</svg>`;
}

function fromTheSide(procedure, way) {
  const xy = ({ alongNm, levelFt }) => [680 - alongNm * 40, 230 - levelFt / 25];
  const final = way.filter(at => at.leg === 'FINAL' && at.alongNm < 16.5);
  const marks = procedure.final.map((f) => { const [x, y] = xy({ alongNm: f.nm, levelFt: f.minFt });
    return `<path d="M${x - 9} ${y + 1.5}h18" stroke="#c00"/><path d="M${x} ${y}V232" stroke="#ddd"/><text x="${x - 14}" y="${y + 14}">${esc(`${f.fix} ${f.minFt}`)}</text>`; });
  return `<svg viewBox="0 0 700 245" width="700"><path d="M0 232H700" stroke="#999"/>${marks.join('')}${lines(final, xy)}</svg>`;
}

function main([file, out, windFrom = '0', windKt = '0']) {
  if (!file || !out) { console.error('usage: node tools/approach-map.js <file> <out.html> [windFrom windKt]'); process.exit(2); }
  const { approaches } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ends = runwayEnds();
  const deg = (Number(windFrom) + 180) * Math.PI / 180;
  const wind = { eastKt: windKt * Math.sin(deg), northKt: windKt * Math.cos(deg) };
  const drawn = Object.entries(approaches).flatMap(([key, record]) => {
    const [field, runway, name] = key.split('/');
    const end = `${field}/${runway}`;
    const own = name.split('-')[0];
    return (own === 'ILS' ? ['ILS', 'LOC'] : [own]).flatMap((type) => {
      const procedure = ends.has(end) ? procedureFrom(record, ends.get(end), { end, type }) : { problem: 'no facility file has its runway end' };
      if (procedure.problem) return [`<h2>${esc(key)}</h2><p>${esc(procedure.problem)}</p>`];
      return procedure.starts.map((start) => {
        const [landing, missed] = [false, true].map(goesAround => flown(procedure, start, wind, goesAround));
        return `<h2>${esc([start.name, type, runway].filter(Boolean).join(' '))}</h2>${fromAbove(procedure, start, missed)}${fromTheSide(procedure, landing)}`;
      });
    });
  });
  fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>Approaches</title><style>body{font:13px sans-serif;margin:16px}svg{display:block;font:11px sans-serif}section{display:inline-block;vertical-align:top;margin-right:24px}</style>${drawn.map(d => `<section>${d}</section>`).join('')}`);
}

main(process.argv.slice(2));
