'use strict';

// The vfrService fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4): FF (flight following), ended by X FF (radar service
// terminated, 5-1-9 a; radarId's terminate is X RC or an effect), and ROS (remain outside and stand by, local), taken back by
// X ROS. The permission to enter Class B is ENT (airspace-entry.js); Class C and D need none but the call (CI).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('vfrService', {
  '^FF$': single('provide', { service: 'FLIGHT_FOLLOWING' }),
  '^X FF$': single('terminate'),
  '^ROS$': single('remainOutside'),
  '^X ROS$': single('mayEnter'),
});
