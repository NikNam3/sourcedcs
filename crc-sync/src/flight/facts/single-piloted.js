'use strict';

// Which military aircraft 4-7-4 is about: "military single-piloted turbojet aircraft". These, by ICAO designator, are flown by a
// crew or are no turbojets: transports, tankers, bombers, early warning, helicopters. A type not here, or none, counts as single-piloted.

const NOT_SINGLE_PILOTED_JETS = new Set([
  'C130', 'C30J', 'C17', 'C5M', 'A400', 'C160', 'T160', 'IL76', 'AN26', 'AN30', 'C2', 'K35R', 'DC10', 'B762',
  'B1', 'B52', 'TU95', 'TU22', 'E2', 'E3TF', 'E3CF', 'A50', 'S3',
  'H47', 'H53', 'H53S', 'H60', 'H64', 'MI8', 'MI24', 'MI26', 'MI28', 'KA50', 'KA27', 'UH1', 'GAZL', 'OH58', 'B06',
]);

const isSinglePilotedJet = (type) => !NOT_SINGLE_PILOTED_JETS.has(type);

module.exports = { isSinglePilotedJet };
