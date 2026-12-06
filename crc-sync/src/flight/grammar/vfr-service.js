'use strict';

// The vfrService fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4): FF (flight following), CLC / CLB (Class C / B
// service, local), RST (radar service terminated, 5-1-9 a: this fact's; radarId's terminate is RTERM or an effect) and
// ROS (remain outside and stand by, local).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('vfrService', {
  '^FF$': single('provide', { service: 'FLIGHT_FOLLOWING' }),
  '^CLC$': single('provide', { service: 'CLASS_C' }),
  '^CLB$': single('provide', { service: 'CLASS_B' }),
  '^RST$': single('terminate'),
  '^ROS$': single('remainOutside'),
});
