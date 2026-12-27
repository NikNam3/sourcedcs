'use strict';

// The sign-on map's own pictures: the hatching of what somebody else holds, the airport and the ship marks. Drawn, not loaded.

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function hatching(size = 16) {
  const [c, g] = canvas(size);
  g.fillStyle = '#0f0f0f';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = '#3a3a3a';
  g.lineWidth = 2.5;
  for (const d of [-size, 0, size]) { g.beginPath(); g.moveTo(d, size); g.lineTo(d + size, 0); g.stroke(); }
  return g.getImageData(0, 0, size, size);
}

function square(fill, stroke, size = 20) {
  const [c, g] = canvas(size);
  g.fillStyle = fill;
  g.strokeStyle = stroke;
  g.lineWidth = 3;
  g.fillRect(2, 2, size - 4, size - 4);
  g.strokeRect(2, 2, size - 4, size - 4);
  return g.getImageData(0, 0, size, size);
}

/** A hull from above, the bow up. */
function hull(fill, stroke, size = 28) {
  const [c, g] = canvas(size);
  g.fillStyle = fill;
  g.strokeStyle = stroke;
  g.lineWidth = 3;
  const [mid, half] = [size / 2, size / 4];
  g.beginPath();
  g.moveTo(mid, 2);
  g.lineTo(mid + half, size / 3);
  g.lineTo(mid + half, size - 3);
  g.lineTo(mid - half, size - 3);
  g.lineTo(mid - half, size / 3);
  g.closePath();
  g.fill();
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

export function addMapImages(map) {
  map.addImage('held', hatching(), { pixelRatio: 2 });
  map.addImage('airport', square('#000', '#bbb'), { pixelRatio: 2 });
  map.addImage('airport-mine', square('#fff', '#fff'), { pixelRatio: 2 });
  map.addImage('ship', hull('#000', '#bbb'), { pixelRatio: 2 });
  map.addImage('ship-mine', hull('#fff', '#fff'), { pixelRatio: 2 });
}
