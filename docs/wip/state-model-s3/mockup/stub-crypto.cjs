const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
module.exports = { randomUUID: () => hex(16), randomBytes: (n) => ({ toString: () => hex(n) }), randomInt: (a, b) => (b === undefined ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * (b - a))),
  createHash: () => ({ update() { return this; }, digest: () => hex(8) }) };
