// node build-line-steps.mjs <repo directory> <line-steps.cjs output>   writes deck-line-steps.html
import fs from 'node:fs'; import path from 'node:path';
const repo = path.resolve(process.argv[2]), here = import.meta.dirname, { paint } = await import(`${repo}/crc-desktop/app/public/js/panels/ship/deck/deck-paint-nimitz.js`), K = 10, cm = (v) => +(v * K).toFixed(1), o = fs.readFileSync(`${repo}/crc-sync/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${o.slice(o.indexOf('Object.freeze({'), o.indexOf('});') + 2)}`)(), style = fs.readFileSync(`${here}/end.html`, 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
const all = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')); fs.writeFileSync(`${here}/deck-line-steps.html`, fs.readFileSync(`${here}/line-steps.html`, 'utf8').replace('/*STYLE*/', () => style).replace('/*DATA*/null', () => JSON.stringify({ half, all })).replace('<!--PAINT-->', () => String(paint(cm, cm, K)))); console.log(all.length);

