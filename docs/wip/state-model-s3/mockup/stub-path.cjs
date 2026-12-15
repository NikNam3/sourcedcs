const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return '/' + out.join('/'); };
const join = (...a) => norm(a.filter(Boolean).join('/'));
module.exports = { join, resolve: join, dirname: (p) => norm(p + '/..'), basename: (p) => p.split('/').pop(), relative: (a, b) => b, sep: '/', isAbsolute: (p) => p.startsWith('/') };
