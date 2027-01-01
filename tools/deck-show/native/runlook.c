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
