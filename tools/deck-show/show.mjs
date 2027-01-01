#!/usr/bin/env node
// The deck show: every visual and audio thing of the flight deck, one step each. `node show.mjs` tells how.
import { appendFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import ship from './features/ship.mjs';
import jets from './features/jets.mjs';
import machines from './features/machines.mjs';
import people from './features/people.mjs';
import words from './features/words.mjs';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';

export const FEATURES = [...ship, ...jets, ...machines, ...people, ...words];
const HERE = new URL('.', import.meta.url);
const RESULTS = new URL('results.jsonl', HERE);
const STATUS = { SEEN: 'a player saw or heard it', SERVER: 'works on the server, a player has not confirmed this one', UNTRIED: 'a way exists, never looked at', NONE: 'no way found' };

export function catalogue(results = []) {
  const last = new Map(results.map(r => [r.id, r]));
  const out = ['# Flight deck: every visual and audio feature', '', `Made by \`node show.mjs doc\` from features/*.mjs; do not edit. ${FEATURES.length} features.`, '',
    ...Object.entries(STATUS).map(([k, v]) => `- **${k}** (${FEATURES.filter(f => f.status === k).length}): ${v}`), ''];
  for (const group of [...new Set(FEATURES.map(f => f.group))]) {
    out.push(`## ${group}`, '');
    for (const f of FEATURES.filter(x => x.group === group)) {
      const r = last.get(f.id);
      out.push(`### ${f.id} ${f.title} [${f.status}${r ? `, demo: ${r.verdict}` : ''}]`, `- You see or hear: ${f.sees}`, `- How: ${f.how}`, `- From: ${f.from}`,
        ...(f.run ? [`- Test: \`node show.mjs run ${f.id}\`${f.needs ? ` (needs ${f.needs === 'ai' ? '--ai NAME' : f.needs === 'jet' ? 'a cold jet, --jet NAME' : 'you in a jet'})` : ''}${f.risky ? ' (risky: empty server first)' : ''}`] : []),
        ...(r?.note ? [`- Seen in the demo: ${r.note}`] : []), '');
    }
  }
  return out.join('\n');
}

const results = () => (existsSync(RESULTS) ? readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);

async function main() {
  const { values: o, positionals: [cmd, ...ids] } = parseArgs({ allowPositionals: true, options: {
    ship: { type: 'string' }, at: { type: 'string', default: '-48,-14' }, jet: { type: 'string', default: 'CRCDECK-CVN72-310' }, unit: { type: 'string' }, ai: { type: 'string' },
    cat: { type: 'string', default: '1' }, man: { type: 'string' }, risky: { type: 'boolean' }, force: { type: 'boolean' }, 'no-ask': { type: 'boolean' } } });
  if (cmd === 'doc') { writeFileSync(new URL('FEATURES.md', HERE), catalogue(results())); return console.log('FEATURES.md'); }
  if (cmd === 'said') {
    const [id, mark, ...note] = ids;
    appendFileSync(RESULTS, `${JSON.stringify({ id, at: new Date().toISOString(), verdict: { y: 'yes', n: 'no', p: 'partly' }[mark] ?? 'not judged', note: note.join(' ') })}\n`);
    return writeFileSync(new URL('FEATURES.md', HERE), catalogue(results()));
  }
  if (cmd === 'list') return FEATURES.forEach(f => console.log(f.id, f.status.padEnd(7), f.title, f.run ? '' : '(no test)'));
  if (cmd !== 'run' && cmd !== 'clear') return console.log('node show.mjs list | doc | clear | run <ids or a group letter, or all>  [--jet NAME] [--at f,r] [--risky]');

  const dcs = connect();
  const s = await openStage(dcs, { ship: o.ship, at: o.at.split(',').map(Number), jet: o.jet });
  console.log(s.loaded);
  // one player on is the one watching; with more, the demo would move things on somebody else's deck
  const on = await s.players();
  if (on.length > 1 && !o.force) throw new Error(`more than one player is on: ${on.join(', ')}. The demo moves things on their deck; --force runs it anyway.`);
  const homes = await s.men();
  if (cmd === 'clear') { await s.clear(homes); return process.exit(0); }

  const chosen = FEATURES.filter(f => f.run && (ids.includes('all') || ids.some(i => f.id === i || (i.length === 1 && f.id.startsWith(i)))));
  const opts = { unit: o.unit, ai: o.ai, cat: Number(o.cat), man: o.man === undefined ? undefined : Number(o.man) };
  const ask = o['no-ask'] ? null : createInterface({ input: process.stdin, output: process.stdout });
  for (const f of chosen) {
    if (f.risky && !o.risky) { console.log(`${f.id} left out: risky, add --risky`); continue; }
    if (f.needs === 'ai' && !o.ai) { console.log(`${f.id} left out: needs --ai NAME`); continue; }
    console.log(`\n${f.id} ${f.title}\n  look for: ${f.sees}`);
    await s.note(`${f.id}  ${f.title}\n${f.sees}`, 20);
    let failed = '';
    try { await f.run(s, opts); } catch (e) { failed = e.message; console.log('  did not run:', e.message); }
    if (!ask) { // run for somebody else, who tells the verdict afterwards: node show.mjs said ID y|n|p note
      if (failed) appendFileSync(RESULTS, `${JSON.stringify({ id: f.id, at: new Date().toISOString(), verdict: 'not judged', note: failed })}\n`);
      await s.clear(homes); await nap(6000); continue;
    }
    const said = (await ask.question('  seen? y / n / p(artly), then any note; q stops: ')).trim();
    if (said === 'q') break;
    const verdict = { y: 'yes', n: 'no', p: 'partly' }[said[0]] ?? 'not judged';
    appendFileSync(RESULTS, `${JSON.stringify({ id: f.id, at: new Date().toISOString(), verdict, note: [said.slice(1).trim(), failed].filter(Boolean).join('; ') })}\n`);
    await s.clear(homes); await nap(2000);
  }
  ask?.close();
  writeFileSync(new URL('FEATURES.md', HERE), catalogue(results()));
  process.exit(0);
}

if (import.meta.main ?? process.argv[1]?.endsWith('show.mjs')) main().catch(e => { console.error(e.message); process.exit(1); });
