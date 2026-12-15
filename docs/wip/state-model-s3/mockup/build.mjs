// Bundles the real flight model (crc-sync/src) and this throwaway client into one HTML page.
//   node build.mjs <out.html>
import fs from 'node:fs';
import path from 'node:path';
const here = import.meta.dirname;
const root = path.resolve(here, '../../../..');
const mods = new Map();
const STUBS = { fs: 'stub-fs.cjs', path: 'stub-path.cjs', crypto: 'stub-crypto.cjs' };
const resolve = (from, req) => {
  const bare = req.replace(/^node:/, '');
  if (STUBS[bare]) return path.join(here, STUBS[bare]);
  if (!req.startsWith('.')) throw new Error(`${from} requires ${req}`);
  const p = path.resolve(path.dirname(from), req);
  return [p, `${p}.js`, `${p}.json`, path.join(p, 'index.js')].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
};
const add = (file) => {
  if (mods.has(file)) return;
  mods.set(file, null);
  let src = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) { mods.set(file, `module.exports=${src}`); return; }
  src = src.replace(/require\(\s*'([^']+)'\s*\)/g, (all, req) => {
    const to = resolve(file, req);
    if (!to) return all;
    add(to);
    return `require('${path.relative(root, to)}')`;
  }).replace(/^\s*\/\/.*$/gm, '').replace(/<\/script/g, '<\\/script');
  mods.set(file, src);
};
const entry = path.join(here, 'server.cjs');
add(entry);
const seed = ['config/sensor-specs.json'].map(f => [`/crc-sync/src/${f}`, fs.readFileSync(path.join(root, 'crc-sync', f), 'utf8')]);
const bundle = `{const D={${[...mods].map(([f, s]) => `${JSON.stringify(path.relative(root, f))}:function(module,exports,require,__dirname){${s}\n}`).join(',\n')}};
window.SEED=${JSON.stringify(seed)};const C={};const process={env:{},stdout:{write(){}},stderr:{write(){}},pid:1,on(){},emitWarning(){}};const Buffer={from:(s)=>s};
const R=(n)=>{if(C[n])return C[n].exports;if(!D[n])throw new Error('no module '+n);const m=C[n]={exports:{}};D[n](m,m.exports,R,'/'+n);return m.exports;};
window.MOCK=R(${JSON.stringify(path.relative(root, entry))});}`;
const page = fs.readFileSync(path.join(here, 'page.html'), 'utf8')
  .replace('/*CSS*/', () => fs.readFileSync(path.join(here, 'style.css'), 'utf8'))
  .replace('/*ENGINE*/', () => bundle)
  .replace('/*UI*/', () => ['facts.js', 'ui.js'].map(f => fs.readFileSync(path.join(here, f), 'utf8')).join('\n'));
fs.writeFileSync(process.argv[2], page);
console.log(`${mods.size} modules, ${(page.length / 1024).toFixed(0)} KB`);
