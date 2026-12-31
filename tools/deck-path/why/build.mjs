// node build.mjs <crc-sync directory> <esbuild package directory> <engine-test.mjs of the simulator> <saved situation.json>   writes deck-why.html, and engine-test.mjs to try the answers
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const [crc, esb, sim, saved] = process.argv.slice(2).map(p => path.resolve(p)), here = import.meta.dirname, { build } = createRequire(import.meta.url)(esb);
const outline = fs.readFileSync(`${crc}/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${outline.slice(outline.indexOf('Object.freeze({'), outline.indexOf('});') + 2)}`)();

// Listening points: they tell, they change nothing.
const POINTS = {
  'tows.js': [
    ['(to, n) => (effort?.left <= 0 || met.times >= MET ? undefined : isTooFar(to) || L.isGoingDown(deck, to, side) || asked.q.isShut(to) || isBarred(to) ? false : find(to, n >= thorough))',
      `(to, n) => { const say = (why, x) => { globalThis.WHY?.place?.(to, why); return x; }; if (effort?.left <= 0 || met.times >= MET) return undefined; if (isTooFar(to)) return say('shut in', false); if (L.isGoingDown(deck, to, side)) return say('elevator', false); if (asked.q.isShut(to)) return say('no room', false); if (isBarred(to)) return say('shuts others', false); const w = find(to, n >= thorough); return say(w ? 'taken' : 'no way', w); }`],
    ['    if (way) return { to, way };\n  }\n  return null;\n}\n\nmodule.exports = {', "    globalThis.WHY?.place?.(to, way ? 'taken' : 'no way');\n    if (way) return { to, way };\n  }\n  return null;\n}\n\nmodule.exports = { questionFor,"]],
  'thoughts.js': [['module.exports = {', 'module.exports = { arrived,']],
  'way.js': [['    if (!over) continue;\n', '    globalThis.WHY?.curve?.(() => [q.from, ...places, ...(placesOf(start, c, 3, () => true) ?? []), ...end.back], Boolean(over));\n    if (!over) continue;\n']],
  'way-search.js': [['  open.push(0, { cost: 0,', '  globalThis.WHY?.begin?.();\n  open.push(0, { cost: 0,'], ['    done.add(key);\n', '    done.add(key); globalThis.WHY?.cell?.(at.p, at.way);\n']],
  'foot-way.js': [['    done[i] = 1;\n    if (isEnd(i))', '    done[i] = 1; globalThis.WHY?.foot?.(at(i));\n    if (isEnd(i))']],
};
const probed = (file) => { let s = fs.readFileSync(file, 'utf8'); for (const [a, b] of POINTS[path.basename(file)] ?? []) { if (s.split(a).length !== 2) throw new Error(`${file}: ${a.slice(0, 60)}`); s = s.replace(a, () => b); } return s; };

async function scenesNow() {
  const { createSim } = await import(sim), units = [{ unit: 900, type: 'SH-60B', f: -94.8, r: 32.2, h: 0 }];
  const take = (title, s) => structuredClone({ title, v: s.v(), crew: s.raw(), units, now: s.k.now() });
  const set = (to) => { const s = createSim(); for (let i = 0; i < 40; i += 1) s.tick(); s.order({ do: 'type', text: `RESPOT ${to}` }); for (let i = 0; i < 20 && !Object.values(s.v().jets).some(j => j.queue !== null); i += 1) s.tick(); return s; };
  const both = take('A launch deck, now set for Both', set('BOTH')), recovery = take('A launch deck, now set for Recovery', set('RECOVERY')), jam = structuredClone(both), d = JSON.parse(fs.readFileSync(saved, 'utf8'));
  for (const j of d.jets) { const { type, state, mark, isByHand, queue, isBelow, lift, p, to } = j; jam.v.jets[j.side] = { ...jam.v.jets[j.side], type, state: state === 'STANDING' ? state : 'HANGAR', mark, isByHand, queue, isBelow, lift, at: state === 'STANDING' ? p : null, to, way: null }; }
  jam.title = 'Your jam at elevator 1'; jam.now = d.now; jam.v.setFor = d.setFor; jam.v.isRespotDue = false; jam.crew.jobs = {};
  for (const m of d.team.list) { const g = jam.crew.people[m.id] ? 'people' : 'tools'; if (jam.crew[g][m.id]) jam.crew[g][m.id] = { ...jam.crew[g][m.id], job: null, post: null, at: m.p, way: null, since: null, goal: null, goalOf: null }; }
  return [both, recovery, jam];
}
const kept = `${here}/scenes.json`, scenes = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : await scenesNow(); // delete scenes.json to take them anew
fs.writeFileSync(kept, JSON.stringify(scenes));
const plugin = { name: 'crc', setup(b) {
  b.onResolve({ filter: /^CRC\// }, a => ({ path: path.join(crc, a.path.slice(4)) }));
  b.onResolve({ filter: /^virtual:/ }, a => ({ path: a.path, namespace: 'virtual' }));
  b.onLoad({ filter: /.*/, namespace: 'virtual' }, a => ({ contents: JSON.stringify({ 'virtual:half': half, 'virtual:scenes': scenes }[a.path]), loader: 'json' }));
  b.onLoad({ filter: /src\/flight\/ship\/deck\/[a-z-]+\.js$/ }, a => ({ contents: probed(a.path), loader: 'js' }));
} };
const common = { entryPoints: [`${here}/engine.mjs`], bundle: true, write: false, plugins: [plugin], logLevel: 'error' };
fs.writeFileSync(`${here}/engine-test.mjs`, (await build({ ...common, format: 'esm', platform: 'browser' })).outputFiles[0].text);
const worker = (await build({ ...common, format: 'iife', platform: 'browser', minify: true })).outputFiles[0].text;
const page = fs.readFileSync(`${here}/page.html`, 'utf8').replace('%ENGINE%', () => worker.replaceAll('</script', '<\\/script'));
fs.writeFileSync(`${here}/deck-why.html`, page); console.log(`deck-why.html ${(page.length / 1024).toFixed(0)} KB`);
