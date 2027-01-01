// showextra.dll: two things the trial DLL does not have. say/hush: the ship's own loudspeaker message (as ../ground-trial/native/sdcs_move.c).
// arg: one moving part of an aircraft's model (MovingObject::setDrawArgumentValue). Both by DCS's public names only.
#include <windows.h>
#include <string.h>
typedef struct lua_State lua_State;
typedef int (*Fn)(lua_State *);
static struct { double (*tonumber)(lua_State *, int); const char *(*tolstring)(lua_State *, int, size_t *); void (*pushstring)(lua_State *, const char *); void (*createtable)(lua_State *, int, int); void (*setfield)(lua_State *, int, const char *); void (*pushcclosure)(lua_State *, Fn, int); } L;
static int answer(lua_State *s, const char *t) { L.pushstring(s, t); return 1; }
static int safe(const void *p, void *to, int n) { SIZE_T got = 0; return p && ReadProcessMemory(GetCurrentProcess(), p, to, n, &got) && got == (SIZE_T)n; }
static void *object(unsigned id) { // the MovingObject of a DCS object id
  HMODULE wg = GetModuleHandleA("WorldGeneral.dll"), eo = GetModuleHandleA("edObjects.dll"); if (!wg || !eo) return 0;
  void ***manager = (void *)GetProcAddress(eo, "?instance@RegisterManager@@2PEAV1@EA"); void **base = (void *)GetProcAddress(wg, "??_7MovingObject@@6BviObject@@@");
  void *cast = (void *)GetProcAddress(wg, "?cast_MovingObject@MovingObject@@UEAAPEAV1@XZ"); if (!manager || !*manager || !base || !cast) return 0;
  int slot = -1; for (int i = 0; i < 220 && slot < 0; i++) if (base[i] == cast) slot = i; if (slot < 0) return 0;
  void *r = ((void *(*)(void *, unsigned))(*(void ***)*manager)[2])(*manager, id); return r ? ((void *(*)(void *))(*(void ***)r)[slot])(r) : 0;
}
static char *speaker(unsigned id) { char *p = object(id), *q = 0; void *t = 0, *ship = (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), "??_7woShip@@6BviObject@@@"); return p && ship && safe(p, &t, 8) && t == ship && safe(p + 0x1cf0, &q, 8) && q ? p : 0; }
static int l_say(lua_State *s) { // ship, name of a sound
  void (*f)(void *, const void *) = (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), "?startShipMessageSound@woShip@@QEAAXAEBV?$basic_string@D@ed@@@Z");
  char *p = speaker((unsigned)L.tonumber(s, 1)); size_t n = 0; const char *t = L.tolstring(s, 2, &n); if (!p || !f || !t || !n || n > 250) return answer(s, "no");
  static char keep[256]; struct { union { char in[16]; char *out; } u; unsigned long long len, cap; } m = { 0 }; memcpy(keep, t, n + 1); m.len = n; if (n < 16) { memcpy(m.u.in, keep, n + 1); m.cap = 15; } else { m.u.out = keep; m.cap = 255; }
  f(p, &m); return answer(s, "said");
}
static int l_hush(lua_State *s) { char *p = speaker((unsigned)L.tonumber(s, 1)); void (*f)(void *) = (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), "?stopShipMessageSound@woShip@@QEAAXXZ"); if (!p || !f) return answer(s, "no"); f(p); return answer(s, "hushed"); }
static int l_arg(lua_State *s) { // id, argument number, value
  void *o = object((unsigned)L.tonumber(s, 1)), *f = (void *)GetProcAddress(GetModuleHandleA("WorldGeneral.dll"), "?setDrawArgumentValue@MovingObject@@UEAAXHM@Z"), **base = (void *)GetProcAddress(GetModuleHandleA("WorldGeneral.dll"), "??_7MovingObject@@6BviObject@@@");
  int n = (int)L.tonumber(s, 2), slot = -1; for (int i = 0; base && f && i < 220 && slot < 0; i++) if (base[i] == f) slot = i; if (!o || slot < 0 || n < 0 || n > 1500) return answer(s, "no");
  ((void (*)(void *, int, float))(*(void ***)o)[slot])(o, n, (float)L.tonumber(s, 3)); return answer(s, "set");
}
__declspec(dllexport) int luaopen_showextra(lua_State *s) {
  HMODULE m = GetModuleHandleA("lua.dll"); if (!m) return 0;
  static const char *names[] = { "lua_tonumber", "lua_tolstring", "lua_pushstring", "lua_createtable", "lua_setfield", "lua_pushcclosure" }; void **to = (void **)&L;
  for (int i = 0; i < 6; i++) if (!(to[i] = (void *)GetProcAddress(m, names[i]))) return 0;
  static const struct { const char *n; Fn f; } all[] = { { "say", l_say }, { "hush", l_hush }, { "arg", l_arg } };
  L.createtable(s, 0, 3); for (int i = 0; i < 3; i++) { L.pushcclosure(s, all[i].f, 0); L.setfield(s, -2, all[i].n); } return 1;
}
