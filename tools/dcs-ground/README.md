# tools/dcs-ground

Moves AI aircraft on the ground in DCS along ways crc-sync gives (`docs/adr/0221`). Runs inside DCS, on the machine the server runs on. Without it crc-sync works as before: DCS taxis its aircraft as
it likes, and there are no simulated departures.

| File | What it does |
| --- | --- |
| `SourceGround.lua` | The DCS hook: takes crc-sync's questions (described in its head) |
| `movement.lua` | One aircraft: its way, where it stops, what DCS's tower is told. Pure |
| `deck.lua` | One cold jet or display object on a ship's deck, moved in the ship's own frame (`docs/adr/0229`). Pure |
| `final.lua` | One aircraft's last mile to a ship's wires: held on the line DCS's pilot misses by a few metres (`docs/adr/0225`). Pure |
| `pace.lua` | How fast it may taxi at each place of its way. Pure |
| `way.lua` | Turns a way into the curve DCS drives along. Pure |
| `native/` | `source_ground.dll`: reads and writes the aircraft's own taxi route, where an object on a deck stands, which spot a ship keeps for an aircraft, what her tower has written down for it and when its approach to her begins. Decides nothing |
| `install.ps1` | Copies it all into a DCS profile |

**Build** (the DLL is not in git): `cd native; nix develop path:. -c sh build.sh`. **Test**: `nix develop path:native -c lua tests/test.lua`.

**Install or update**: stop DCS, copy this folder to the machine and run `powershell -ExecutionPolicy Bypass -File install.ps1`. Another profile than the server's: `-DcsProfile DCS.name`. DCS-gRPC needs `evalEnabled = true`, as for the rest of the
traffic. **Remove**: `install.ps1 -Remove`.

**After a DCS update** it looks for its way about DCS before it does anything. Where something it knows by name or can check is not as it was it says so in `dcs.log` and to crc-sync, and moves nobody.
It cannot see every change: after an update watch one aircraft taxi before players rely on it.
