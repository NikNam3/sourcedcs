// The commands of docs/strip-commands.md, what a controller types from: the first cell of every row of its command tables, and the
// examples in its five rules.
import fs from 'node:fs';

export const doc = fs.readFileSync(new URL('../../../docs/strip-commands.md', import.meta.url), 'utf8');
const sections = doc.split(/^## /m).slice(1).filter(s => !/^(The five rules|Keys|Which strip|Several actions)/.test(s));
export const firstCells = sections.flatMap(s => s.split('\n').filter(l => l.startsWith('| `')).map(l => /^\| `([^`]+)`/.exec(l)[1]));
const rules = /^## The five rules$([\s\S]*?)^Altitudes/m.exec(doc)[1];
export const ruleCells = [...rules.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(c => !/^(@|X|E|R|05)$/.test(c));

/** A runway in front is the place, which the client takes off (command-line-model.js placeLine). */
const ON_RUNWAY = /^05 /;
const ON_SHIP = /^(CVN72|CAT3|405) /;
const PLACE_IDS = { '05': 'LTAG/05', CVN72: 'CVN72', CAT3: 'CVN72/CAT3', 405: 'sa1' };
/** The place or the ship aircraft (side number 405) a cell is typed on, or null for a flight's. */
export const placeOf = (cell) => ([ON_RUNWAY, ON_SHIP].some(re => re.test(cell)) ? PLACE_IDS[cell.split(' ')[0]] : null);
export const spoken = (cell) => cell.replace(ON_RUNWAY, '').replace(ON_SHIP, '');
