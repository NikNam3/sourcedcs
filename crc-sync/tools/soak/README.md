# The soak

Runs the real crc-sync for hours with traffic and controllers, and looks for what a short test cannot see: memory that grows, a
file that grows, a ticker that slows down, a client that shows something old, a strip on the wrong aircraft.

```bash
cd crc-sync
npm run soak                                  # four hours of server time in fast motion
npm run soak -- --minutes 120 --seed 7        # shorter, other dice; --flights 30 for more traffic
npm run soak -- --realtime                    # four real hours
npm run soak:selfcheck                        # puts in a fault per detector and expects it to be caught
```

Exit 0 passed, 1 failed, 2 the soak itself broke. The report is `out/<run>/report.json`. In GitHub: Actions, "crc-sync soak (manual)".
It needs no DCS, SRS, SOT or network, and writes only to a temporary directory and `out/`.

**What runs.** `createApp` itself with its own timers, hub, flight wire and files (`world.mjs`). The SOT, DCS and SRS are fakes. The
Centers are the tests' invented ones with simulated overflights; Incirlik is the shipped file. `sorties.mjs` flies the squadron:
callsigns come back, DCS units never do. `crew.mjs` is five controllers on the real wire: they type words `flight-suggest` offers,
answer requests, undo, lose their connection and lose frames. Each has crc-desktop's own flight store (`client.mjs`).

**What is judged** (`verdict.mjs`, `LIMITS`):

| Line | Fails when |
|---|---|
| clients in step | a client shows something else than a new snapshot would, 15 s after it could know |
| right aircraft | a strip is bound to another aircraft, or not bound 5 s after its code is squawked |
| restart | after a stop and a start on the same files the flight world differs |
| no errors | crc-sync logged an error |
| memory | the heap, after a collection, grows more than 2 MB an hour |
| world file | `flight-world.json` grows more than 100 KB an hour |
| speed | a ticker needs 1.5 times the processor time per strip, and 1 ms more, at the end as at the start |

The last three need two hours or more: the first hour fills the server up and is not judged. `flight-history.jsonl` and
`flight-ended.jsonl` grow for as long as the mission runs, by design; the report has their sizes.

**Not in it:** voices and SRS audio, the terrain cache, changes to airspace, filed plans, the ATIS broadcast, a mission change, crc-desktop's drawing.

A run is not the same to the last keystroke for one seed: ids of connections and the server's own ticks are its own.
