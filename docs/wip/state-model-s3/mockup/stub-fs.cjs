const files = new Map(typeof window === 'undefined' ? [] : window.SEED);
const enoent = (f) => Object.assign(new Error(`ENOENT ${f}`), { code: 'ENOENT' });
module.exports = {
  constants: {}, existsSync: (f) => files.has(f), mkdirSync() {}, rmSync: (f) => files.delete(f), unlinkSync: (f) => files.delete(f),
  readFileSync(f) { if (!files.has(f)) throw enoent(f); return files.get(f); },
  writeFileSync: (f, s) => files.set(f, String(s)), appendFileSync: (f, s) => files.set(f, (files.get(f) ?? '') + s),
  renameSync(a, b) { files.set(b, files.get(a)); files.delete(a); }, readdirSync: () => [], statSync(f) { throw enoent(f); },
  openSync(f) { throw enoent(f); }, closeSync() {}, copyFileSync() {}, fstatSync: () => ({ size: 0 }), readSync: () => 0,
};
