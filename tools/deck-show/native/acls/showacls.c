// A trial DLL beside the hook's own: reads what a ship's tower in DCS holds (Case, marshal list, one client), and changes one value at a time.
#include <stdint.h>
#include "deck.c"
#include "aircraft.h"
#include <stdio.h>
const float *lastPosition4(void *o); int aircraftSetVelocity(unsigned id, double x, double y, double z);
#include <stdarg.h>
#include <stddef.h>
typedef struct lua_State lua_State;
typedef int (*Function)(lua_State *);
static struct { double (*tonumber)(lua_State *, int); void (*pushstring)(lua_State *, const char *); void (*createtable)(lua_State *, int, int); void (*setfield)(lua_State *, int, const char *); void (*pushcclosure)(lua_State *, Function, int); } lua;
static const char *luaNames[] = { "lua_tonumber", "lua_pushstring", "lua_createtable", "lua_setfield", "lua_pushcclosure" };
static char out[60000]; static size_t at;
static void say(const char *f, ...) { va_list a; va_start(a, f); int n = vsnprintf(out + at, sizeof out - at, f, a); va_end(a); if (n > 0 && at + n < sizeof out) at += n; }
static int done(lua_State *s) { lua.pushstring(s, out); return 1; }
static void *fn(const char *n) { HMODULE f = GetModuleHandleA("Flight.dll"); return f ? (void *)GetProcAddress(f, n) : 0; }
static unsigned U(lua_State *s, int i) { return (unsigned)(long long)lua.tonumber(s, i); }
static void words(const char *from, int bytes) { // offset:value for all but zeros, whole numbers and floats told apart by size
  for (int o = 0; o < bytes; o += 4) { union { int i; unsigned u; float f; } v; if (!readAt(from + o, &v, 4)) { say(" %x:?", o); return; } if (!v.u) continue;
    if (v.i > -100000 && v.i < 100000) say(" %x:%d", o, v.i); else if (fabsf(v.f) > 1e-4f && fabsf(v.f) < 1e8f) say(" %x:%.6gf", o, v.f); else say(" %x:#%x", o, v.u); }
}
static Clients *marshal(char *t) { Clients *(*m)(void *) = fn("?getMarshalClients@woATC@@QEBAPEBV?$map@HUMarshalStackClient@LSO@@U?$less@H@std@@V?$allocator@U?$pair@$$CBHUMarshalStackClient@LSO@@@std@@@ed@@@std@@XZ"); return m ? m(t) : 0; }
static int l_ship(lua_State *s) { // ship: the Case and the marshal list
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); if (!t) { say("no tower"); return done(s); }
  int (*c)(void *) = fn("?getRecoveryCASE@woATC@@QEAA?AW4RecoveryCASE@@XZ"); if (c) say("case %d", c(t));
  char (*b)(void *); if ((b = fn("?canStartLanding@woATC@@QEBA_NXZ"))) say(" mayLand %d", b(t)); if ((b = fn("?canStartTakeoff@woATC@@QEBA_NXZ"))) say(" mayTakeOff %d", b(t));
  if ((b = fn("?getFoulDeck@woATC@@QEBA_NXZ"))) say(" foul %d", b(t)); if ((b = fn("?getLSOManualControlOverride@woATC@@QEAA_NXZ"))) say(" manual %d", b(t));
  float (*d)(void *) = fn("?getMaxMarshalStackDist@woATC@@QEAAMXZ"); if (d) say(" maxDist %.0f", d(t));
  double (*dt)(void *) = fn("?getTime_Dest@woATC@@QEBANXZ"); if (dt) say(" timeDest %.1f", dt(t));
  Clients *p = marshal(t), m; if (!p || !readAt(p, &m, sizeof m)) { say("\nno marshal list"); return done(s); }
  say("\nmarshal %d", (int)m.count); if (!m.count || m.count > MOST_CLIENTS) return done(s);
  int k = 0; for (Node *n = m.head->left; n != m.head && k++ < 40; n = next(n)) { say("\n key %d:", (int)n->id); words((char *)&n->id, 0x70); }
  return done(s);
}
static int l_client(lua_State *s) { // ship, id
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); Node *e = t ? entryAt(t, U(s, 2)) : 0; if (!e) { say("no client"); return done(s); }
  words((char *)&e->id, 0x180);
  char (*p)(void *, unsigned, int *, float *, float *) = fn("?marshalStackClientParams@woATC@@QEAA_NIAEAHAEAM1@Z"); int a = 0; float f = 0, g = 0;
  if (p) say(" | params %d %d %.1f %.1f", p(t, U(s, 2), &a, &f, &g), a, f, g);
  return done(s);
}
static int l_poke(lua_State *s) { // ship, which (0 marshal key, 1 client id), key or id, offset, value, isFloat
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)), *base = 0; unsigned key = U(s, 3); int o = (int)U(s, 4); if (!t || o < 0 || o > 0x180 || (o & 3)) { say("no"); return done(s); }
  if (U(s, 2)) { Node *e = entryAt(t, key); base = e ? (char *)&e->id : 0; }
  else { Clients *p = marshal(t), m; if (p && readAt(p, &m, sizeof m) && m.count && m.count < MOST_CLIENTS) for (Node *n = m.head->left; n != m.head; n = next(n)) if (n->id == key) base = (char *)&n->id; }
  if (!base) { say("not there"); return done(s); }
  union { int i; float f; } v; if (lua.tonumber(s, 6) != 0) v.f = (float)lua.tonumber(s, 5); else v.i = (int)lua.tonumber(s, 5);
  *(int *)(base + o) = v.i; say("set"); return done(s);
}
static int l_catapult(lua_State *s) { // ship, id [, number]
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); int (*g)(void *, unsigned) = fn("?getCarrierRunwayStartNum@woATC@@QEAAHI@Z"); void (*set)(void *, unsigned, int) = fn("?setRunwayNumberToClient@woATC@@QEAAXIH@Z");
  if (!t || !g || !entryAt(t, U(s, 2))) { say("no"); return done(s); } say("%d", g(t, U(s, 2))); if (lua.tonumber(s, 3) > 0 && set) { set(t, U(s, 2), (int)lua.tonumber(s, 3) - 1); say(" -> %d", g(t, U(s, 2))); } return done(s);
}
static int l_message(lua_State *s) { // ship, id, ATCMessage
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); void (*m)(void *, unsigned, int) = fn("?onMessage@woATC@@QEAAXIW4ATCMessage@@@Z"); if (!t || !m || !entryAt(t, U(s, 2))) { say("no"); return done(s); }
  int was = statusOf(entryAt(t, U(s, 2))); m(t, U(s, 2), (int)U(s, 3)); say("%d -> %d", was, statusOf(entryAt(t, U(s, 2)))); return done(s);
}
static int l_manual(lua_State *s) { at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); void (*m)(void *, char) = fn("?setLSOManualControlOverride@woATC@@QEAAX_N@Z"); if (!t || !m) { say("no"); return done(s); } m(t, lua.tonumber(s, 2) != 0); say("set"); return done(s); }
// --- which stored value goes with the Case: the tower's own data and what it points to, before and after the weather changes
#define SELF 0x3000
#define PART 0x800
static char self0[SELF]; static char part0[SELF / 8][PART]; static size_t selfN, partN[SELF / 8];
static size_t some(const char *from, char *to, size_t most) { size_t n = 0; while (n < most && readAt(from + n, to + n, 0x80)) n += 0x80; return n; }
static int caseNow(char *t) { int (*c)(void *) = fn("?getRecoveryCASE@woATC@@QEAA?AW4RecoveryCASE@@XZ"); return c ? c(t) : -1; }
static int l_snap(lua_State *s) {
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); if (!t) { say("no tower"); return done(s); }
  selfN = some(t, self0, SELF); int parts = 0;
  for (size_t o = 0; o + 8 <= selfN; o += 8) { char *p = *(char **)(self0 + o); partN[o / 8] = isPointer(p) ? some(p, part0[o / 8], PART) : 0; parts += partN[o / 8] > 0; }
  say("case %d, own bytes %x, parts %d", caseNow(t), (unsigned)selfN, parts); return done(s);
}
static int l_diff(lua_State *s) { // ship, was, is: whole numbers and single bytes that went from was to is
  static char now[SELF], part[PART]; at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); int was = (int)U(s, 2), is = (int)U(s, 3), n = 0; if (!t || !selfN) { say("no"); return done(s); }
  say("case %d:", caseNow(t)); size_t m = some(t, now, SELF);
  for (size_t o = 0; o + 4 <= m && o < selfN; o += 4) if (*(int *)(self0 + o) == was && *(int *)(now + o) == is) say(" own+%x", (unsigned)o);
  for (size_t o = 0; o + 8 <= m && o < selfN; o += 8) { if (!partN[o / 8] || *(char **)(now + o) != *(char **)(self0 + o)) continue; size_t k = some(*(char **)(now + o), part, PART);
    for (size_t i = 0; i + 4 <= k && i < partN[o / 8] && n < 200; i += 4) if (*(int *)(part0[o / 8] + i) == was && *(int *)(part + i) == is) { n++; say(" [%x]+%x", (unsigned)o, (unsigned)i); } }
  return done(s);
}
static int l_put(lua_State *s) { // ship, offset of the pointer or -1, offset, value
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)), *base = t; int p = (int)lua.tonumber(s, 2), o = (int)lua.tonumber(s, 3), v; if (!t || (p >= 0 && (!readAt(t + p, &base, 8) || !isPointer(base))) || !readAt(base + o, &v, 4)) { say("no"); return done(s); }
  *(int *)(base + o) = (int)lua.tonumber(s, 4); say("%d -> %d, case %d", v, *(int *)(base + o), caseNow(t)); return done(s);
}
// --- a jet in the air: what it does now, and the speed (and turning speed) its physics starts the next step from
#define VEL 0x254
#define ANG 0x1e0
static int l_fly(lua_State *s) { // id -> forward xyz, up xyz, place xyz, velocity xyz, turning xyz
  at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); float v[3], w[3]; if (!o || !readAt(o + VEL, v, 12) || !readAt(o + ANG, w, 12)) { say("no"); return done(s); }
  const float *f = lastPosition4(o); say("%.5f %.5f %.5f %.5f %.5f %.5f %.3f %.3f %.3f %.3f %.3f %.3f %.5f %.5f %.5f", f[0], f[1], f[2], f[4], f[5], f[6], f[12], f[13], f[14], v[0], v[1], v[2], w[0], w[1], w[2]); return done(s);
}
static int l_setvel(lua_State *s) { // id, x, y, z in m/s of the world
  at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); double x = lua.tonumber(s, 2), y = lua.tonumber(s, 3), z = lua.tonumber(s, 4);
  if (!o || !(fabs(x) < 200) || !(fabs(y) < 40) || !(fabs(z) < 200)) { say("no"); return done(s); }
  say(aircraftSetVelocity(U(s, 1), x, y, z) ? "set" : "no"); return done(s);
}
static int l_goal(lua_State *s) { // id [, offset, bytes]: what its AI wants, floats
  at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); int from = lua.tonumber(s, 2) > 0 ? (int)lua.tonumber(s, 2) : 0x1fa0, n = lua.tonumber(s, 3) > 0 ? (int)lua.tonumber(s, 3) : 0xe0; if (!o) { say("no"); return done(s); }
  for (int i = 0; i < n; i += 4) { float v; if (!readAt(o + from + i, &v, 4)) break; if (isfinite(v) && fabsf(v) > 1e-5f && fabsf(v) < 1e7f) say(" %x:%.4g", from + i, v); } return done(s);
}
static int l_setf(lua_State *s) { // id, offset 1fa0..2080, float
  at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); int a = (int)lua.tonumber(s, 2); float v, w = (float)lua.tonumber(s, 3); if (!o || a < 0x1fa0 || a > 0x2080 || (a & 3) || !isfinite(w) || !readAt(o + a, &v, 4)) { say("no"); return done(s); }
  *(float *)(o + a) = w; say("%.4g", v); return done(s);
}
// --- where else in a jet's data (and two pointers deep) are three numbers in a row that are these: floats and doubles
static struct { char *p; int size; } seen[60000]; static int seenN;
static void lookIn(char *p, int size, int depth, const char *way, const double *w, double tol, int *hits) {
  static char bufs[3][0x4000]; char *b = bufs[depth]; size_t n = 0; if (seenN >= 60000 || *hits > 120) return;
  for (int i = 0; i < seenN; i++) if (seen[i].p == p) return; seen[seenN].p = p; seen[seenN++].size = size;
  while (n < (size_t)size && readAt(p + n, b + n, 0x40)) n += 0x40;
  for (size_t o = 0; o + 12 <= n; o += 4) { float *f = (float *)(b + o); if (fabs(f[0] - w[0]) < tol && fabs(f[1] - w[1]) < tol && fabs(f[2] - w[2]) < tol) { say(" %s+%xf", way, (unsigned)o); ++*hits; } }
  for (size_t o = 0; o + 24 <= n; o += 8) { double *f = (double *)(b + o); if (fabs(f[0] - w[0]) < tol && fabs(f[1] - w[1]) < tol && fabs(f[2] - w[2]) < tol) { say(" %s+%xd", way, (unsigned)o); ++*hits; } }
  if (depth < 2) for (size_t o = 0; o + 8 <= n; o += 8) { char *q = *(char **)(b + o), name[60]; if (!isPointer(q) || q == p) continue; HMODULE of = 0;
    if (GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, q, &of) && of) continue;
    snprintf(name, sizeof name, "%s>%x", way, (unsigned)o); lookIn(q, depth ? 0x800 : 0x2000, depth + 1, name, w, tol, hits); }
}
static int l_seek(lua_State *s) { // id, 0 its velocity | 1 its place
  at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); if (!o) { say("no"); return done(s); } float v[3]; double w[3]; int hits = 0; seenN = 0;
  if (U(s, 2)) { const float *f = lastPosition4(o); for (int i = 0; i < 3; i++) w[i] = f[12 + i]; } else { readAt(o + VEL, v, 12); for (int i = 0; i < 3; i++) w[i] = v[i]; }
  say("%.3f %.3f %.3f:", w[0], w[1], w[2]); lookIn(o, 0x3000, 0, "", w, U(s, 2) ? 0.6 : 0.02, &hits); say(" | parts %d", seenN); return done(s);
}
static char *flightModel(char *o, char name[64]) { // the jet's flight model, by its class's name
  char *m, *table, *type; unsigned h[4]; HMODULE of = 0; name[0] = 0;
  if (!o || !readAt(o + 0xf00, &m, 8) || !isPointer(m) || !readAt(m, &table, 8) || !readAt(table - 8, &type, 8) || !readAt(type, h, 16) || h[0] != 1) return 0;
  if (!GetModuleHandleExA(6, table, &of) || !readAt((char *)of + h[3] + 16, name, 40)) return 0; name[40] = 0; return m;
}
static int l_fm(lua_State *s) { // id [, offset, count of floats]
  char name[64]; at = 0; out[0] = 0; char *m = flightModel(movingObject(U(s, 1)), name); int o = lua.tonumber(s, 2) > 0 ? (int)lua.tonumber(s, 2) : 0x25c, n = lua.tonumber(s, 3) > 0 ? (int)lua.tonumber(s, 3) : 3; say("%s", name);
  for (int i = 0; m && i < n; i++) { float v; if (!readAt(m + o + 4 * i, &v, 4)) break; if (n <= 3 || (isfinite(v) && fabsf(v) > 1e-5f && fabsf(v) < 1e7f)) say(" %x:%.5g", o + 4 * i, v); } return done(s);
}
static int l_setfm(lua_State *s) { // id, x, y, z
  char name[64]; at = 0; out[0] = 0; char *m = flightModel(movingObject(U(s, 1)), name); double x = lua.tonumber(s, 2), y = lua.tonumber(s, 3), z = lua.tonumber(s, 4); float v[3];
  if (!m || !readAt(m + 0x25c, v, 12) || !(fabs(v[0]) < 400) || !(fabs(x) < 200) || !(fabs(y) < 40) || !(fabs(z) < 200)) { say("no"); return done(s); }
  float *f = (float *)(m + 0x25c); f[0] = (float)x; f[1] = (float)y; f[2] = (float)z; say("set"); return done(s);
}
static int l_shift(lua_State *s) { // id, way, dx, dy, dz: moves it by so much. 1 the model's double, 2 the model's float, 3 both and the unit's own, 4 ForcePosition
  char name[64]; at = 0; out[0] = 0; char *o = movingObject(U(s, 1)), *m = flightModel(o, name); int way = (int)lua.tonumber(s, 2); double by[3] = { lua.tonumber(s, 3), lua.tonumber(s, 4), lua.tonumber(s, 5) }, d[3]; float f[3];
  for (int i = 0; i < 3; i++) if (!(fabs(by[i]) <= 60)) { say("no"); return done(s); }
  const float *p = o ? lastPosition4(o) + 12 : 0; if (!m || !readAt(m + 0x1d0, d, 24) || !readAt(m + 0x1ac, f, 12)) { say("no"); return done(s); }
  say("%.2f %.2f %.2f | %.2f %.2f %.2f | %.2f %.2f %.2f", p[0], p[1], p[2], d[0], d[1], d[2], f[0], f[1], f[2]);
  if (fabs(d[0] - p[0]) > 50 || fabs(f[2] - p[2]) > 50) { say(" not its place"); return done(s); }
  if (way & 1) for (int i = 0; i < 3; i++) ((double *)(m + 0x1d0))[i] += by[i];
  if (way & 2) for (int i = 0; i < 3; i++) ((float *)(m + 0x1ac))[i] += (float)by[i];
  if (way == 4) { float w[16]; memcpy(w, lastPosition4(o), 64); for (int i = 0; i < 3; i++) w[12 + i] += (float)by[i]; void (*force)(void *, const float *) = (void *)GetProcAddress(GetModuleHandleA("WorldGeneral.dll"), "?ForcePosition@MovingObject@@UEAAXAEBV?$wPosition3@M@@@Z"); if (!force) say(" no such"); else force(o, w); }
  return done(s);
}
static int l_addm(lua_State *s) { // id, offset in the flight model, isDouble, add
  char name[64]; at = 0; out[0] = 0; char *m = flightModel(movingObject(U(s, 1)), name); int o = (int)lua.tonumber(s, 2); double by = lua.tonumber(s, 4), d; float f; if (!m || o < 0x100 || o > 0x500 || (o & 3) || !(fabs(by) <= 60)) { say("no"); return done(s); }
  if (lua.tonumber(s, 3) != 0) { if (!readAt(m + o, &d, 8)) return 0; *(double *)(m + o) = d + by; say("%.3f", d); } else { if (!readAt(m + o, &f, 4)) return 0; *(float *)(m + o) = f + (float)by; say("%.3f", f); } return done(s);
}
static int l_near(lua_State *s) { // id, value, tolerance: every float and double in its data and two pointers deep that is near it
  static char *known[4000]; int k = 0; at = 0; out[0] = 0; char *o = movingObject(U(s, 1)); double w = lua.tonumber(s, 2), tol = lua.tonumber(s, 3); if (!o) { say("no"); return done(s); }
  static char b[0x3000], c[0x1000]; size_t n = 0; while (n < sizeof b && readAt(o + n, b + n, 0x40)) n += 0x40;
  for (size_t i = 0; i + 4 <= n; i += 4) if (fabs(*(float *)(b + i) - w) < tol) say(" %x:f", (unsigned)i); for (size_t i = 0; i + 8 <= n; i += 8) if (fabs(*(double *)(b + i) - w) < tol) say(" %x:d", (unsigned)i);
  for (size_t p = 0; p + 8 <= n; p += 8) { char *q = *(char **)(b + p); if (!isPointer(q) || (q >= o && q < o + 0x3000)) continue; int is = 0; for (int j = 0; j < k; j++) is |= known[j] == q; if (is || k > 3990) continue; known[k++] = q;
    size_t m = 0; while (m < sizeof c && readAt(q + m, c + m, 0x40)) m += 0x40; HMODULE of; if (GetModuleHandleExA(6, q, &of)) continue;
    for (size_t i = 0; i + 4 <= m; i += 4) if (fabs(*(float *)(c + i) - w) < tol) say(" %x>%x:f", (unsigned)p, (unsigned)i); for (size_t i = 0; i + 8 <= m; i += 8) if (fabs(*(double *)(c + i) - w) < tol) say(" %x>%x:d", (unsigned)p, (unsigned)i); }
  return done(s);
}
// --- a ship's own functions, by DCS's names. `this` is her: the reads come first and must make sense
static char *shipOf(unsigned id) { void *t; char *o = registeredObject(id); void *want = (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), "??_7woShip@@6BviObject@@@"); return o && want && readAt(o, &t, 8) && t == want ? o : 0; }
static void *sfn(const char *n) { return (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), n); }
static int l_her(lua_State *s) { // id: wires, width, airboss and LSO allowed
  at = 0; out[0] = 0; char *o = shipOf(U(s, 1)); if (!o) { say("no ship"); return done(s); }
  unsigned (*n)(void *) = sfn("?getArrestingGearsCount@woShip@@QEAAIXZ"); float (*w)(void *) = sfn("?width@woShip@@QEBAMXZ"); char (*a)(void *) = sfn("?getAllowAirboss@woShip@@QEBA_NXZ"), (*l)(void *) = sfn("?getAllowLso@woShip@@QEBA_NXZ");
  say("wires %u width %.1f airboss %d lso %d", n ? n(o) : 0, w ? w(o) : 0, a ? a(o) : -1, l ? l(o) : -1); return done(s);
}
static int l_do(lua_State *s) { // id, what, a, b, c, d
  at = 0; out[0] = 0; char *o = shipOf(U(s, 1)); int w = (int)lua.tonumber(s, 2); double a = lua.tonumber(s, 3), b = lua.tonumber(s, 4), c = lua.tonumber(s, 5), d = lua.tonumber(s, 6); if (!o) { say("no ship"); return done(s); }
  static const char *const n[] = { "?setDrawArgumentValue@woShip@@UEAAXHM@Z", "?setElevatorCommand@woShip@@QEAAXHH@Z", "?SetShieldFlag@woShip@@QEAAXH_N@Z", "?SetWheelchocksFlag@woShip@@QEAAXH_N@Z", "?setOLSCutAndWaveOffLights@woShip@@QEAAXMM@Z",
    "?setOLSGlideslopeAngle@woShip@@QEAAXM@Z", "?onAirbossLightsControl@woShip@@QEAAXHHH_N@Z" };
  if (w < 0 || w > 6) { say("no such"); return done(s); } void *f = sfn(n[w]); if (!f) { say("not exported"); return done(s); }
  if (w == 0) ((void (*)(void *, int, float))f)(o, (int)a, (float)b); else if (w == 1) ((void (*)(void *, int, int))f)(o, (int)a, (int)b); else if (w <= 3) ((void (*)(void *, int, char))f)(o, (int)a, b != 0);
  else if (w == 4) ((void (*)(void *, float, float))f)(o, (float)a, (float)b); else if (w == 5) ((void (*)(void *, float))f)(o, (float)a); else ((void (*)(void *, int, int, int, char))f)(o, (int)a, (int)b, (int)c, d != 0);
  say("done"); return done(s);
}
// --- the crew of each of her catapults: found by the table of the part of her that owns them
static char *crewOf(char *o, int i) { void *t = (void *)GetProcAddress(GetModuleHandleA("Transport.dll"), "??_7woShip@@6BwGroundCrewOwner@@@"), *v; char *(*get)(void *, int) = fn("?get_carrier_crew@wGroundCrewOwner@@QEAAPEAVwCarrierCrew@@H@Z");
  if (!o || !t || !get) return 0; for (int a = 0; a < 0x4000; a += 8) { if (!readAt(o + a, &v, 8)) return 0; if (v == t) { char *c = get(o + a, i); void *ct; return c && isPointer(c) && readAt(c, &ct, 8) && ct == fn("??_7wCarrierCrew@@6BwStaticCarrierCrew@@@") ? c : 0; } } return 0; }
static int l_crew(lua_State *s) { // id, catapult 0-3, allowed 1|0, -1 only asks
  at = 0; out[0] = 0; char *o = shipOf(U(s, 1)); int w = (int)lua.tonumber(s, 3); if (!o) { say("no ship"); return done(s); }
  say("table %d get %d ", GetProcAddress(GetModuleHandleA("Transport.dll"), "??_7woShip@@6BwGroundCrewOwner@@@") != 0, fn("?get_carrier_crew@wGroundCrewOwner@@QEAAPEAVwCarrierCrew@@H@Z") != 0);
  char *c = crewOf(o, (int)lua.tonumber(s, 2)); if (!c) { say("no crew"); return done(s); }
  unsigned (*la)(void *) = fn("?get_la_id@wCarrierCrew@@QEAAIXZ"); say("crew, aircraft %u", la ? la(c) : 0); void (*set)(void *, char) = fn("?set_operation_allowed@wCarrierCrew@@QEAAX_N@Z"); if (w >= 0 && set) { set(c, w != 0); say(" set %d", w); } return done(s);
}
// --- an object as one of its classes, by the type information every C++ object carries (data only): 0 if it is not one
static char *asClass(char *o, const char *want) {
  char *t, *col; unsigned c[6], h[4], bases[64], b[6]; char name[64]; if (!o || !readAt(o, &t, 8) || !readAt(t - 8, &col, 8) || !readAt(col, c, 24) || c[0] != 1) return 0; char *dll = col - c[5];
  if (!readAt(dll + c[4], h, 16) || h[2] < 1 || h[2] > 64 || !readAt(dll + h[3], bases, h[2] * 4)) return 0;
  for (unsigned i = 0; i < h[2]; i++) { if (!readAt(dll + bases[i], b, 24) || !readAt(dll + b[0] + 16, name, 40)) return 0; name[40] = 0; if (!strncmp(name, want, 40)) return (int)b[3] == -1 ? o - c[1] + b[2] : 0; } return 0;
}
static int l_what(lua_State *s) { // id: which of the classes
  at = 0; out[0] = 0; char *o = registeredObject(U(s, 1)); static const char *const n[] = { ".?AVlLandObject@@", ".?AVwoCar@@", ".?AVMovingObject@@", ".?AVlHuman@@" }; if (!o) say("none"); for (int i = 0; o && i < 4; i++) say("%s %d  ", n[i] + 4, asClass(o, n[i]) != 0); return done(s);
}
static int l_arg(lua_State *s) { // id, 0 set | 1 play, arg, a, b, c
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVlLandObject@@"); HMODULE e = GetModuleHandleA("edObjects.dll"); if (!o) { say("no land object"); return done(s); } int n = (int)lua.tonumber(s, 3); float a = lua.tonumber(s, 4), b = lua.tonumber(s, 5), c = lua.tonumber(s, 6);
  if (lua.tonumber(s, 2) != 0) { char (*f)(void *, int, float, float, float) = (void *)GetProcAddress(e, "?PlayArg@lLandObject@@QEAA_NHMMM@Z"); say("play %d", f ? f(o, n, a, b, c) : -1); } else { char (*f)(void *, int, float) = (void *)GetProcAddress(e, "?SetDrawArg@lLandObject@@QEAA_NHM@Z"); say("set %d", f ? f(o, n, a) : -1); } return done(s);
}
static int l_push(lua_State *s) { // id: a ground vehicle's place goes out now
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); void (*f)(void *) = sfn("?forcedPositionUpdate@woCar@@QEAAXXZ"); if (!o || !f) { say("no car"); return done(s); } f(o); say("pushed"); return done(s);
}
static int l_car(lua_State *s) { // id, x, y, z in the ship's metres, heading in them, 1 = send it out at once
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"), *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"); double x = lua.tonumber(s, 2), y = lua.tonumber(s, 3), z = lua.tonumber(s, 4), h = lua.tonumber(s, 5);
  void (*force)(void *, const double *) = sfn("?ForcePosition@woCar@@UEAAXAEBV?$wPosition3@N@@@Z"); void (*push)(void *) = sfn("?forcedPositionUpdate@woCar@@QEAAXXZ");
  if (!o || !m || !force || !push || !(fabs(x) < 170) || !(fabs(y) < 40) || !(fabs(z) < 45) || !isfinite(h)) { say("no"); return done(s); }
  double p[16] = { cos(h), 0, sin(h), 0, 0, 1, 0, 0, -sin(h), 0, cos(h), 0, x, y, z, 1 }; force(m, p); if (lua.tonumber(s, 6) != 0) push(o); say("put"); return done(s);
}
static int l_carat(lua_State *s) { at = 0; out[0] = 0; char *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"); if (!m) { say("no"); return done(s); } const float *f = lastPosition4(m); say("%.2f %.2f %.2f %.3f", f[12], f[13], f[14], atan2(f[2], f[0])); return done(s); }
static int l_mode(lua_State *s) { // id: how a vehicle's place is meant, its own place, and its place in the ship's frame. Reads only
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"), *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"); int (*mode)(void *) = sfn("?getPositionUsingMode@woCar@@UEBA?AW4positionUsingMode@@XZ");
  if (!o || !m || !mode) { say("no car"); return done(s); }
  const float *f = lastPosition4(m); say("mode %d place %.2f %.2f %.2f", mode(m), f[12], f[13], f[14]); return done(s);
}
static int l_link(lua_State *s) { // id of a vehicle, id of a ship, the third number: DCS's own link, only between a vehicle and a ship
  at = 0; out[0] = 0; char *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"), *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); const char (*link)(void *, unsigned, unsigned) = sfn("?LinkToTarget@woCar@@UEAA?B_NII@Z");
  if (!o || !m || !link || !shipOf(U(s, 2))) { say("no"); return done(s); } say("linked %d", link(m, U(s, 2), U(s, 3))); return done(s);
}
static int l_carvel(lua_State *s) { // id of a vehicle, x, y, z m/s: its speed by DCS's own setter, and what it says then
  at = 0; out[0] = 0; char *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"), *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); HMODULE w = GetModuleHandleA("WorldGeneral.dll");
  const float *(*set)(void *, const float *) = (void *)GetProcAddress(w, "?VectorVelocity@MovingObject@@UEAAAEBVVec3f@osg@@AEBV23@@Z"), *(*get)(const void *) = (void *)GetProcAddress(w, "?VectorVelocity@MovingObject@@UEBAAEBVVec3f@osg@@XZ");
  float v[4] = { lua.tonumber(s, 2), lua.tonumber(s, 3), lua.tonumber(s, 4), 0 }; if (!o || !m || !set || !get || !(fabsf(v[0]) < 20) || !(fabsf(v[1]) < 5) || !(fabsf(v[2]) < 20)) { say("no %d %d", set != 0, get != 0); return done(s); }
  set(m, v); const float *g = get(m); say("vel %.2f %.2f %.2f", g[0], g[1], g[2]); return done(s);
}
static int l_sendnow(lua_State *s) { // id of a vehicle, 1 = mark it: DCS's own "send it whatever it does" byte, which it clears when it has sent. Answers what it was
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); unsigned char was; if (!o || !readAt(o + 0x19b9, &was, 1) || was > 1) { say("no"); return done(s); }
  if (lua.tonumber(s, 2) != 0) *(volatile unsigned char *)(o + 0x19b9) = 1; say("%d", was); return done(s);
}
static int l_carried(lua_State *s) { // id of a vehicle, 1 | 0: only the byte by which its own step does nothing (as for one that is transported). Answers what it was
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); unsigned char was; if (!o || !readAt(o + 0x1ad0, &was, 1) || was > 1) { say("no"); return done(s); }
  *(volatile unsigned char *)(o + 0x1ad0) = lua.tonumber(s, 2) != 0; say("%d", was); return done(s);
}
static int l_tell(lua_State *s) { // id of a vehicle, a player's number, x, y, z, heading, vx, vy, vz in the ship's metres: tells that player this place and speed now, by DCS's own function; then it stands again
  at = 0; out[0] = 0; char *m = asClass(registeredObject(U(s, 1)), ".?AVMovingObject@@"), *o = asClass(registeredObject(U(s, 1)), ".?AVwoCar@@"); int to = (int)lua.tonumber(s, 2), count = -1; HMODULE w = GetModuleHandleA("WorldGeneral.dll");
  void (*force)(void *, const double *) = sfn("?ForcePosition@woCar@@UEAAXAEBV?$wPosition3@N@@@Z"); char (*send)(void *, int, int, int *) = sfn("?netSendUpdate@woCar@@UEAA_NHHAEAH@Z");
  const float *(*set)(void *, const float *) = (void *)GetProcAddress(w, "?VectorVelocity@MovingObject@@UEAAAEBVVec3f@osg@@AEBV23@@Z"); static const float none[4];
  double x = lua.tonumber(s, 3), y = lua.tonumber(s, 4), z = lua.tonumber(s, 5), h = lua.tonumber(s, 6); float v[4] = { lua.tonumber(s, 7), lua.tonumber(s, 8), lua.tonumber(s, 9), 0 };
  if (!o || !m || !force || !send || !set || to < 2 || to > 64 || !(fabs(x) < 170) || !(fabs(y) < 40) || !(fabs(z) < 45) || !isfinite(h) || !(fabsf(v[0]) < 5) || !(fabsf(v[1]) < 1) || !(fabsf(v[2]) < 5)) { say("no"); return done(s); }
  double p[16] = { cos(h), 0, sin(h), 0, 0, 1, 0, 0, -sin(h), 0, cos(h), 0, x, y, z, 1 }; force(m, p); set(m, v); double now = lua.tonumber(s, 10), was = 0; readAt(o + 0x260, &was, 8); *(volatile unsigned char *)(o + 0x19b9) = 0; // the byte says "put it there hard" in what is sent
  if (now > 0 && isfinite(was) && fabs(was - now) < 3600) *(volatile double *)(o + 0x260) = now; say("time was %.3f now %.3f ", was, now);
  int sent = send(o + 0x110, to, 0, &count); const float *f = lastPosition4(m); say("sent %d count %d at %.2f %.2f %.2f", sent, count, f[12], f[13], f[14]); set(m, none); return done(s);
}
static void *afn(const char *n) { HMODULE a = GetModuleHandleA("animator_logic.dll"); return a ? (void *)GetProcAddress(a, n) : 0; }
static void *crewEnv(unsigned id) { char *w = asClass(shipOf(id), ".?AVwGroundCrewOwner@@"); HMODULE f = GetModuleHandleA("Flight.dll"); void *(*get)(void *) = f ? (void *)GetProcAddress(f, "?get_character_env@wGroundCrewOwner@@QEAAPEAVCharacterEnvironment@AnimatorLogic@@XZ") : 0; if (!w || !get) { say("owner %d get %d ", w != 0, get != 0); return 0; } return get(w); }
static int crewList(void *env, char **to, int most) { char *a, *b; int n = 0; if (!env || !asClass(env, ".?AVCharacterEnvironment@AnimatorLogic@@") || !readAt((char *)env + 0xb8, &a, 8) || !readAt((char *)env + 0xc0, &b, 8) || b < a || b - a > 0x4000) { say("no env "); return 0; }
  for (; a < b && n < most; a += 8) { char *o; if (!readAt(a, &o, 8)) break; char *m = asClass(o, ".?AVCharacterMovable@AnimatorLogic@@"); if (m) to[n++] = m; } return n; }
static int l_men(lua_State *s) { // id of the ship: who is in its crew and where, reads only
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96); say("env %d men %d ", env != 0, n);
  const char *(*name)(void *) = afn("?get_name@AnimatedCharacterBase@AnimatorLogic@@QEBAAEBV?$basic_string@D@ed@@XZ"); unsigned char (*num)(void *) = afn("?get_id@AnimatedCharacterBase@AnimatorLogic@@QEBAEXZ"); char (*ph)(void *) = afn("?get_net_phantom@CharacterMovable@AnimatorLogic@@UEAA_NXZ"); float *(*pos)(void *, float *) = afn("?get_position_matrix@AnimatedCharacterBase@AnimatorLogic@@UEAA?AV?$wPosition3@M@@XZ"); int (*st)(void *) = afn("?get_state@CharacterMovable@AnimatorLogic@@QEAA?AW4CharacterState@12@XZ");
  for (int i = 0; i < n && name && num && ph && pos && st; i++) { char b[0x20], t[24] = ""; float p[16] = { 0 }; char *base = asClass(m[i], ".?AVAnimatedCharacterBase@AnimatorLogic@@"); if (!base) { say("| nobase "); continue; } if (readAt(name(base), b, 0x20)) { size_t cap; memcpy(&cap, b + 0x18, 8); char *q; memcpy(&q, b, 8); if (cap > 15) readAt(q, t, 23); else memcpy(t, b, 16); t[23] = 0; }
    char *e = asClass(m[i], ".?AVIEnvObject@AnimatorLogic@@"); if (!e) continue; pos(e, p); if (at < 7000) say("| %d %s ph%d st%d %.1f %.1f %.1f ", num(base), t, ph(e), st(m[i]), p[12], p[13], p[14]); } return done(s);
}
static int className(char *o, char *to) { // the name in a C++ object's type information, reads only
  char *t, *col; unsigned c[6]; to[0] = 0; if (!o || !readAt(o, &t, 8) || !readAt(t - 8, &col, 8) || !readAt(col, c, 24) || c[0] != 1) return 0; char *dll = col - c[5];
  if (dll != col - c[5] || !readAt(dll + c[3] + 16, to, 40)) { to[0] = 0; return 0; } to[40] = 0; return to[0] == '.' && to[1] == '?';
}
static void sayEnv(char *env) { // whom an environment holds, by class
  char *a, *b, n[48]; if (!readAt(env + 0xb8, &a, 8) || !readAt(env + 0xc0, &b, 8)) { say("unreadable "); return; } int all = 0, men = 0, moving = 0;
  for (; a < b && all < 400; a += 8, all++) { char *o; if (!readAt(a, &o, 8)) break; if (asClass(o, ".?AVCharacterMovable@AnimatorLogic@@")) moving++; else if (asClass(o, ".?AVAnimatedCharacterBase@AnimatorLogic@@")) men++; else if (all < 4 && className(o, n)) say("%s ", n); }
  say("things %d walkers %d others %d ", all, moving, men);
}
static int l_crews(lua_State *s) { // id of the ship: which crews DCS made for her, reads only
  at = 0; out[0] = 0; char *w = asClass(shipOf(U(s, 1)), ".?AVwGroundCrewOwner@@"), *(*get)(void *) = fn("?get_takeoff_carrier_crew@wGroundCrewOwner@@QEAAPEAVwTakeoffCrew@@XZ"); unsigned char (*count)(void *) = fn("?get_crews_count@wGroundCrewOwner@@QEBAEXZ");
  if (!w || !get || !count) { say("no"); return done(s); } char *env = crewEnv(U(s, 1)), *t = get(w), n[48]; say("catapult crews %d | main ", count(w)); if (env) sayEnv(env); say("| takeoff crew %d ", t != 0);
  if (t && className(t, n)) say("%s ", n);
  for (int i = 0; t && i < 0x600; i += 8) { char *q; if (!readAt(t + i, &q, 8) || (uintptr_t)q < 0x10000) continue; if (asClass(q, ".?AVCharacterEnvironment@AnimatorLogic@@")) { say("| +%x env%s ", i, q == env ? " (the main one)" : ""); if (q != env) sayEnv(q); } }
  return done(s);
}
static float *manParent(char *m) { char *q; void ***v; if (!readAt(m + 0xe0, &q, 8) || !q || !readAt(q + 0x30, &v, 8)) return 0; return ((float *(*)(void *))v[3])(q + 0x30); }
static int l_walk(lua_State *s) { // ship, which man of the list, f, r, heading on the ship, 1 = go (0 only tells)
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); double f = lua.tonumber(s, 3), r = lua.tonumber(s, 4), h = lua.tonumber(s, 5);
  void (*go)(void *, const float *) = afn("?move_command_world@CharacterMovable@AnimatorLogic@@QEAAXAEBV?$wPosition3@M@@@Z"); if ((n != 24 && n != 50) || k < 0 || k >= n || !go || !(fabs(f) < 165) || !(fabs(r) < 38) || !isfinite(h)) { say("no %d", n); return done(s); }
  float *P = manParent(m[k]); static float w[16]; double L[16] = { cos(h), 0, sin(h), 0, 0, 1, 0, 0, -sin(h), 0, cos(h), 0, f, lua.tonumber(s, 7) > 0 ? lua.tonumber(s, 7) : 20.1494140625, r, 1 }; if (!P) { say("no parent"); return done(s); }
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { double t = 0; for (int q = 0; q < 3; q++) t += L[i * 4 + q] * P[q * 4 + j]; w[i * 4 + j] = j == 3 ? (i == 3) : t + (i == 3 ? P[12 + j] : 0); }
  say("ship %.1f %.1f %.1f to %.1f %.1f %.1f", P[12], P[13], P[14], w[12], w[13], w[14]); if (lua.tonumber(s, 6) == 1) { go(m[k], w); say(" sent"); } return done(s);
}
typedef struct { char text[16]; size_t size, room; } DcsString; // as DCS's own: up to 15 letters inside, else a pointer
static DcsString dcsString(const char *t) { DcsString d; memset(&d, 0, sizeof d); d.size = strlen(t); if (d.size < 16) { memcpy(d.text, t, d.size); d.room = 15; } else { memcpy(d.text, &t, 8); d.room = d.size; } return d; }
static int l_sign(lua_State *s) { // ship, which man of the list, sign, 1 = send (0 only looks): the players are told he ends a walk with that sign; only for a man who stands
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2), g = (int)lua.tonumber(s, 3);
  static const char *const SIGNS[] = { "Sign_TaxiFwd", "Sign_TaxiFwd_L", "Sign_TaxiFwd_R", "Sign_SetBrakes", "Sign_UnfoldWings", "Sign_LowerLaunchBar", "CrouchU_Loop", "CrouchM_Loop", "CrouchU_SignOk", "Sign_PointL", "Sign_PointR" };
  int (*state)(void *) = afn("?get_state@CharacterMovable@AnimatorLogic@@QEAA?AW4CharacterState@12@XZ"); void *empty = afn("?net_send_start_stop@CharacterMovable@AnimatorLogic@@UEAAXXZ"), *send = 0; char *table = 0;
  HMODULE a = GetModuleHandleA("animator.dll"), owner = 0; double (*now)(void) = a ? (void *)GetProcAddress(a, "?get_model_time@Animator@@YANXZ") : 0;
  if ((n != 24 && n != 50) || k < 0 || k >= n || g < 0 || g >= 11 || !state || !empty || !now) { say("no %d state %d empty %d now %d", n, state != 0, empty != 0, now != 0); return done(s); }
  char *c = m[k]; static char was[0x38]; void *last = 0; if (!readAt(c, &table, 8) || !readAt(table + 0x198, &send, 8) || !readAt(c + 0x8e8, was, 0x38) || !readAt(c + 0x4e8, &last, 8)) { say("unreadable"); return done(s); }
  GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, (const char *)send, &owner);
  int own = send != empty && owner && owner == GetModuleHandleA("Flight.dll"); float f[5]; size_t size, room; char text[33] = ""; memcpy(f, was, 20); memcpy(&size, was + 0x28, 8); memcpy(&room, was + 0x30, 8);
  if (room < 16) memcpy(text, was + 0x18, 16); else { char *q; memcpy(&q, was + 0x18, 8); readAt(q, text, 32); } text[32] = 0;
  float t = (float)now(); int st = state(c); say("state %d own %d last %d now %.1f stop %.2f..%.2f scale %.2f v %.2f turn %.1f name %s (%d)", st, own, last != 0, t, f[0], f[1], f[2], f[3], f[4], text, (int)size);
  if (lua.tonumber(s, 4) != 1 || !own || st != 0) return done(s);
  float head[5] = { t + (float)lua.tonumber(s, 5), t + (float)lua.tonumber(s, 6), (float)lua.tonumber(s, 7), 0, 0 }; DcsString name = dcsString(SIGNS[g]); memcpy(c + 0x8e8, head, sizeof head); memcpy(c + 0x900, &name, sizeof name);
  ((void (*)(void *))send)(c); memcpy(c + 0x8e8, was, sizeof was); say(" sent %s", SIGNS[g]); return done(s);
}
static int l_gesture(lua_State *s) { // ship, which man of the list, gesture (NAMES), 1 = play, then idle again (0 only looks)
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); static const char *const NAMES[] = { "Idle", "Sign_TaxiFwd", "Sign_TaxiFwd_L", "Sign_TaxiFwd_R", "Sign_SetBrakes", "Sign_UnfoldWings", "Sign_LowerLaunchBar", "Sign_RaiseLaunchBar", "Sign_Launch1", "Sign_Launch2" };
  int g = (int)lua.tonumber(s, 3); const char *a = g >= 0 && g < 10 ? NAMES[g] : 0;
  void (*play)(void *, const DcsString *, const DcsString *) = afn("?set_animation@AnimatedCharacterBase@AnimatorLogic@@QEAAXAEBV?$basic_string@D@ed@@0@Z"); if (n < 1 || k < 0 || k >= n || !play || !a) { say("no %d", n); return done(s); }
  char *base = asClass(m[k], ".?AVAnimatedCharacterBase@AnimatorLogic@@"), *manager = 0; static unsigned char was[0xc0], is[0xc0]; if (!base) { say("no base"); return done(s); }
  readAt(base + 0x70, &manager, 8); readAt(m[k] + 0x948, was, 0xc0); say("manager %d ", manager != 0);
  if (lua.tonumber(s, 4) == 1 && manager) { DcsString x = dcsString(a), y = dcsString(g ? NAMES[0] : ""); play(base, &x, &y); readAt(m[k] + 0x948, is, 0xc0); int c = 0; for (int i = 0; i < 0xc0; i++) if (was[i] != is[i]) { c++; say("+%x %02x>%02x ", i, was[i], is[i]); } say("played %s, state bytes changed %d", a, c); }
  else for (int i = 0; i < 0x30; i++) say("%02x", was[i]); return done(s);
}
static int l_messages(lua_State *s) { // ship, 1 = do it (0 only tells): the taxi crew's own toggle_messages, and what of its data changed
  at = 0; out[0] = 0; static unsigned char a[0x800], b[0x800]; char *w = asClass(shipOf(U(s, 1)), ".?AVwGroundCrewOwner@@"), *(*get)(void *) = fn("?get_takeoff_carrier_crew@wGroundCrewOwner@@QEAAPEAVwTakeoffCrew@@XZ"); void (*toggle)(void *) = fn("?toggle_messages@wTakeoffCrew@@QEAAXXZ"); char n[48];
  char *t = w && get ? get(w) : 0; if (!t || !className(t, n) || strcmp(n, ".?AVwTakeoffCrew@@") || !toggle) { say("no crew or no function"); return done(s); }
  int size = 0; while (size < 0x800 && readAt(t + size, a + size, 0x40)) size += 0x40; say("crew ok, %d bytes ", size); if (lua.tonumber(s, 2) != 1) return done(s);
  toggle(t); for (int i = 0; i < size; i += 0x40) readAt(t + i, b + i, 0x40); for (int i = 0; i < size; i++) if (a[i] != b[i]) say("| +%x %02x>%02x ", i, a[i], b[i]); say("| done"); return done(s);
}
static int l_assign(lua_State *s) { // ship, catapult 0-3, aircraft (0 = take it away), 1 = do it (0 only tells): which aircraft that catapult's crew works for, by DCS's own functions
  at = 0; out[0] = 0; char *c = asClass(crewOf(shipOf(U(s, 1)), (int)lua.tonumber(s, 2)), ".?AVwCarrierCrew@@"); unsigned id = U(s, 3); int go = lua.tonumber(s, 4) == 1; if (!c) { say("no crew"); return done(s); }
  void *(*ptr)(void *) = fn("?get_LA_ptr@wCarrierCrew@@QEAAPEAVwoLABase@@XZ"); unsigned (*la)(void *) = fn("?get_la_id@wCarrierCrew@@QEAAIXZ");
  void (*set)(void *, void *, char) = fn("?set_LA@wCarrierCrew@@QEAAXPEAVwoLABase@@_N@Z"), (*reset)(void *) = fn("?reset_LA@wCarrierCrew@@QEAAXXZ");
  if (!ptr || !la || !set || !reset) { say("no functions"); return done(s); } void *has = ptr(c); say("has %u", has ? la(c) : 0); const float *(*box)(void *) = fn("?get_start_box@wCarrierCrew@@QEAAAEBV?$BoundingBoxImpl@VVec3f@osg@@@osg@@XZ"); float b[6]; if (box && readAt((char *)box(c), b, 24)) say(" box %.0f..%.0f %.0f..%.0f", b[0], b[3], b[2], b[5]);
  if (!id) { if (go && has) { reset(c); say(" taken away, has %d", ptr(c) != 0); } return done(s); }
  char *a = asClass(registeredObject(id), ".?AVwoLABase@@"); say(" aircraft %d", a != 0); if (go && a && !has) { set(c, a, 0); say(" given, has %u", ptr(c) ? la(c) : 0); } return done(s);
}
// pace(ship, man, speed): DCS has no run order that we know. Its walking keeps a highest speed of 1.76 m/s (GroundCrew.lua, ORCA max_speed).
// This finds that exact number in the crew's surroundings and in one crewman (and one pointer deep) and writes `speed` there.
// pace(ship, man, 0) puts every number back. Only exact 1.76 is touched, and only where DCS can write itself.
static struct { char *at; unsigned char was[8]; int n; } paced[256];
static int pacedN = 0;
static void paceWrite(char *at, const void *now, int n) {
  SIZE_T got = 0; if (pacedN >= 256) return; for (int i = 0; i < pacedN; i++) if (paced[i].at == at) return;
  if (!readAt(at, paced[pacedN].was, n)) return; paced[pacedN].at = at; paced[pacedN].n = n; if (WriteProcessMemory(GetCurrentProcess(), at, now, n, &got)) pacedN++;
}
static void paceIn(char *o, int size, float speed, int deeper) {
  static const float from[] = { 1.76f, 1.762018f };
  for (int a = 0; o && a < size; a += 4) {
    float f; double d; char *q; if (!readAt(o + a, &f, 4)) return;
    for (int k = 0; k < 2; k++) if (f == from[k]) paceWrite(o + a, &speed, 4);
    if (!(a & 7) && readAt(o + a, &d, 8)) for (int k = 0; k < 2; k++) if (d == (double)from[k] || d == (k ? 1.762018 : 1.76)) { double v = speed; paceWrite(o + a, &v, 8); }
    if (deeper && !(a & 7) && readAt(o + a, &q, 8) && (uintptr_t)q > 0x10000) paceIn(q, 0x400, speed, 0);
  }
}
static int l_pace(lua_State *s) { // ship, which man of the list, speed in m/s (0 = as before)
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); float speed = (float)lua.tonumber(s, 3);
  SIZE_T got; for (int i = 0; i < pacedN; i++) WriteProcessMemory(GetCurrentProcess(), paced[i].at, paced[i].was, paced[i].n, &got);
  int back = pacedN; pacedN = 0;
  if (speed > 0 && speed <= 4.5f && (n == 24 || n == 50) && k >= 0 && k < n) { paceIn(env, 0x1000, speed, 1); paceIn(m[k], 0x1000, speed, 1); }
  say("restored %d, changed %d", back, pacedN); return done(s);
}
// --- ACLS: the ship tower's own object for it. Added onto ../showsign.c by build.sh. `acls` and `record` only read.
#include "keys.h"
#define ACLS_AT 0x538     // in the tower; Transport.dll's wAirService::controlSecondaryService hands this pointer to ACLS::updateACLS
#define ACLS_ON 0x30      // a byte there: ActivateACLS was given (woShip::activateACLS)
#define ACLS_NEXT 0x20    // a double: when it works next
#define ACLS_BYTES 0x90   // looked at, not its size: that is not known
#define NO_MESSAGE 4000   // what Transport.dll itself hands to setClientStatus where nothing is to be said

static char *aclsOf(char *tower) { // only an object whose table is DCS's own table of ACLS
  char *a; void *table, *want = fn("??_7ACLS@@6B@");
  return tower && want && readAt(tower + ACLS_AT, &a, sizeof a) && isPointer(a) && readAt(a, &table, sizeof table) && table == want ? a : 0;
}
static Node *recordOf(char *tower, unsigned id) { // the tower's record: its first number is 0 for an aircraft, its second the id, as Transport.dll reads it
  Node *e = tower ? entryAt(tower, id) : 0; int first; unsigned second;
  return e && readAt(e->data, &first, 4) && readAt(e->data + 4, &second, 4) && first == 0 && second == id ? e : 0;
}
static void sayAcls(char *a) {
  unsigned char on = 0; double nextAt = 0; unsigned keys[32]; char *p;
  readAt(a + ACLS_ON, &on, 1); readAt(a + ACLS_NEXT, &nextAt, 8); say("on %d next %.1f", on, nextAt);
  for (int o = 8; o < ACLS_BYTES; o += 8) { int n = keysAt(a + o, keys, 32); if (n < 0) continue; say(" | map %x (%d)", o, n); for (int i = 0; i < n && i < 32; i++) say(" %u", keys[i]); }
  say(" | own"); words(a + 8, ACLS_BYTES - 8);
  for (int o = 8; o < ACLS_BYTES; o += 8) { HMODULE in = 0; if (!readAt(a + o, &p, 8) || !isPointer(p) || keysAt(a + o, keys, 32) >= 0) continue;
    if (GetModuleHandleExA(6, p, &in) && in) continue; say(" | at %x", o); words(p, 0x60); }
}
static int l_acls(lua_State *s) { // ship [, id]: reads only
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)), *a = aclsOf(t); if (!t || !a) { say(t ? "no ACLS" : "no tower"); return done(s); }
  say("case %d status %d record %d | ", caseNow(t), statusOf(entryAt(t, U(s, 2))), recordOf(t, U(s, 2)) != 0); sayAcls(a); return done(s);
}
static int aclsCall(lua_State *s, const char *name, int needsRecord) {
  at = 0; out[0] = 0; unsigned id = U(s, 2); char *t = shipTower(U(s, 1)), *a = aclsOf(t); unsigned char on = 0;
  void (*call)(void *, unsigned) = fn(name);
  if (!t || !a || !call) { say("no: not as expected"); return done(s); }
  if (!movingObject(id)) { say("no: no such aircraft"); return done(s); }
  if (needsRecord && (!readAt(a + ACLS_ON, &on, 1) || on != 1)) { say("no: her ACLS is off"); return done(s); }
  if (needsRecord && !recordOf(t, id) && lua.tonumber(s, 3) != 1) { say("no: the tower has no record of it"); return done(s); }
  call(a, id); say("called, status %d", statusOf(entryAt(t, id))); return done(s);
}
static int l_lock(lua_State *s) { return aclsCall(s, "?lockByACLS@ACLS@@QEAAXI@Z", 1); } // ship, id [, 1 = also without a record: only on a DCS that may crash]
static int l_unlock(lua_State *s) { return aclsCall(s, "?freeClient@ACLS@@QEAAXI@Z", 0); } // ship, id
static int l_landing(lua_State *s) { // ship, id, 17 to 20 or 0: the record's status by the function that Transport.dll itself uses, which is to tell the clients too
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); Node *e = recordOf(t, U(s, 2)); int want = (int)lua.tonumber(s, 3), was = statusOf(e);
  void (*set)(void *, void *, int, int) = fn("?setClientStatus@woATC@@MEAAXAEAUClientData@@W4ClientStatus@@W4wMsg@@@Z");
  if (!e || !set || !movingObject(U(s, 2)) || (want != 0 && (want < 17 || want > 20))) { say("no"); return done(s); }
  if ((was > 0 && was < 15) || (was >= 21 && was <= 23)) { say("no: it is on deck (%d)", was); return done(s); }
  set(t, e->data, want, NO_MESSAGE); say("%d -> %d", was, statusOf(entryAt(t, U(s, 2)))); return done(s);
}
__declspec(dllexport) int luaopen_trial(lua_State *s) {
  static const struct { const char *name; Function f; } fs[] = { { "ship", l_ship }, { "sign", l_sign }, { "client", l_client }, { "poke", l_poke }, { "catapult", l_catapult }, { "message", l_message }, { "fly", l_fly }, { "setvel", l_setvel }, { "goal", l_goal }, { "setf", l_setf }, { "seek", l_seek }, { "fm", l_fm }, { "setfm", l_setfm }, { "shift", l_shift }, { "car", l_car }, { "carat", l_carat }, { "what", l_what }, { "arg", l_arg }, { "push", l_push }, { "mode", l_mode }, { "tell", l_tell }, { "men", l_men }, { "crews", l_crews }, { "walk", l_walk }, { "gesture", l_gesture }, { "carried", l_carried }, { "sendnow", l_sendnow }, { "carvel", l_carvel }, { "link", l_link }, { "crew", l_crew }, { "assign", l_assign }, { "messages", l_messages }, { "her", l_her }, { "do", l_do }, { "addm", l_addm }, { "near", l_near }, { "snap", l_snap }, { "diff", l_diff }, { "put", l_put }, { "manual", l_manual }, { "pace", l_pace }, { "acls", l_acls }, { "lock", l_lock }, { "unlock", l_unlock }, { "landing", l_landing } };
  HMODULE dll = GetModuleHandleA("lua.dll"); void **slots = (void **)&lua;
  for (size_t i = 0; i < sizeof luaNames / sizeof *luaNames; i++) if (!dll || !(slots[i] = (void *)GetProcAddress(dll, luaNames[i]))) return 0;
  aircraftOpen(); lua.createtable(s, 0, 32); for (size_t i = 0; i < sizeof fs / sizeof *fs; i++) { lua.pushcclosure(s, fs[i].f, 0); lua.setfield(s, -2, fs[i].name); } return 1;
}
