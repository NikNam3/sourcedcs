# Center overflights: step 2 (DCS aircraft) and step 4 (pilot voices), built in parallel

**Yes, both can run at the same time.** Agent 1 (built the flights) does step 2, agent 2 (built the SRS connections) does step 4, each on its own branch from `traffic`. The two only meet in the settings file, the docs and one wiring line. I test and review at the end of each.

## Step 2: real aircraft inside the DCS map

**Idea:** the flight keeps its one track (`sim:<id>`) for its whole life. Inside the map, DCS only supplies the position. So strips, codes, radar and the automatic Center notice nothing.

1. **Trial first, on the live server, with nobody on (me, with your OK each time).** One A320 through `Eval` on the neutral side, removed afterwards. Checks: stable at cruise speed, turns and climbs when told, flies a hold, AI air defence ignores it. With you: what a player without CAM sees. If this fails, we stop and change the design.
2. **`traffic/dcs-lua.js`**: the Lua for spawn, new route, and finding our aircraft again. Pure text, no calls.
3. **`traffic/dcs-aircraft.js`**: sends that Lua, removes aircraft, and takes in DCS's reports of our groups (known by group name). Those reports go to the fleet, never into the track store as a second target.
4. **`traffic/map-edge.js`**: inside or outside, from the SOT's `terrainExtent`. In at 5 NM inside the edge, out at the edge. No extent known: the flight stays simulated.
5. **`fleet.js`**: each aircraft is flown by crc-sync or by DCS, never both. DCS gets a new route only when the strip's path changes. A failed spawn stays simulated and is tried again.
6. **Types and paint:** only types that exist in DCS (CAM's airliners, C-17, KC-135, C-130), so the strip matches what a player sees. Airline paint where CAM has it.
7. **Edge cases:** shot down (target goes, strip stays), DCS or crc-sync restart, mission change, no leftover aircraft.
8. **Tests:** one track across both edges, along the edge, failed spawn, shot down, restart mid-swap; the fake DCS learns to spawn. Then an evening on the live server with 2 flights, then 6.

## Step 4: pilot voices

**Idea:** a new hub, `crc-sync/src/voices/`, reads what is typed on strips and speaks on the radio. It never writes to a strip, and only speaks where a human works the Position.

1. **Samples first (me):** a few Piper voices saying real calls, for you to pick from. I also check the licence of Piper and of each voice, and its memory use on our server.
2. **`phrases.js`**: strip change to FAA wording: check-in and readback, several instructions in one call. Pure. An instruction without a phrase is logged, never made up.
3. **`calls.js`**: when to speak: a few seconds after typing, one queue per frequency, waits for a gap. Before speaking it compares with the strip again; outdated or undone calls are dropped.
4. **`piper` container**: text in, SRS-ready audio out. Internal network only, with a memory limit. If it is down, flights stay silent and the log says so.
5. **`transmit.js`**: sends through our own SRS connections, reusing the relay's client and pool. Civil on VHF, military on UHF; if only one band exists, that one.
6. **Voice per flight:** picked from the flight's id, so it stays the same after a restart.
7. **The relay** must still link a pilot's call to linked frequencies, once, with no loop. This gets its own test.
8. **Center VHF frequencies** go into the SOT before going live; you enter them or give me the list.
9. **Tests:** every phrase, band, queue, gap, undo before speaking, sign-off mid-call, Piper down. Then a listening test on the real SRS server, together with the still open check of the second connection.

## Does this duplicate anything? (searched in the code)

- **Flying:** reuses `cleared-path.js` for what the strip says; `fly.js` stays for outside the map. No second reader of strips.
- **DCS calls:** reuse `grpc-client.js`'s `evalLua`. Its spawn call has no fields for aeroplanes, so the Lua is needed.
- **Who works a Position:** reuses `who-works.js`. **Radio:** reuses `relay-srs-client.js` and `connection-pool.js`.
- **ATIS stays separate:** it loops one text through DCS's own speech, which is also where the radio connection leak seems to come from. It could move to Piper later, which should end that leak.

## Order and what I need from you

- Both start with their trial (step 2.1, step 4.1). Building starts after you have seen the results.
- Nothing goes live or gets pushed without your OK. The traffic still ships at 0 flights.
- **Please decide:** may I run the A320 trial whenever nobody is on the DCS server, or only when you are there? My pick: with you there, because you can look at it from a cockpit without CAM.
