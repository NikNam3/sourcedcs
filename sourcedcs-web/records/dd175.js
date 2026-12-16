'use strict';
/* The filed DD Form 175 flight plans. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('flight-plans.json', []);
const NOT_FOUND = refused(404, 'Flight plan not found');

async function list() {
  return ok(file.get());
}

async function forPilot(sub) {
  return ok(file.get().filter(p => p.submittedBy && p.submittedBy.sub === sub));
}

async function get(id) {
  return ok(file.get().find(p => p.id === id) ?? null);
}

/* `fields`: the form's, with `submittedBy`. */
async function create(fields) {
  const plan = {
    ...fields,
    id: file.nextId(),
    submittedAt: new Date().toISOString(),
    baseOps: { approvalSignature: '', actualDepartureTime: '', crewListAttached: false, approvedAt: null },
    status: 'submitted',
  };
  return file.put([...file.get(), plan]) || done(plan);
}

/* A signature approves the plan. */
async function setBaseOps(id, { approvalSignature, actualDepartureTime, crewListAttached }) {
  const plans = file.get();
  const current = plans.find(p => p.id === id);
  if (!current) return NOT_FOUND;
  const plan = {
    ...current,
    baseOps: { approvalSignature, actualDepartureTime, crewListAttached, approvedAt: new Date().toISOString() },
    status: approvalSignature ? 'approved' : current.status,
  };
  return file.put(plans.map(p => (p === current ? plan : p))) || done(plan);
}

async function remove(id) {
  const plans = file.get();
  if (!plans.some(p => p.id === id)) return NOT_FOUND;
  return file.put(plans.filter(p => p.id !== id)) || done({ id });
}

module.exports = { list, forPilot, get, create, setBaseOps, remove };
