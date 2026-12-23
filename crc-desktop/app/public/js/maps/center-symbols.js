'use strict';

// The Center map's targets as icons (EuroScope's): a diamond for a flight, a slash for a code nobody has a flight for, a plus for a primary
// return. One image per shape and colour, made at the first use.

const SIZE = 13, RATIO = 2, LINE = 1.2;

const SHAPES = {
  flight: [[6.5, 1.5], [11.5, 6.5], [6.5, 11.5], [1.5, 6.5], [6.5, 1.5]],
  code: [[2.5, 11.5], [10.5, 1.5]],
  primary: [[2.5, 6.5], [10.5, 6.5], null, [6.5, 2.5], [6.5, 10.5]],
};

/** The icon's name, `center/flight/#5fe3f2`. */
export const centerSymbol = (shape, colour) => `center/${shape}/${colour}`;

function draw(shape, colour) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE * RATIO;
  const ctx = canvas.getContext('2d');
  ctx.scale(RATIO, RATIO);
  ctx.strokeStyle = colour; ctx.lineWidth = LINE;
  ctx.beginPath();
  let pen = false;
  for (const p of SHAPES[shape]) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(...p); else ctx.moveTo(...p); pen = true; }
  ctx.stroke();
  return ctx.getImageData(0, 0, SIZE * RATIO, SIZE * RATIO);
}

/** The ground an opened label stands on, stretched to its text. */
export const LABEL_BOX = 'center/box';
function addLabelBox(map) {
  const size = 8, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#4a5560'; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#14191d'; ctx.fillRect(1, 1, size - 2, size - 2);
  map.addImage(LABEL_BOX, ctx.getImageData(0, 0, size, size), { stretchX: [[2, 6]], stretchY: [[2, 6]], content: [1, 1, 7, 7] });
}

export function serveCenterSymbols(map) {
  addLabelBox(map);
  map.on('styleimagemissing', ({ id }) => {
    const [set, shape, colour] = id.split('/');
    if (set === 'center' && SHAPES[shape] && !map.hasImage(id)) map.addImage(id, draw(shape, colour), { pixelRatio: RATIO });
  });
}
