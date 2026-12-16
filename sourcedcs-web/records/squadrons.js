'use strict';
/* The squadrons: {id, designator, name, airframe, tags, shortDesc, fullDesc, image}. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('squadrons.json', []);
const NOT_FOUND = refused(404, 'Squadron not found');
const CHANGEABLE = ['designator', 'name', 'airframe', 'tags', 'shortDesc', 'fullDesc', 'image'];

async function list() {
  return ok(file.get());
}

async function get(id) {
  return ok(file.get().find(s => s.id === id) ?? null);
}

async function create(squadron) {
  const squadrons = file.get();
  if (squadrons.some(s => s.id === squadron.id)) return refused(409, 'Squadron ID already exists');
  return file.put([...squadrons, squadron]) || done(squadron);
}

/* Changes the fields the patch has; any other key of it is ignored. */
async function update(id, patch) {
  const squadrons = file.get();
  const current = squadrons.find(s => s.id === id);
  if (!current) return NOT_FOUND;
  const squadron = { ...current };
  for (const key of CHANGEABLE) {
    if (patch[key] !== undefined) squadron[key] = patch[key];
  }
  return file.put(squadrons.map(s => (s === current ? squadron : s))) || done(squadron);
}

async function remove(id) {
  const squadrons = file.get();
  if (!squadrons.some(s => s.id === id)) return NOT_FOUND;
  return file.put(squadrons.filter(s => s.id !== id)) || done({ id });
}

module.exports = { list, get, create, update, remove };
