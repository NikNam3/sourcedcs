// The tracker for a feed's tests (src/flight-runtime/tracker/index.js; docs/adr/0213). With no `radar` no radar is asked, so every
// strip follows its aircraft.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTracker } = require('../../src/flight-runtime/tracker/index.js');
const { noRadars } = require('../../src/flight-runtime/tracker/returns.js');
const { loadTrackerSettings } = require('../../src/flight-runtime/tracker/settings.js');

export const trackerOf = (trackView, now, { radar = noRadars(now), whoseRadars = () => [] } = {}) =>
  createTracker({ radar, whoseRadars, trackView, settings: loadTrackerSettings() });
