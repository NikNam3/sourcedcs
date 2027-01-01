// DRAFT, never run. Two halves: how fast men go (server, every man on every ship) and what the players see (one man, one cycle per call).
#define WALK_RVA 0x740ec
static int l_runspeed(lua_State *s) { // speed (0 only reads, 1.762 puts it back, at most 3.82)
  at = 0; out[0] = 0; char *a = (char *)GetModuleHandleA("animator_logic.dll"); float f = 0, want = (float)lua.tonumber(s, 1); DWORD old, x;
  static const struct { int at, len; unsigned char op[4]; } USE[] = { { 0x595a0, 4, { 0xf3, 0x0f, 0x59, 0x05 } }, { 0x595b4, 4, { 0xf3, 0x0f, 0x59, 0x05 } }, { 0x59655, 4, { 0xf3, 0x0f, 0x59, 0x05 } } }; // mulss xmm0,[rip+d]
  for (int i = 0; i < 3; i++) { unsigned char c[8]; int d; if (!a || !readAt(a + USE[i].at, c, 8) || memcmp(c, USE[i].op, 4)) { say("another animator_logic.dll"); return done(s); } memcpy(&d, c + 4, 4); if (USE[i].at + 8 + d != WALK_RVA) { say("another constant"); return done(s); } }
  if (!readAt(a + WALK_RVA, &f, 4) || !(f > 1.7f && f < 3.9f)) { say("value %f", f); return done(s); }
  say("was %.3f", f); if (!(want >= 1.7f && want <= 3.82f)) return done(s);
  if (!VirtualProtect(a + WALK_RVA, 4, PAGE_READWRITE, &old)) { say(" locked"); return done(s); }
  *(volatile float *)(a + WALK_RVA) = want; VirtualProtect(a + WALK_RVA, 4, old, &x); say(" now %.3f", want); return done(s);
}
static int l_runlook(lua_State *s) { // ship, man, speed, 1 = send (0 only looks): the players' DCS plays one cycle of the move animation at that speed; only for a man under way
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2); float v = (float)lua.tonumber(s, 3), vel[2];
  int (*state)(void *) = afn("?get_state@CharacterMovable@AnimatorLogic@@QEAA?AW4CharacterState@12@XZ"); void *empty = afn("?net_send_start_stop@CharacterMovable@AnimatorLogic@@UEAAXXZ"), *send = 0; char *table = 0;
  HMODULE a = GetModuleHandleA("animator.dll"), owner = 0; double (*now)(void) = a ? (void *)GetProcAddress(a, "?get_model_time@Animator@@YANXZ") : 0;
  if ((n != 24 && n != 50) || k < 0 || k >= n || !state || !empty || !now || !(v >= 0.4f && v <= 3.82f)) { say("no %d", n); return done(s); }
  char *c = m[k]; static char was[0x38]; if (!readAt(c, &table, 8) || !readAt(table + 0x198, &send, 8) || !readAt(c + 0x8e8, was, 0x38) || !readAt(c + 0x930, vel, 8)) { say("unreadable"); return done(s); }
  GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, (const char *)send, &owner); int own = send != empty && owner && owner == GetModuleHandleA("Flight.dll");
  int st = state(c); float t = (float)now(), going = sqrtf(vel[0] * vel[0] + vel[1] * vel[1]); say("state %d own %d going %.2f", st, own, going);
  if (lua.tonumber(s, 4) != 1 || !own || st == 0 || going < 1.5f) return done(s); // ponytail: "under way" is judged by speed, the numbers of the moving and stopping states are not proven
  float stop[2]; memcpy(stop, was, 8); if (t >= stop[0] - 1 && t <= stop[1] + 0.5f) { say(" he is stopping"); return done(s); }
  float head[5] = { t, t + 1, 1, v, 0 }; DcsString name = dcsString("bs_move"); memcpy(c + 0x8e8, head, sizeof head); memcpy(c + 0x900, &name, sizeof name);
  ((void (*)(void *))send)(c); memcpy(c + 0x8e8, was, sizeof was); say(" sent"); return done(s);
}
