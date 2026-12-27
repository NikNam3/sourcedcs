/* The colours of the panels are the theme's (css/theme.css): two or three values per theme, the rest mixed from them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC = path.join(import.meta.dirname, '../app/public');
const CSS = path.join(PUBLIC, 'css');
const noComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
const files = fs.readdirSync(CSS).filter(f => f.endsWith('.css'));
const read = (f) => noComments(fs.readFileSync(path.join(CSS, f), 'utf8'));
const theme = read('theme.css');

/** A ship's displays copy real ones, their colours too, in every theme (the human, 2026-12-25; crc-sync docs/adr/0226). Their variables are their file's own. */
const isCopy = (f) => f.startsWith('ship-');
const named = (text) => [...text.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]);

test('every variable a stylesheet or the page reads is the theme\'s', () => {
  const has = new Set(named(theme));
  const missing = [...files.map(f => [f, read(f)]), ['index.html', fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')]]
    .flatMap(([f, text]) => [...text.matchAll(/var\((--[a-z0-9-]+)/g)].filter(m => !has.has(m[1]) && !(isCopy(f) && named(text).includes(m[1]))).map(m => `${f}: ${m[1]}`));
  assert.deepEqual(missing, []);
});

/** What stands on a map or the PAR's scope, whose ground is its own, and a popup's shadow. */
const OWN_GROUND = { 'layout.css': 2, 'maps.css': 2, 'overlays.css': 2, 'par-panel.css': 1, 'scope-lists.css': 1, 'strips-panel.css': 1 };

test('no stylesheet but the theme writes a grey', () => {
  const channels = (hex) => { const h = hex.length < 6 ? [...hex.slice(0, 3)].map(c => c + c).join('') : hex; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
  const grey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) <= 28;
  const found = {};
  for (const f of files.filter(name => name !== 'theme.css' && !isCopy(name))) {
    const n = [...read(f).matchAll(/#([0-9a-fA-F]{3,8})\b/g)].filter(m => grey(channels(m[1]))).length;
    if (n) found[f] = n;
  }
  assert.deepEqual(found, OWN_GROUND);
});

test('a theme is no more than its ground, its two text colours and how strong the mixes are', () => {
  for (const selector of ['body', 'body.black-white', 'body.black-white.light', '#sign-on']) {
    const rule = theme.match(new RegExp(`(?:^|\\})\\s*${selector.replaceAll('.', '\\.')}(?:, [^{,]+)? \\{([^}]*)\\}`))[1];
    const names = [...rule.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]);
    assert.deepEqual(names.filter(n => !['--bg', '--text', '--text-hi', '--raised', '--dim'].includes(n)), [], selector);
  }
});
