// Never run. Goes into showtrial.c the way build.sh puts face.c in (before luaopen_trial), with { "wands", l_wands }, { "lit", l_lit }, { "crewis", l_crewis }, { "wandnet", l_wandnet }, { "wandback", l_wandback } in its table.
// Offsets: animator_logic.dll of the copy read on 2027-01-01. CharacterMovable +0x458 list of attachments, +0x948 what is kept of him for the network, +0x978 its map.
#define MAP (0x948 + 0x30)
static int text32(const char *at, char *to) { // DCS's own string, at most 31 letters
  size_t size, room; char *q; to[0] = 0; if (!readAt(at + 0x10, &size, 8) || !readAt(at + 0x18, &room, 8) || size > 31 || room < 15 || room > 4096) return 0;
  if (room > 15 ? !readAt(at, &q, 8) : 0) return 0; if (!readAt(room > 15 ? q : at, to, size)) return 0; to[size] = 0; return 1;
}
static char *manOf(lua_State *s) { static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); return (n == 24 || n == 50) && k >= 0 && k < n ? m[k] : 0; }
static char *mapNode(char *c, int want, int *count) { // the want-th entry of his map
  char *head, *p; size_t n; *count = 0; if (!readAt(c + MAP + 8, &head, 8) || !isPointer(head) || !readAt(c + MAP + 0x10, &n, 8) || n > 64 || !readAt(head, &p, 8)) { *count = -1; return 0; }
  *count = (int)n; for (int i = 0; i < (int)n && p != head; i++) { if (i == want) return p; if (!readAt(p, &p, 8)) return 0; } return 0;
}
static int l_wands(lua_State *s) { // ship, man: reads only. What the SERVER's copy of him holds, and what is kept of him for the network
  at = 0; out[0] = 0; char *c = manOf(s), *a, *b, t[40], n[48]; if (!c) { say("no man"); return done(s); }
  const char *(*name)(void *) = afn("?get_name@CrewMemberAttachment@AnimatorLogic@@QEAAAEBV?$basic_string@D@ed@@XZ"); if (!name || !readAt(c + 0x458, &a, 8) || !readAt(c + 0x460, &b, 8) || b < a || b - a > 0x100) { say("no list"); return done(s); }
  say("attachments %d ", (int)((b - a) / 8));
  for (; a < b; a += 8) { char *x; unsigned char shown; float f[2]; if (!readAt(a, &x, 8) || !isPointer(x) || !className(x, n) || !readAt(x + 0x88, &shown, 1)) break; text32(name(x), t); say("| %s %.16s shown %d ", t, n + 4, shown); if (strstr(n, "GPUAttachment") && readAt(x + 0xa0, f, 8)) say("lit %.2f colour %.2f ", f[1], f[0]); } // GPU: +0xa4 = argument 0, +0xa0 = argument 1
  int count = 0; mapNode(c, -1, &count); say("| net map %d ", count);
  for (int i = 0; i < count; i++) { int k; char *p = mapNode(c, i, &k); union { int i; float f; } v; if (!p || !text32(p + 0x10, t) || !readAt(p + 0x30, &v, 4)) break; say("| [%d] %s = #%08x (%.3f) ", i, t, v.i, v.f); } return done(s);
}
static int l_lit(lua_State *s) { // ship: reads only. Every man of her crew, and of each thing in his hands on the SERVER's copy: L lit, u shown but unlit, - hidden, * a lamp that is on
  at = 0; out[0] = 0; static char *m[96]; int n = crewList(crewEnv(U(s, 1)), m, 96); const char *(*name)(void *) = afn("?get_name@AnimatedCharacterBase@AnimatorLogic@@QEBAAEBV?$basic_string@D@ed@@XZ"); if ((n != 24 && n != 50) || !name) { say("no %d", n); return done(s); }
  for (int i = 0; i < n && at < 7000; i++) { char t[40] = "?", c[48], *a, *b, *x, *base = asClass(m[i], ".?AVAnimatedCharacterBase@AnimatorLogic@@"); if (base) text32(name(base), t); say("| %d %s ", i, t); if (!readAt(m[i] + 0x458, &a, 8) || !readAt(m[i] + 0x460, &b, 8) || b < a || b - a > 0x100) { say("? "); continue; }
    for (; a < b; a += 8) { unsigned char shown; float lit; if (!readAt(a, &x, 8) || !isPointer(x) || !className(x, c) || !readAt(x + 0x88, &shown, 1)) break; if (strstr(c, "GPUAttachment") && readAt(x + 0xa4, &lit, 4)) say("%s", !shown || lit < 0 ? "-" : lit >= 0.5f ? "L" : "u"); else if (strstr(c, "LightAttachment") && shown) say("*"); } say(" "); } return done(s);
}
static int l_crewis(lua_State *s) { // ship, catapult 1-4: asks DCS's own functions what that crew has; sets nothing
  at = 0; out[0] = 0; char *c = asClass(crewOf(shipOf(U(s, 1)), (int)lua.tonumber(s, 2)), ".?AVwCarrierCrew@@"); void *(*ptr)(void *) = fn("?get_LA_ptr@wCarrierCrew@@QEAAPEAVwoLABase@@XZ"); unsigned (*la)(void *) = fn("?get_la_id@wCarrierCrew@@QEAAIXZ"); char (*runway)(void *) = fn("?get_runway_start@wCarrierCrew@@QEAA_NXZ");
  if (!c || !ptr || !la || !runway) { say("no crew or no functions"); return done(s); } say("jet %u runway start %d", ptr(c) ? la(c) : 0, runway(c) & 1); return done(s);
}
static int l_wandnet(lua_State *s) { // ship, man, entry of the net map, value, 1 = a float (else a whole number). Only an entry that is there; then DCS's own accessor marks him as changed. Answers the old bits
  at = 0; out[0] = 0; char *c = manOf(s); int k, old; char *p = c ? mapNode(c, (int)lua.tonumber(s, 3), &k) : 0; void *(*mark)(void *) = afn("?get_net_state_ref@CharacterMovable@AnimatorLogic@@QEAAAEAUNetMemberState@2@XZ"); if (!p || !mark || !readAt(p + 0x30, &old, 4)) { say("no"); return done(s); }
  union { int i; float f; } v; if (lua.tonumber(s, 5) != 0) v.f = (float)lua.tonumber(s, 4); else v.i = (int)lua.tonumber(s, 4); if (!(fabs(lua.tonumber(s, 4)) <= 255)) { say("no"); return done(s); }
  *(volatile int *)(p + 0x30) = v.i; mark(c); say("was #%08x", old); return done(s);
}
static int l_wandback(lua_State *s) { // ship, man, entry, the old bits as a whole number: puts back what wandnet answered
  at = 0; out[0] = 0; char *c = manOf(s); int k; char *p = c ? mapNode(c, (int)lua.tonumber(s, 3), &k) : 0; void *(*mark)(void *) = afn("?get_net_state_ref@CharacterMovable@AnimatorLogic@@QEAAAEAUNetMemberState@2@XZ"); double v = lua.tonumber(s, 4); if (!p || !mark || !(v >= 0 && v <= 4294967295.0)) { say("no"); return done(s); }
  *(volatile unsigned *)(p + 0x30) = (unsigned)v; mark(c); say("is #%08x", (unsigned)v); return done(s);
}
