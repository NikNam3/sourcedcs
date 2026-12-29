// source_ground.dll: what tools/dcs-ground/SourceGround.lua asks of DCS (aircraft.c, tower.c, deck.c), as a Lua module. It decides nothing. Functions
// answer nothing (nil) where there is no such aircraft, or where DCS keeps something else than expected.
#include "aircraft.h"
#include "tower.h"
#include "deck.h"
#include <windows.h>
#include <stddef.h>

typedef struct lua_State lua_State;
typedef int (*Function)(lua_State *);
#define MOST_POINTS 2000

// DCS's own Lua, by name: nothing to link against
static struct {
  double (*tonumber)(lua_State *, int);
  void (*pushnumber)(lua_State *, double);
  void (*pushboolean)(lua_State *, int);
  void (*createtable)(lua_State *, int, int);
  void (*setfield)(lua_State *, int, const char *);
  void (*rawseti)(lua_State *, int, int);
  void (*rawgeti)(lua_State *, int, int);
  size_t (*objlen)(lua_State *, int);
  void (*settop)(lua_State *, int);
  void (*pushcclosure)(lua_State *, Function, int);
} lua;
static const char *luaNames[] = { "lua_tonumber", "lua_pushnumber", "lua_pushboolean", "lua_createtable", "lua_setfield", "lua_rawseti", "lua_rawgeti", "lua_objlen", "lua_settop",
  "lua_pushcclosure" };

static unsigned idOf(lua_State *s) { return (unsigned)lua.tonumber(s, 1); }
static int number(lua_State *s, double v) { lua.pushnumber(s, v); return 1; }
static int yesNo(lua_State *s, int v) { lua.pushboolean(s, v); return 1; }

static int l_open(lua_State *s) { return number(s, aircraftOpen()); }
static int l_pose(lua_State *s) { // x, y, z, heading in radians from grid north
  Pose p;
  if (!aircraftPose(idOf(s), &p)) return 0;
  lua.pushnumber(s, p.x); lua.pushnumber(s, p.y); lua.pushnumber(s, p.z); lua.pushnumber(s, p.headingRad);
  return 4;
}
static int l_aim(lua_State *s) { Place p; if (!aircraftAim(idOf(s), &p)) return 0; lua.pushnumber(s, p.x); lua.pushnumber(s, p.z); return 2; }
static int l_setAim(lua_State *s) { return yesNo(s, aircraftSetAim(idOf(s), lua.tonumber(s, 2), lua.tonumber(s, 3))); }
static int l_setPace(lua_State *s) { return yesNo(s, aircraftSetPace(idOf(s), lua.tonumber(s, 2), lua.tonumber(s, 3))); }
static int l_wanted(lua_State *s) { float v; if (!aircraftWanted(idOf(s), &v)) return 0; lua.pushnumber(s, v); return 1; }
static int l_setWanted(lua_State *s) { return yesNo(s, aircraftSetWanted(idOf(s), lua.tonumber(s, 2))); }
static double route[3 * MOST_POINTS];
static int l_route(lua_State *s) { // { x1, y1, z1, x2, ... }
  int n = aircraftRoute(idOf(s), route, MOST_POINTS);
  if (!n) return 0;
  lua.createtable(s, 3 * n, 0);
  for (int i = 0; i < 3 * n; i++) { lua.pushnumber(s, route[i]); lua.rawseti(s, -2, i + 1); }
  return 1;
}
static int l_setRoute(lua_State *s) { // the same table
  int n = (int)lua.objlen(s, 2);
  if (n > 3 * MOST_POINTS || n % 3) return yesNo(s, 0);
  for (int i = 0; i < n; i++) { lua.rawgeti(s, 2, i + 1); route[i] = lua.tonumber(s, -1); lua.settop(s, 2); }
  return yesNo(s, aircraftSetRoute(idOf(s), route, n / 3));
}
static int l_nudge(lua_State *s) { double by[3] = { lua.tonumber(s, 2), lua.tonumber(s, 3), lua.tonumber(s, 4) }; return yesNo(s, aircraftNudge(idOf(s), by)); } // id, x, y, z in metres
static int l_status(lua_State *s) { int v = towerStatus(idOf(s)); return v < 0 ? 0 : number(s, v); }
static int l_setStatus(lua_State *s) { return yesNo(s, towerSetStatus(idOf(s), (int)lua.tonumber(s, 2))); }
static int l_mayLand(lua_State *s) { int v = towerMayLand(idOf(s)); return v < 0 ? 0 : yesNo(s, v); }
static int l_deckPlace(lua_State *s) { // metres ahead and right, degrees from the bow, metres up
  DeckPlace p;
  if (!deckPlace(idOf(s), &p)) return 0;
  lua.pushnumber(s, p.f); lua.pushnumber(s, p.r); lua.pushnumber(s, p.headingDeg); lua.pushnumber(s, p.up);
  return 4;
}
static int l_setDeckPlace(lua_State *s) { return yesNo(s, deckSetPlace(idOf(s), lua.tonumber(s, 2), lua.tonumber(s, 5), lua.tonumber(s, 3), lua.tonumber(s, 4))); } // id, ahead, right, degrees, up or nothing
static int l_leaveSpot(lua_State *s) { return yesNo(s, deckLeaveSpot(idOf(s), (unsigned)lua.tonumber(s, 2))); } // a ship's id, an aircraft's
static int l_deckStatus(lua_State *s) { int v = deckStatus(idOf(s), (unsigned)lua.tonumber(s, 2)); return v < 0 ? 0 : number(s, v); } // the same two
static int l_setDeckStatus(lua_State *s) { return yesNo(s, deckSetStatus(idOf(s), (unsigned)lua.tonumber(s, 2), (int)lua.tonumber(s, 3))); }
static int l_deckCase(lua_State *s) { int v = deckCase(idOf(s)); return v ? number(s, v) : 0; } // a ship's id
static int l_setDeckApproach(lua_State *s) { // the same two, minute of the mission's local day, thousands of feet, miles astern
  return yesNo(s, deckSetApproach(idOf(s), (unsigned)lua.tonumber(s, 2), (int)lua.tonumber(s, 3), lua.tonumber(s, 4), lua.tonumber(s, 5)));
}

__declspec(dllexport) int luaopen_source_ground(lua_State *s) {
  static const struct { const char *name; Function f; } functions[] = {
    { "open", l_open }, { "pose", l_pose }, { "aim", l_aim }, { "setAim", l_setAim }, { "setPace", l_setPace }, { "wanted", l_wanted }, { "setWanted", l_setWanted }, { "route", l_route },
    { "setRoute", l_setRoute }, { "nudge", l_nudge }, { "status", l_status }, { "setStatus", l_setStatus }, { "mayLand", l_mayLand },
    { "deckPlace", l_deckPlace }, { "setDeckPlace", l_setDeckPlace }, { "leaveSpot", l_leaveSpot },
    { "deckStatus", l_deckStatus }, { "setDeckStatus", l_setDeckStatus }, { "setDeckApproach", l_setDeckApproach }, { "deckCase", l_deckCase } };
  HMODULE dll = GetModuleHandleA("lua.dll");
  void **slots = (void **)&lua;
  for (size_t i = 0; i < sizeof luaNames / sizeof *luaNames; i++) if (!dll || !(slots[i] = (void *)GetProcAddress(dll, luaNames[i]))) return 0;
  lua.createtable(s, 0, (int)(sizeof functions / sizeof *functions));
  for (size_t i = 0; i < sizeof functions / sizeof *functions; i++) { lua.pushcclosure(s, functions[i].f, 0); lua.setfield(s, -2, functions[i].name); }
  return 1;
}
