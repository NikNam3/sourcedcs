'use strict';

// The typed words of the formations BRIDGE keeps, on the ship (facts/place/own-formations.js): SAVE NIGHT · X SAVE NIGHT.

const { grammarOf } = require('./words.js');
const { named } = require('./ship-order.js');

module.exports = grammarOf('ownFormations', { '^SAVE$': named('save', 'name', 'name'), '^X SAVE$': named('drop', 'name', 'name') });
