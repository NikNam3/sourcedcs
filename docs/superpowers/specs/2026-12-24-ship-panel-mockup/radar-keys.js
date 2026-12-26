'use strict';
// What both radar screens share: text, the boxes that are pressed, the bars that are pulled, places on the picture.
const RadarKeys = (() => {
  const f = (v) => v.toFixed(1), text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`;
  const press = (id, x, y, w, body, tip) => `<g class="bt" data-b="${id}"><title>${tip}</title><rect x="${x}" y="${y}" width="${w}" height="18"/>${body}</g>`;
  const slide = (id, y, v, tip, x = 8) => text(x, y, id, 'k') + `<g class="bt" data-b="${id}"><title>${tip}</title><rect x="${x + 44}" y="${y - 10}" width="66" height="12"/><path class="lv" d="M${x + 46} ${y - 4}h${f(v * 0.62)}"/></g>`;
  const place = (el, e, W) => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * W]; }, next = (l, v) => l[(l.indexOf(v) + 1) % l.length];
  /** Bearing of a way east and north, 0 to 360. */
  const brg = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  return { f, text, press, slide, place, next, brg };
})();
