# Where DCS puts a static linked to a ground unit (read from the files, 2027-01-01)

Nothing was run against the server or mission; only files were read and copied. DLLs: link date 2026-12-18, the same hashes as
`ground-trial/dll` (Transport 87d8b256, edObjects bfc24f6e, WorldGeneral e942d10f). Addresses are for those files.
Tools: `dis.py <dll> <out>` (annotated listing), `vt.py <dll> '.?AVclass@@'` (vtable).

**Limit.** The code that reads the static's table and works out its height is most likely in `DCS_server.exe` (it imports the `LandObjectInitData` constructors
and `lDynObjectManager`; not seen directly). That file, `Scripting.dll`, `WorldGeneral.dll` and `Flight.dll` are protected by ED and were not unpacked.
`edObjects.dll`, `Terrain.dll` and `Transport.dll` are readable. So: P = proven from code, M = fits the measurements, G = guess.

## 1. Height
- P `viObjectManager_Implement::getHeightWithObjects(x, z, mask, normal*, skip, id*)` (edObjects 18000e040 / 18000e160 -> 18000e290):
  takes the terrain point under x,z; moves it down by a second number of the terrain answer (read as the water depth, so the SEA BED; that meaning is inferred); casts a ray from 10,000 m above that
  point down to it; the HIGHEST object hit wins; no hit = the terrain or sea-bed height. No start height near the unit, no model box.
- P Ground units use it at creation: `woMovingVehicle::initPosition` (Transport 180134e60), mask 0x1040067. If the object hit is of
  kind 0x80 (`woShip`), the unit becomes her child and gets ship coordinates. So a unit made where something tall stands goes on top of it.
- M/G The static loader uses the same function or one like it, with a filter that does not count ships. Fits: the soldier's or truck's
  top (1.3 to 2.4 m); the jet's back; sea bed beside a jet on deck; 1.30 m under the hull; and the show's T04 note, "created on top
  of the mission's objects near the island and floats 10 m up": other STATICS count.
- G Hence the 7.38 m beside the island: probably a mission static there, not the ship's shape. Not checked.

## 2. Why -1200 m with offsets
- P "No object under the point" gives the sea bed in that function. M -1177 to -1200 m is the sea bed: no garbage, no missing field.
  5 m from the soldier there is nothing of him below, and the ship does not count.
- M The earlier "18 m aft" fits too: 1200 m straight down in the frame of a parent pitched 0.86 degrees moves the foot 18 m.
- G Without linkOffset, x/y taken as local numbers ask for the height at a wrong place: again terrain or sea bed.

## 3. A field for the height
- P The Mission Editor writes only `offsets = {x, y, angle}` (`me_mission.lua` 4503-4515), plus `linkOffset` on the group and `linkUnit`
  on the point. No vertical field in any Lua file searched. `alt`, `offsets.z`, `offsets.alt` were tried on 2026-12-29: no effect.
- A field known only to the protected loader cannot be excluded, but nothing points to one.

## 4. Where it is kept
- P `lLandObject` (the static), floats: pose in the PARENT's frame +0x158 (axes +0x158/+0x168/+0x178), place +0x188 forward,
  **+0x18c up**, +0x190 right. Parent pointer +0xe0. World pose cached at +0x198 (place +0x1c8), worked out again from parent x local
  (`WorldSpaceWithParents_GetPosition`, `OnParentChangePos`). `SetPos` (vtable +0x148) writes the local pose and refreshes.
- P +0x1e8 points to `StaticObjectData`, whose first 0x40 bytes are a copy of the local pose (up at +0x34), made by `setStaticData`.
- P `lLandObject` is not an `IwNetObject` and has no periodic send, unlike ships, cars and people.
- G So a server write to +0x18c moves it on the server only; connected clients would not learn it. A later joiner may get the copy in
  +0x1e8, if the sender reads that one.
- P `setStaticData` on the server calls `lDynObjectManager` slot +0x28 when byte +0x116 of the data is set. What that slot does (send
  again?) is in the protected exe.

## 5. The way this opens: a scaffold
Put a tall static on the unit first, then the load on the same unit (offset 0), then remove the scaffold. The load's local height is
fixed at creation, so it should stay up. Several low statics may stack, which would make the height selectable.
Open: whether linked statics count in the ray; whether clients take the server's pose or work it out again (then the scaffold must
live until all have the load, and a later joiner would see the load low).

## 6. Cheapest test (mission environment, soldier in the sea, no deck needed)
See `scaffold-test.lua`. Yes if `load2` is higher than `load1` by about a crate and `after` equals `load2`.
Then ask a connected player whether the upper crate floats, and one who joins afterwards.
