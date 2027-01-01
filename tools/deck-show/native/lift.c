// lift(id, up): a static's own height over what it is linked to (lLandObject +0x18c and its data's copy +0x1e8 -> +0x34). up 0 only reads.
static int l_lift(lua_State *s) {
  at = 0; out[0] = 0; char *o = asClass(registeredObject(U(s, 1)), ".?AVlLandObject@@"), *data, *parent; float up = (float)lua.tonumber(s, 2), was, copy = 0; SIZE_T got = 0;
  if (!o) { say("not a static"); return done(s); }
  if (!readAt(o + 0x18c, &was, 4) || !readAt(o + 0xe0, &parent, 8) || !readAt(o + 0x1e8, &data, 8)) { say("unreadable"); return done(s); }
  int isCopy = data && readAt(data + 0x34, &copy, 4) && copy - was < 0.01f && was - copy < 0.01f;
  say("up %.2f copy %.2f parent %d", was, copy, parent != 0);
  if (!(up > 0 && up <= 40)) return done(s);
  if (!parent || !isCopy || !(was > 0.5f && was < 9)) { say(" not as expected, nothing written"); return done(s); }
  if (!WriteProcessMemory(GetCurrentProcess(), o + 0x18c, &up, 4, &got) || !WriteProcessMemory(GetCurrentProcess(), data + 0x34, &up, 4, &got)) { say(" write failed"); return done(s); }
  say(" now %.2f", up); return done(s);
}
