'use strict';
/* The squadron's events: an admin's own and the ones synced from Discord. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('events.json', []);
const NOT_FOUND = refused(404, 'Event not found');

async function list() {
  return ok(file.get());
}

async function create(fields) {
  const event = { id: file.nextId(), ...fields };
  return file.put([...file.get(), event]) || done(event);
}

async function update(id, patch) {
  const events = file.get();
  const current = events.find(e => e.id === id);
  if (!current) return NOT_FOUND;
  const event = { ...current, ...patch, id };
  return file.put(events.map(e => (e === current ? event : e))) || done(event);
}

async function remove(id) {
  const events = file.get();
  if (!events.some(e => e.id === id)) return NOT_FOUND;
  return file.put(events.filter(e => e.id !== id)) || done({ id });
}

/* Brings the list in line with Discord's scheduled events: [{discordEventId,
   name, status, date, map, description}], a fact Discord does not give null.
   A known event changes only when its name or status did. */
async function sync(discordEvents) {
  const events = [...file.get()];
  let created = 0, updated = 0;
  for (const de of discordEvents) {
    const idx = events.findIndex(e => e.discordEventId === de.discordEventId);
    if (idx === -1) {
      events.push(fromDiscord(de));
      created++;
    } else if (events[idx].status !== de.status || events[idx].name !== de.name) {
      const existing = events[idx];
      events[idx] = {
        ...existing,
        name: de.name || existing.name,
        status: de.status,
        date: de.date || existing.date,
        description: de.description || existing.description,
      };
      updated++;
    }
  }
  if (!created && !updated) return done({ created, updated });
  return file.put(events) || done({ created, updated });
}

function fromDiscord(de) {
  return {
    id: file.nextId(),
    discordEventId: de.discordEventId,
    name: String(de.name || 'Discord Event').trim(),
    type: 'campaign',
    status: de.status,
    date: de.date || new Date().toISOString(),
    map: de.map || '',
    airframes: [],
    description: String(de.description || '').trim(),
    slots: 0,
    filledSlots: 0,
  };
}

module.exports = { list, create, update, remove, sync };
