// The commands of docs/strip-commands.md, what a controller types from: the first cell of every row of its command tables, and the
// examples in its five rules.
import fs from 'node:fs';

export const doc = fs.readFileSync(new URL('../../../docs/strip-commands.md', import.meta.url), 'utf8');
const sections = doc.split(/^## /m).slice(1).filter(s => !/^(The five rules|Keys|Which strip|Several actions)/.test(s));
export const firstCells = sections.flatMap(s => s.split('\n').filter(l => l.startsWith('| `')).map(l => /^\| `([^`]+)`/.exec(l)[1]));
const rules = /^## The five rules$([\s\S]*?)^Altitudes/m.exec(doc)[1];
export const ruleCells = [...rules.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(c => !/^(@|X|E|R|05)$/.test(c));

/** A runway in front is the place, which the client takes off (command-line-model.js placeLine). */
export const ON_RUNWAY = /^05 /;
export const spoken = (cell) => cell.replace(ON_RUNWAY, '');
