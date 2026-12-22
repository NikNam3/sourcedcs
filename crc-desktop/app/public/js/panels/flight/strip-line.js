'use strict';

// The one line the strip panel speaks on (STATE-MODEL-PLAN-S3 Task 8): why an entry was not taken, or a sign-on notice.
// A leaf but for the bus: whoever has something to say says it here, the panel draws it.

import { markEfspChanged } from '../efsp/efsp-change-bus.js';

let _text = '';

export function sayOnStripLine(text) {
  if (text === _text) return;
  _text = text;
  markEfspChanged('stripLine');
}

export const stripLine = () => _text;
