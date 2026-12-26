'use strict';
// Coast and areas for both radars, once: from the map's outlines, in NM as the ship's own place. `land` is drawn, `shore` are the rings a radar meets.
const SeaMap = (() => {
  let shore = [];
  const land = (() => {
    const box = new DOMParser().parseFromString(MAP, 'text/html'), u = 220 / 60, at = ([x, y]) => [x / u - (SHIP.MID[1] - 31.2) * 60 * SHIP.K, (37.2 - SHIP.MID[0]) * 60 - y / u];
    const shapes = (c) => [...new Set([...box.querySelectorAll(`path.${c}`)].map(p => p.getAttribute('d')))].flatMap(d => d.split('M').slice(1).map(q => q.replace('Z', '').split('L').map(v => v.trim().split(' ').map(Number))));
    const near = (p) => p[0] > -250 && p[0] < 1300 && p[1] > -250 && p[1] < 1350, count = new Map(), id = (a, b) => [a.join(), b.join()].sort().join('|'), rings = shapes('l'); shore = rings.filter(r => r.some(near)).map(r => [...r, r[0]].map(at));
    for (const r of rings) for (let i = 1; i < r.length; i++) count.set(id(r[i - 1], r[i]), (count.get(id(r[i - 1], r[i])) ?? 0) + 1);
    let coast = ''; for (const r of rings) { let on = false; for (let i = 1; i < r.length; i++) { if (count.get(id(r[i - 1], r[i])) > 1 || !near(r[i])) { on = false; continue; } const f = (p) => at(p).map((v, k) => (k ? -v : v).toFixed(2)).join(' '); coast += on ? `L${f(r[i])}` : `M${f(r[i - 1])}L${f(r[i])}`; on = true; } }
    const areas = [...shapes('b'), ...shapes('a').slice(-1)].map(r => 'M' + r.map(p => at(p).map((v, k) => (k ? -v : v).toFixed(2)).join(' ')).join('L') + 'Z').join('');
    return `<path class="co" d="${coast}"/><path class="ar" d="${areas}"/>`;
  })();
  /** The outlines of one kind of `MAP`, as drawn: `l` land, `a` other airspace, `n` Nicosia's sectors, `b` FACSFAC. */
  const outlines = (c) => [...new Set([...new DOMParser().parseFromString(MAP, 'text/html').querySelectorAll(`path.${c}`)].map(p => p.getAttribute('d')))];
  return { land, shore, outlines };
})();
