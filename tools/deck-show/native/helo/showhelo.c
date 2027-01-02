// showhelo.dll: helo.c as a Lua module. luaopen_showhelo
#include "aircraft.h"
#include "helo.h"
#include <windows.h>

typedef struct lua_State lua_State;
typedef int (*Function)(lua_State *);
static struct {
  double (*tonumber)(lua_State *, int);
  void (*pushnumber)(lua_State *, double);
  void (*pushboolean)(lua_State *, int);
  void (*pushstring)(lua_State *, const char *);
  void (*createtable)(lua_State *, int, int);
  void (*setfield)(lua_State *, int, const char *);
  int (*gettop)(lua_State *);
  void (*pushcclosure)(lua_State *, Function, int);
} lua;
static const char *luaNames[] = { "lua_tonumber", "lua_pushnumber", "lua_pushboolean", "lua_pushstring", "lua_createtable", "lua_setfield", "lua_gettop", "lua_pushcclosure" };

static unsigned idOf(lua_State *s) { return (unsigned)lua.tonumber(s, 1); }
static int answer(lua_State *s, const char *why) { lua.pushboolean(s, !why); if (!why) return 1; lua.pushstring(s, why); return 2; } // true, or false and why
static void three(lua_State *s, int from, double v[3]) { for (int i = 0; i < 3; i++) v[i] = lua.tonumber(s, from + i); }

static int l_open(lua_State *s) { lua.pushnumber(s, aircraftOpen()); lua.pushnumber(s, heloOpen()); return 2; } // 0, 0 when both found their way
static int l_pose(lua_State *s) { Pose p; if (!aircraftPose(idOf(s), &p)) return 0; lua.pushnumber(s, p.x); lua.pushnumber(s, p.y); lua.pushnumber(s, p.z); lua.pushnumber(s, p.headingRad); return 4; }
static int l_probe(lua_State *s) { lua.pushstring(s, heloProbe(idOf(s))); return 1; }
static int l_watch(lua_State *s) { lua.pushstring(s, heloWatch(idOf(s), lua.tonumber(s, 2))); return 1; } // id, metres or nothing
static int l_choose(lua_State *s) { int n = lua.gettop(s) - 1, w[4]; for (int i = 0; i < n && i < 4; i++) w[i] = (int)lua.tonumber(s, 2 + i); lua.pushboolean(s, heloChoose(idOf(s), w, n)); return 1; } // id, number, ...
static int l_nudge(lua_State *s) { double by[3]; three(s, 2, by); return answer(s, heloNudge(idOf(s), by)); } // id, dx, dy, dz
static int l_pace(lua_State *s) { double v[3]; three(s, 2, v); return answer(s, heloPace(idOf(s), v)); } // id, vx, vy, vz
static int l_freeze(lua_State *s) { return answer(s, heloFreeze(idOf(s), (int)lua.tonumber(s, 2))); } // id, 1 or 0
static int l_put(lua_State *s) { double by[3], v[3]; three(s, 2, by); three(s, 5, v); return answer(s, heloPut(idOf(s), by, v)); } // id, dx, dy, dz, vx, vy, vz
static int l_state(lua_State *s) { double o[7]; if (!heloState(idOf(s), o)) return 0; for (int i = 0; i < 7; i++) lua.pushnumber(s, o[i]); return 7; }

__declspec(dllexport) int luaopen_showhelo(lua_State *s) {
  static const struct { const char *name; Function f; } functions[] = { { "open", l_open }, { "pose", l_pose }, { "probe", l_probe }, { "watch", l_watch }, { "choose", l_choose },
    { "nudge", l_nudge }, { "pace", l_pace }, { "freeze", l_freeze }, { "put", l_put }, { "state", l_state } };
  HMODULE dll = GetModuleHandleA("lua.dll");
  void **slots = (void **)&lua;
  for (size_t i = 0; i < sizeof luaNames / sizeof *luaNames; i++) if (!dll || !(slots[i] = (void *)GetProcAddress(dll, luaNames[i]))) return 0;
  lua.createtable(s, 0, 10);
  for (size_t i = 0; i < sizeof functions / sizeof *functions; i++) { lua.pushcclosure(s, functions[i].f, 0); lua.setfield(s, -2, functions[i].name); }
  return 1;
}
