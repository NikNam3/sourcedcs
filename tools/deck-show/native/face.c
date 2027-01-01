static int l_face(lua_State *s) { // ship, which man of the list, heading as DCS stores it, 1 = set (0 only reads): where and which way the server has a man
  at = 0; out[0] = 0; static char *m[96]; void *env = crewEnv(U(s, 1)); int n = crewList(env, m, 96), k = (int)lua.tonumber(s, 2);
  float st[4]; if ((n != 24 && n != 50) || k < 0 || k >= n || !readAt(m[k] + 0x954, st, sizeof st)) { say("no %d", n); return done(s); }
  say("%.3f %.3f %.3f %.4f", st[0], st[1], st[2], st[3]);
  void (*set)(void *, const float *, float) = afn("?sync_final_pos@CharacterMovable@AnimatorLogic@@QEAAXVVec3f@osg@@M@Z");
  if (lua.tonumber(s, 4) == 1) { float pos[3] = { (float)lua.tonumber(s, 5), (float)lua.tonumber(s, 6), (float)lua.tonumber(s, 7) }, h = (float)lua.tonumber(s, 3); if (!set || !isfinite(h) || !(fabsf(pos[0]) < 165) || !(fabsf(pos[2]) < 38) || !(pos[1] > 5 && pos[1] < 30) || (pos[0] == 0 && pos[2] == 0)) say(" not set"); else { set(m[k], pos, h); say(" set"); } } // pos: forward, up, right of the ship
  return done(s);
}
