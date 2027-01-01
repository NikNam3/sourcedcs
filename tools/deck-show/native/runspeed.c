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
