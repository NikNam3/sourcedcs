'use strict';

// The typed words of due regard (facts/due-regard.js; JO 7110.65 1-2-1): DUE, X DUE.

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('dueRegard', { '^DUE$': single('declare'), '^X DUE$': single('resume') });
