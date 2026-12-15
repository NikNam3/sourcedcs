'use strict';
/* The gallery's pictures in their order: {src, alt, caption}. An uploaded
   picture's file is the route's. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

/* Default gallery (used while nothing is stored) */
const DEFAULT_GALLERY = [
  { src: 'gallery/shot-01.svg', alt: 'Formation Flight — Dawn Patrol over Caucasus', caption: 'FORMATION FLIGHT · CAUCASUS THEATRE · DAWN PATROL' },
  { src: 'gallery/shot-02.svg', alt: 'Night Operations — Overwatch over the Gulf',   caption: 'NIGHT OPERATIONS · PERSIAN GULF · OVERWATCH' },
  { src: 'gallery/shot-03.svg', alt: 'Dusk Intercept — Afterburner Run',              caption: 'DUSK INTERCEPT · COASTAL SWEEP · AFTERBURNER RUN' },
  { src: 'gallery/shot-04.svg', alt: 'CAS Mission — Mountain Valley Run',             caption: 'CAS MISSION · CAUCASUS WINTER · MOUNTAIN VALLEY RUN' },
  { src: 'gallery/shot-05.svg', alt: 'Carrier Approach — Case I Recovery',            caption: 'CARRIER APPROACH · PERSIAN GULF · CASE I RECOVERY' },
  { src: 'gallery/shot-06.svg', alt: 'Precision Strike — GBU-12 Delivery',            caption: 'PRECISION STRIKE · SYRIAN THEATRE · GBU-12 DELIVERY' },
];

const file = openJson('gallery.json', null, {
  upgrade: raw => (Array.isArray(raw) ? raw : DEFAULT_GALLERY),
});

async function list() {
  return ok(file.get());
}

async function replace(items) {
  return file.put(items) || done(items);
}

/* Answers the removed picture. */
async function removeAt(index) {
  const items = file.get();
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return refused(400, 'Invalid index');
  return file.put(items.filter((_item, i) => i !== index)) || done(items[index]);
}

module.exports = { list, replace, removeAt };
