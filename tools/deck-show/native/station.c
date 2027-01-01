// station(id, command, value): what an LSO station sends, to every player. command 1 manual control, 2 cut lights, 3 wave-off lights.
static int l_station(lua_State *s) {
  at = 0; out[0] = 0; char *o = shipOf(U(s, 1)); int command = (int)lua.tonumber(s, 2); struct { int station, command; float value; } c = { 0, command, (float)lua.tonumber(s, 3) };
  void (*send)(void *, const void *) = sfn("?receiveCommandFromStationHQ@woShip@@QEAAXAEBUStationHQCommandData@@@Z");
  if (!o || !send || command < 1 || command > 3) { say("no ship or no call"); return done(s); }
  send(o, &c); say("sent %d %.1f", command, c.value); return done(s);
}
