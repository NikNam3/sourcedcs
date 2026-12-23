'use strict';

// The sign-on map's own pictures: the hatching of what somebody else holds, and the airport marks. Drawn, not loaded.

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

export function addMapImages(map) {
  map.addImage('held', hatching(), { pixelRatio: 2 });
  map.addImage('airport', square('#000', '#bbb'), { pixelRatio: 2 });
  map.addImage('airport-mine', square('#fff', '#fff'), { pixelRatio: 2 });
}
