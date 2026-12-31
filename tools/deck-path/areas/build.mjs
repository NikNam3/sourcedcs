// node build.mjs <repo directory> <layouts drawn in the deck editor> [areas.json to begin with]   writes deck-areas.html: where jets may stand, drawn for each thing the deck is set for
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const [repo, drawn] = process.argv.slice(2).map(p => path.resolve(p)), crc = `${repo}/crc-sync`, here = import.meta.dirname, plan = createRequire(import.meta.url)(`${crc}/src/flight/ship/deck/plans/nimitz.js`);
const o = fs.readFileSync(`${crc}/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${o.slice(o.indexOf('Object.freeze({'), o.indexOf('});') + 2)}`)();
const { paint } = await import(`${repo}/crc-desktop/app/public/js/panels/ship/deck/deck-paint-nimitz.js`), K = 10, cm = (v) => +(v * K).toFixed(1); // the paint as CRC's FLIGHT DECK draws it, ten units a metre
const jets = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(drawn, 'utf8')).layouts).map(([k, l]) => [k, (l.jets ?? []).map(({ type, f, r, h }) => ({ type, f, r, h }))]));
const today = Object.fromEntries(Object.entries(plan.packs).map(([k, packs]) => [k, packs.map(p => p.within)]));
const data = { hull: plan.hull, island: plan.island, landingArea: plan.landingArea, catapults: plan.catapults, elevators: Object.fromEntries(Object.entries(plan.elevators).map(([n, e]) => [n, e.opening])), half, jets, today, start: process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')).sets : null };
fs.writeFileSync(`${here}/deck-areas.html`, fs.readFileSync(`${here}/page.html`, 'utf8').replace('/*DATA*/null', () => JSON.stringify(data)).replace('<!--PAINT-->', () => String(paint(cm, cm, K)))); console.log('deck-areas.html');
