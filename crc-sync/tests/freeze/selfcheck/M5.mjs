// freeze:selfcheck mutation M5. A lane that moves the code this targets retargets THIS file only (file/find/replace),
// then re-proves it with `npm run freeze:selfcheck M5`.
// Caught by the hub-peer-marsa-order trace: one Mutation yields a peer delta and a MARSA delta (R0 step 1).
export default {
  id: "M5",
  what: "frame order: the skeleton sends the peer delta before the primary delta",
  file: "src/efsp/wire/slots.js",
  find: "const SLOT_ORDER = ['primary', 'peer', 'marsa', 'carrier', 'correlation'];",
  replace: "const SLOT_ORDER = ['peer', 'primary', 'marsa', 'carrier', 'correlation'];",
  detect: ["freeze-hub"],
};
