// The big net (kinds.mjs) as improve.mjs wants it, to fill it jet by jet with real moves: who is not in the plan yet is not there.
//   bigOf(K) -> { K, lifts, start(k), only(k), count, called: [name] }
export function bigOf(K, sorted = (jets) => jets) {
  const { M, s0, kindOf, names } = K, lifts = [...new Set(kindOf.values())].filter(i => names[i].startsWith('lift ')), isLift = new Set(lifts), lie = s0.tok.map(([p]) => p), isJet = (p) => kindOf.has(p) && !isLift.has(kindOf.get(p)), jets = sorted(lie.filter(isJet), (p) => names[kindOf.get(p)]), rest = lie.filter(p => !isJet(p)), deck = (on) => M.first([...rest, ...on].map(p => [M.places[p], 0]));
  return { K, lifts, start: (k) => deck(jets.slice(0, k)), only: (k) => deck([jets[k - 1]]), count: jets.length, called: jets.map(p => names[kindOf.get(p)]) };
}
