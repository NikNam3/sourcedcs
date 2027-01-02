// The big net (kinds.mjs) as improve.mjs wants it, to fill it jet by jet with real moves: who is not in the plan yet is not there, and no ride waits for it.
//   bigOf(K, slots) -> { K, lifts, start(k), only(k), count, called: [name] }     slots: program.mjs, or none
export function bigOf(K, slots = [], sorted = (jets) => jets) {
  const { M, s0, kindOf, names } = K, lifts = [...new Set(kindOf.values())].filter(i => names[i].startsWith('lift ')), isLift = new Set(lifts), lie = s0.tok.map(([p]) => p), isJet = (p) => kindOf.has(p) && !isLift.has(kindOf.get(p)), name = (p) => names[kindOf.get(p)], jets = sorted(lie.filter(isJet), name), rest = lie.filter(p => !isJet(p)), own = new Set(slots.map(s => s.who));
  const isLow = (p) => M.chosen.some(c => c.t.key.startsWith(`IN ${name(p)} `)) && !own.has(name(p)), low = new Set(jets.filter(isLow));
  const deck = (on) => { let n = on.filter(p => low.has(p)).length; const here = new Set(on.map(name)), off = slots.filter(s => (s.who === 'low' ? n-- <= 0 : !here.has(s.who))).flatMap(s => s.due), its = rest.map(p => M.places[p]); for (const q of off) { const i = its.indexOf(q); its[i] = q.replace('due', 'did'); } return M.first([...its, ...on.map(p => M.places[p])].map(k => [k, 0])); };
  return { K, lifts, start: (k) => deck(jets.slice(0, k)), only: (k) => deck([jets[k - 1]]), count: jets.length, called: jets.map(name) };
}
