// The things on deck that are no aircraft and nobody: tow bars, the rack, fuel hoses, weapons, chocks. What is where comes from the rules' own facts; this only says how it lies.
const rad = (h) => h * Math.PI / 180, ahead = (p, h, m, side = 0) => ({ f: p.f + m * Math.cos(rad(h)) - side * Math.sin(rad(h)), r: p.r + m * Math.sin(rad(h)) + side * Math.cos(rad(h)) });
const WHEEL_M = 5.5, BAR_M = 3.6, FUEL_AT = [-1, 1.4];

/** The point of the deck's edge nearest to it: there the fuel comes up. */
function edgeOf(hull, p) {
  let best = null;
  hull.forEach(([f, r], i) => {
    const [f2, r2] = hull[(i + 1) % hull.length], long = (f2 - f) ** 2 + (r2 - r) ** 2, t = long ? Math.max(0, Math.min(1, ((p.f - f) * (f2 - f) + (p.r - r) * (r2 - r)) / long)) : 0, q = { f: f + t * (f2 - f), r: r + t * (r2 - r) }, m = Math.hypot(q.f - p.f, q.r - p.r);
    if (!best || m < best.m) best = { ...q, m };
  });
  return best;
}

/** `list` the crew as the picture has it, `jets` with their place `p`. */
export function gearOf({ plan, crew, teams, list, jets, isOff }) {
  const at = Object.fromEntries(list.map(m => [m.id, m])), jet = Object.fromEntries(jets.filter(j => j.p).map(j => [j.side, j])), jobs = crew.jobs, bars = [], hoses = [], weapons = [];
  for (const [id, t] of Object.entries(crew.tools)) {
    const job = t.job ? jobs[t.job] : null, j = job && jet[job.about], m = at[id];
    if (t.what === 'TRACTOR' && t.state && m) { const isOn = j && teams.jobs[job.about]?.isOnBar; bars.push({ from: m.p, to: isOn ? ahead(j.p, j.p.h, WHEEL_M) : ahead(m.p, m.h + 180, 2.1 + BAR_M), type: t.state, isOn: Boolean(isOn) }); }
    if (t.what === 'HOSE' && j && t.state !== 'STOWED') { const man = at[job.posts.hose], end = t.state === 'CONNECTED' ? ahead(j.p, j.p.h, ...FUEL_AT) : man?.p; if (end) hoses.push({ from: edgeOf(plan.hull, j.p), to: end, isOn: t.state === 'CONNECTED' }); }
    if (t.what === 'CART' && m) weapons.push({ p: m.p, h: m.h, isFull: !(job && job.at?.at(-1)?.step === 'home') });
  }
  return { bars, hoses, weapons, rack: plan.teams.rack, chocks: jets.filter(j => j.p && j.state === 'STANDING' && !isOff(j.side)).map(j => ahead(j.p, j.p.h, WHEEL_M)) };
}
