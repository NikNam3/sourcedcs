// node build.mjs <crc-sync directory> <esbuild package directory>   writes deck-sim.html, and engine-test.mjs for test.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { execSync } from 'node:child_process';
const [crc, esb] = process.argv.slice(2).map(p => path.resolve(p)), here = import.meta.dirname;
const { build } = createRequire(import.meta.url)(esb);
const wing = Object.values(JSON.parse(fs.readFileSync(`${crc}/config/efsp-facility-carrier.json`)).ships).find(s => s.deckPlan).deckPlan.airWing.map(({ side, type, downMin }) => ({ side, type, ...(downMin ? { downMin } : {}) }));
const fixture = fs.readFileSync(`${crc}/tests/fixtures/facility-s2/efsp-facility-carrier.json`, 'utf8');
const outline = fs.readFileSync(`${crc}/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${outline.slice(outline.indexOf('Object.freeze({'), outline.indexOf('});') + 2)}`)();
const STUBS = { fs: `module.exports = { readFileSync: () => ${JSON.stringify(fixture)}, existsSync: () => false, readdirSync: () => [] };`, path: `const join = (...a) => a.filter(Boolean).join('/'); module.exports = { join, resolve: join, dirname: (p) => p, basename: (p) => p, sep: '/' };`, worker_threads: `module.exports = { Worker: class {} };` };
let begun = null;
const plugin = { name: 'crc', setup(b) {
  b.onResolve({ filter: /^CRC\// }, a => ({ path: path.join(crc, a.path.slice(4)) }));
  b.onResolve({ filter: /^virtual:/ }, a => ({ path: a.path, namespace: 'virtual' }));
  b.onLoad({ filter: /.*/, namespace: 'virtual' }, a => ({ contents: JSON.stringify({ 'virtual:wing': wing, 'virtual:half': half, 'virtual:begun': begun }[a.path]), loader: 'json' }));
  b.onResolve({ filter: /^(node:)?(fs|path|worker_threads)$/ }, a => ({ path: a.path.replace('node:', ''), namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: STUBS[a.path], loader: 'js' }));
  b.onLoad({ filter: /tests\/helpers\/.*\.mjs$/ }, a => ({ contents: fs.readFileSync(a.path, 'utf8').replace(/^import \{ createRequire \}.*$/m, '').replace(/^const require = createRequire.*$/m, '').replaceAll('import.meta.dirname', "''"), loader: 'js' }));
} };
const common = { entryPoints: [`${here}/engine.mjs`], bundle: true, write: false, plugins: [plugin], logLevel: 'error', define: { 'process.env': '{}', __dirname: '""' } };
const testFile = async () => fs.writeFileSync(`${here}/engine-test.mjs`, (await build({ ...common, format: 'esm', platform: 'browser' })).outputFiles[0].text);
await testFile();
begun = Object.fromEntries(Object.entries((await import(`${here}/engine-test.mjs`)).createSim().v().jets).map(([side, j]) => [side, j.at && j.state !== 'HANGAR' ? j.at : null]));
await testFile();
const worker = (await build({ ...common, format: 'iife', platform: 'browser', minify: true })).outputFiles[0].text;
const rev = execSync('git rev-parse --short HEAD', { cwd: crc }).toString().trim();
const page = fs.readFileSync(`${here}/page.html`, 'utf8').replace('%REV%', () => rev).replace('%ENGINE%', () => worker.replaceAll('</script', '<\\/script'));
fs.writeFileSync(`${here}/deck-sim.html`, page);
console.log(`deck-sim.html ${(page.length / 1024).toFixed(0)} KB, rules of ${rev}, ${wing.length} jets`);
