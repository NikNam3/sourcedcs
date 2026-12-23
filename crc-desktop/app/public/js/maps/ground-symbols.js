'use strict';

// The Ground map's pictures (docs/adr/0201), made at the first use: the aircraft from above, a dot for one whose heading is not known yet
// because it has not moved, and the coloured ground a label stands on.

const SIZE = 26, RATIO = 4; // drawn large: it grows with the zoom

/** `ground/aircraft/#fff249` */
export const groundSymbol = (shape, colour) => `ground/${shape}/${colour}`;
export const groundBox = (colour) => `ground/box/${colour}`;

const OUTLINE = [[0, -11], [1.6, -7], [1.8, -2.5], [10, 3], [10, 5], [1.8, 3], [1.4, 7.5], [4.5, 10], [4.5, 11.2], [0, 10.2]];

const DRAW = {
  aircraft(ctx) {
    ctx.beginPath();
    for (const [x, y] of OUTLINE) ctx.lineTo(x, y);
    for (const [x, y] of [...OUTLINE].reverse()) ctx.lineTo(-x, y);
    ctx.fill();
  },
  still(ctx) { ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, 2 * Math.PI); ctx.fill(); },
};

function canvasOf(size, colour) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = colour;
  return ctx;
}

export function serveGroundSymbols(map) {
  map.on('styleimagemissing', ({ id }) => {
    const [set, shape, colour] = id.split('/');
    if (set !== 'ground' || map.hasImage(id)) return;
    if (shape === 'box') {
      const ctx = canvasOf(8, colour); ctx.fillRect(0, 0, 8, 8);
      map.addImage(id, ctx.getImageData(0, 0, 8, 8), { stretchX: [[2, 6]], stretchY: [[2, 6]], content: [0, 0, 8, 8] });
      return;
    }
    if (!DRAW[shape]) return;
    const px = SIZE * RATIO, ctx = canvasOf(px, colour);
    ctx.scale(RATIO, RATIO); ctx.translate(SIZE / 2, SIZE / 2);
    DRAW[shape](ctx);
    map.addImage(id, ctx.getImageData(0, 0, px, px), { pixelRatio: RATIO });
  });
}
