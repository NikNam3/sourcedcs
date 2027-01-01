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
