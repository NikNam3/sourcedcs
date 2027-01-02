// Never run. Goes into showtrial.c the way build.sh puts face.c in (before luaopen_trial), with { "anims", l_anims }, { "hands", l_hands }, { "named", l_named } in its table.
// Offsets: animator.dll SHA-256 4e680302..., animator_logic.dll fb3059ef... (read 2027-01-01). Man +0x70 his model, +0x3a8 the animations of his skeleton.
#define MOVE "?get_model_time@Animator@@YANXZ"
static void *nfn(const char *n) { HMODULE a = GetModuleHandleA("animator.dll"); return a ? (void *)GetProcAddress(a, n) : 0; }
static int dcsText(const char *at, char *to, int most) { size_t size, room; char *q; to[0] = 0; if (!readAt(at + 0x10, &size, 8) || !readAt(at + 0x18, &room, 8) || size >= (size_t)most || room < 15 || room > 4096) return 0; if (room > 15 && !readAt(at, &q, 8)) return 0; if (!readAt(room > 15 ? q : at, to, size)) return 0; to[size] = 0; return 1; }
static char *armMan(lua_State *s) { static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); return (n == 24 || n == 50) && k >= 0 && k < n ? m[k] : 0; }
static int l_anims(lua_State *s) { // ship, man, first number: reads only. Every animation his skeleton has: number name:kind:mask (kind 0 whole body, 1 gesture, 2 additive, 3 laid over the walk)
  at = 0; out[0] = 0; char *c = armMan(s), *mgr, **a, **b, *x, t[64]; int kind[2];
  if (!c || !readAt(c + 0x3a8, &mgr, 8) || !isPointer(mgr) || !readAt(mgr + 0x250, &a, 8) || !readAt(mgr + 0x258, &b, 8) || b < a || b - a > 4000) { say("no list"); return done(s); }
  say("%d animations |", (int)(b - a));
  for (int i = (int)lua.tonumber(s, 3); i >= 0 && i < b - a && at < sizeof out - 200; i++) if (readAt(a + i, &x, 8) && isPointer(x) && dcsText(x + 8, t, 64) && readAt(x + 0xa8, kind, 8)) say(" %d %s:%d:%d |", i, t, kind[0], kind[1]);
  return done(s);
}
static int nodeAt(char *model, char *mgr, float t, int node, float *p) { // where a point of the skeleton is, from the man's own middle; the override is in it
  void *(*local)(void *, float *, float, int, int) = nfn("?get_node_matrix@CharacterModelCookie@Animator@@QEAA?AVMatrixf@osg@@MHH@Z"); int (*up)(void *, int) = nfn("?get_node_parent@AnimationManager@Animator@@QEAAHH@Z"); int all;
  if (!local || !up || !readAt(mgr + 0x3f8, &all, 4) || all < 1 || all > 512) return 0;
  p[0] = p[1] = p[2] = 0; for (int i = 0; i < 64 && node >= 0 && node < all; i++) { float m[16], q[3]; local(model, m, t, node, 0); for (int j = 0; j < 3; j++) q[j] = p[0] * m[j] + p[1] * m[4 + j] + p[2] * m[8 + j] + m[12 + j]; memcpy(p, q, 12); int n = up(mgr, node); if (n == node) break; node = n; } return 1;
}
static int l_hands(lua_State *s) { // ship, man: reads only. Is a pose laid over him on the SERVER, which, and where his two hands are
  at = 0; out[0] = 0; char *c = armMan(s), *model, *mgr, **nodes, *q, t[64]; unsigned char has; float o[3], p[3]; double (*now)(void) = nfn(MOVE); int all;
  if (!c || !now || !readAt(c + 0x70, &model, 8) || !isPointer(model) || !readAt(c + 0x3a8, &mgr, 8) || !isPointer(mgr) || !readAt(model + 0x27c, &has, 1) || !readAt(model + 0x270, o, 12) || !readAt(mgr + 0x3f8, &all, 4) || !readAt(mgr + 0x220, &nodes, 8)) { say("no"); return done(s); }
  say("pose %d", has); if (has) { char **a, *x; if (o[0] >= 0 && o[0] < 4000 && readAt(mgr + 0x250, &a, 8) && readAt(a + (int)o[0], &x, 8) && dcsText(x + 8, t, 64)) say(" %s", t); say(" (%.0f, mask %.0f, start %.1f)", o[0], o[1], o[2]); }
  for (int i = 0; i < all && i < 512; i++) { if (!readAt(nodes + i, &q, 8) || !q) continue; char n[24] = ""; for (int j = 0; j < 23 && readAt(q + j, n + j, 1) && n[j]; j++) n[j + 1] = 0; if (strncmp(n, "__conn_hand", 11)) continue; if (nodeAt(model, mgr, (float)now(), i, p)) say(" | %s %.2f %.2f %.2f", n, p[0], p[1], p[2]); }
  return done(s);
}
static int l_named(lua_State *s) { // ship, man, which (NAMED), 1 = send (0 only looks), start, end, speed: as sign, with the arm poses. Only for a man who stands: on a walking man the legs stop
  static const char *const NAMED[] = { "Holdbar_ArmPose_L", "Holdbar_ArmPose_R", "Night_Stick_ArmPose", "Night_Stick_ArmPose_L", "Night_Stick_ArmPose_R", "Holdbar_SetUp_L", "Holdbar_PickUp_L", "NoseGearOperation_L" };
  at = 0; out[0] = 0; char *c = armMan(s), *table = 0; static char was[0x38]; int g = (int)lua.tonumber(s, 3); void *empty = afn("?net_send_start_stop@CharacterMovable@AnimatorLogic@@UEAAXXZ"), *send = 0; HMODULE owner = 0; double (*now)(void) = nfn(MOVE);
  int (*state)(void *) = afn("?get_state@CharacterMovable@AnimatorLogic@@QEAA?AW4CharacterState@12@XZ");
  if (!c || g < 0 || g >= 8 || !empty || !now || !state || !readAt(c, &table, 8) || !readAt(table + 0x198, &send, 8) || !readAt(c + 0x8e8, was, 0x38)) { say("no"); return done(s); }
  GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, (const char *)send, &owner); int own = send != empty && owner && owner == GetModuleHandleA("Flight.dll"); say("%s state %d own %d", NAMED[g], state(c), own);
  if (lua.tonumber(s, 4) != 1 || !own || state(c) != 0) return done(s);
  float t = (float)now(), head[5] = { t + (float)lua.tonumber(s, 5), t + (float)lua.tonumber(s, 6), (float)lua.tonumber(s, 7), 0, 0 }; DcsString name = dcsString(NAMED[g]); memcpy(c + 0x8e8, head, sizeof head); memcpy(c + 0x900, &name, sizeof name);
  ((void (*)(void *))send)(c); memcpy(c + 0x8e8, was, sizeof was); say(" sent"); return done(s);
}
