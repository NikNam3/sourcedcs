import { test } from 'node:test';
import assert from 'node:assert/strict';

/* A duplicate beacon (STATE-MODEL-PLAN-S4-ALERTS Task 10; STARS "DB", TC-17-61): a discrete code two or more tracks of the
 * picture report. Shared codes (1200, 4000, xx00, ...; us-special-codes.js isSharedCode) are many aircraft's by design. */

const { duplicateCodes } = await import('../src/surveillance/duplicate-beacon.js');
const { presentTrack } = await import('../src/surveillance/presentation.js');

test('a discrete code reported twice is a duplicate; shared codes and a lone code are not', () => {
  const dup = duplicateCodes([
    { transponder: { code: '4521' } }, { transponder: { code: '4521' } }, { transponder: { code: '4522' } },
    { transponder: { code: '1200' } }, { transponder: { code: '1200' } }, { transponder: { code: '4000' } },
    { transponder: { code: '4000' } }, { transponder: null }, { transponder: { code: null } },
  ]);
  assert.deepEqual([...dup], ['4521']);
});

const APP = { caps: { height: false, ssr: true, mode4: false }, sweepMs: 3000, at: 1000 };
const PSR_ONLY = { caps: { height: false, ssr: false, mode4: false }, sweepMs: 3000, at: 1000 };
const track = { id: 7, category: 1, coalition: 2, lat: 37, lon: 35.5, alt: 3000, course: 0, heading: 0, groundSpeed: 150 };
const ctx = (radars, duplicates) => ({ at: 1000, radars, dl: null, who: { correlation: 'NONE' }, mode4: false, iffOverride: null,
  transponder: { code: '4521', ident: false, emergency: null }, env: { weather: {}, transitionAltFt: 18000 }, missionData: null, duplicates });

test('presentTrack marks ssr.duplicate only where the session sees the code', () => {
  assert.equal(presentTrack(track, ctx([APP], new Set(['4521']))).ssr.duplicate, true);
  assert.equal('duplicate' in presentTrack(track, ctx([APP], new Set())).ssr, false, 'no key when not a duplicate');
  assert.equal(presentTrack(track, ctx([PSR_ONLY], new Set(['4521']))).ssr, null, 'no SSR: no code, no mark');
});
