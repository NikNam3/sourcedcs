// freeze:selfcheck mutation M10. A lane that moves the code this targets retargets THIS file only (file/find/replace),
// then re-proves it with `npm run freeze:selfcheck M10`.
export default {
  id: "M10",
  what: "a rule dropped from the per-Facility rules (facility-rules.js): liveStripsForFlightData",
  file: "src/efsp/facility-rules.js",
  find: "    liveStripsForFlightData: (flightDataId, excludeStripId) => {",
  replace: "    _notWired_liveStripsForFlightData: (flightDataId, excludeStripId) => {",
  detect: ["freeze-guards"],
};
