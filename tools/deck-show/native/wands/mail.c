// Goes in after wands.c (build.sh). What DCS sends about the crew, by DCS's own list of messages, and one crew message of our own. Never run.
// edCore.dll of 2026-12-11 (read on 2027-01-01): Mail::ServerImpl table 1801a3e10: 4 flags(id, else), 5 name(id, else), 6 statistics(id, to). Statistics: +0 count, +0x28 bytes, counted when a message is handled HERE.
typedef struct { void **table; } Mails;
static Mails *mailServer(void) {
  char *e = (char *)GetModuleHandleA("edCore.dll"); Mails **v = e ? (Mails **)GetProcAddress((HMODULE)e, "?globalMail@@3PEAVServer@Mail@@EA") : 0, *m = 0; void *t = 0, *f = 0;
  return v && readAt(v, &m, 8) && isPointer(m) && readAt(m, &t, 8) && (char *)t == e + 0x1a3e10 && readAt((char *)t + 40, &f, 8) && (char *)f == e + 0x88100 ? m : 0;
}
static const char *mailName(Mails *m, int id) { return ((const char *(*)(void *, unsigned, const char *))m->table[5])(m, id, ""); }
// DCS may register a message without a name, so it is also known by the function that receives it. List at +0x40: next +0, number +0x10, receiver +0x18; receiver: number +0xc, function +0x20
static int mailFor(Mails *m, void *receiver) {
  char *end = 0, *n = 0, *h; if (!m || !receiver || !readAt((char *)m + 0x40, &end, 8) || !isPointer(end) || !readAt(end, &n, 8)) return 0;
  for (int i = 0; i < 0x2000 && n != end && isPointer(n); i++) { int id = 0, id2 = -1; void *f = 0; if (readAt(n + 0x10, &id, 4) && readAt(n + 0x18, &h, 8) && isPointer(h) && readAt(h + 0xc, &id2, 4) && id == id2 && readAt(h + 0x20, &f, 8) && f == receiver) return id; if (!readAt(n, &n, 8)) return 0; } return 0;
}
#define NETEVENT "?procMsgCrewNetEvent@wAirbase@@QEAAXEEEAEBUInfo@Mail@@@Z"
static int l_mails(lua_State *s) { // reads only: number, name, how often handled here, bytes, of every crew message
  at = 0; out[0] = 0; Mails *m = mailServer(); if (!m) { say("no list, or another edCore.dll"); return done(s); }
  static const char *const known[] = { NETEVENT, "?procCrewMoveMember@wAirbase@@QEAAXEMEVVec4f@osg@@0AEBUInfo@Mail@@@Z", "?procCrewMoveMemberStopAnim@wAirbase@@QEAAXEMEAEBV?$basic_string@D@ed@@VVec2f@osg@@AEBUInfo@Mail@@@Z", "?procCrewMoveMemberFinalPos@wAirbase@@QEAAXEEVVec4f@osg@@AEBUInfo@Mail@@@Z", "?procCrewAssignAircraft@wAirbase@@QEAAXIE_NAEBUInfo@Mail@@@Z", "?procMsgTakeoffCrewTaskState@wAirbase@@QEAAXVReader@Mail@@AEBUInfo@3@@Z", "?procSyncTakeoffCrew@wAirbase@@QEAAXVReader@Mail@@AEBUInfo@3@@Z", "?procSyncTakeoffCrewAddClient@wAirbase@@QEAAXIEEAEBUInfo@Mail@@@Z", "?procCrewSendFullState@wAirbase@@QEAAXEAEBUInfo@Mail@@@Z", "?procSyncCrewState@wAirbase@@QEAAXVReader@Mail@@AEBUInfo@3@@Z" };
  int ids[10]; for (int i = 0; i < 10; i++) ids[i] = mailFor(m, fn(known[i]));
  for (int id = 1; id < 0x1000; id++) { char n[80] = ""; const char *p = mailName(m, id); if (p && *p && !readAt(p, n, 79)) readAt(p, n, 40); n[79] = 0; for (int i = 0; i < 10; i++) if (ids[i] == id && !strstr(n, "rew")) { strncpy(n, known[i] + 1, 40); n[40] = 0; } for (char *c = n; *c; c++) if (*c == ' ') *c = '_'; if (!strstr(n, "rew")) continue;
    unsigned long long st[12] = { 0 }; ((char (*)(void *, unsigned, void *))m->table[6])(m, id, st); say("| %x %s %llu %llu ", id, n, st[0], st[5]); } return done(s);
}
static void *takeoffCrew(char *w) { void *(*get)(void *) = fn("?get_takeoff_carrier_crew@wGroundCrewOwner@@QEAAPEAVwTakeoffCrew@@XZ"); return w && get ? get(w) : 0; }
static int crewNumber(char *ship, void *crew) { // the number a message names a crew by: DCS's own look-up, asked the other way round
  char *base = asClass(ship, ".?AVwAirbase@@"); void *(*get)(void *, unsigned char) = fn("?_get_crew@wAirbase@@IEAAPEAVCrewBehavior@@E@Z"); if (!base || !get || !crew) return -1;
  for (int i = 0; i < 6; i++) { char *c = get(base, i); if (c && (c == crew || asClass(c, ".?AVwTakeoffCrew@@") == crew)) return i; } return -1;
}
static int l_states(lua_State *s) { // ship, reads only: every man: wands (as lit), last event +0x28 and +0x29, changed mark +0x70, time of his last change, and the taxi crew's number
  at = 0; out[0] = 0; static char *m[96]; char *o = shipOf(U(s, 1)); int n = crewList(crewEnv(U(s, 1)), m, 96); if (!o || (n != 24 && n != 50)) { say("no %d", n); return done(s); }
  HMODULE a = GetModuleHandleA("animator.dll"); double (*now)(void) = a ? (void *)GetProcAddress(a, "?get_model_time@Animator@@YANXZ") : 0; say("now %.1f taxi crew %d ", now ? now() : 0, crewNumber(o, takeoffCrew(asClass(o, ".?AVwGroundCrewOwner@@"))));
  for (int i = 0; i < n; i++) { unsigned char b[0x74]; float t; char c[48], *q, *e, *x; if (!readAt(m[i] + 0x948, b, sizeof b) || !readAt(m[i] + 0x458, &q, 8) || !readAt(m[i] + 0x460, &e, 8) || e < q || e - q > 0x100) continue; memcpy(&t, b + 4, 4); say("| %d %d ev %d %d new %d t %.1f ", i, b[0], b[0x28], b[0x29], b[0x70], t);
    for (; q < e; q += 8) { unsigned char shown; float lit; if (!readAt(q, &x, 8) || !isPointer(x) || !className(x, c) || !readAt(x + 0x88, &shown, 1)) break; if (strstr(c, "GPUAttachment") && readAt(x + 0xa4, &lit, 4)) say("%s", !shown || lit < 0 ? "-" : lit >= 0.5f ? "L" : "u"); else if (strstr(c, "LightAttachment") && shown) say("*"); } say(" "); } return done(s);
}
static int l_event(lua_State *s) { // ship, crew number, member number (his own, not his place in the list), event, 1 = send (0 only tells): DCS's "crew event" message, to every player, not to the server itself. Built as Transport.dll builds its own (receiveCommandFromStationHQ)
  at = 0; out[0] = 0; char *o = shipOf(U(s, 1)); int p[3] = { (int)lua.tonumber(s, 2), (int)lua.tonumber(s, 3), (int)lua.tonumber(s, 4) }, id; unsigned ship = 0; Mails *m = mailServer(); id = mailFor(m, fn(NETEVENT));
  for (int i = 1; m && i < 0x1000 && !id; i++) { char n[64] = ""; const char *q = mailName(m, i); if (q && *q && readAt(q, n, 40) && strstr(n, "procMsgCrewNetEvent")) id = i; }
  HMODULE e = GetModuleHandleA("edCore.dll"), in = GetModuleHandleA("Inter.dll"); void *(*alloc)(int, size_t) = (void *)GetProcAddress(e, "?mem_alloc@Mail@@YAPEAXW4AllocType@1@_K@Z"); void (*open)(void *, void *) = (void *)GetProcAddress(e, "??0Writer@Mail@@QEAA@AEBVMessage@1@@Z"), (*close)(void *) = (void *)GetProcAddress(e, "??1Writer@Mail@@UEAA@XZ");
  void ***netAt = in ? (void ***)GetProcAddress(in, "?globalWorldNet@@3PEAVIWorldNet@@EA") : 0, **net = 0, **nt = 0; int flags = id ? ((int (*)(void *, unsigned, int))m->table[4])(m, id, 0) : 0;
  say("message %x flags %x ", id, flags); if (!o || !id || flags != 0x8000 || !alloc || !open || !close || !readAt(netAt, &net, 8) || !isPointer(net) || !readAt(net, &nt, 8) || !readAt(o + 0x1c, &ship, 4) || ship != U(s, 1)) { say("not as expected"); return done(s); }
  for (int i = 0; i < 3; i++) if (p[i] < 0 || p[i] > 49) { say("no"); return done(s); } int active = ((char (*)(void *))nt[1])(net) & 1; say("crew %d member %d event %d net %d", p[0], p[1], p[2], active); if (lua.tonumber(s, 5) != 1 || !active) return done(s);
  char *b = alloc(2, 0x48); if (!b) return done(s); memset(b, 0, 0x48); *(int *)b = 1; *(int *)(b + 4) = id; *(int *)(b + 8) = flags; // ponytail: our one count on it is never given back, 72 bytes and its text a message
  void *msg[2] = { b, 0 }; static __attribute__((aligned(16))) char w[0x100]; memset(w, 0, sizeof w); open(w, msg); void (*put)(void *, void *, int) = (*(void ***)w)[1]; put(w, &ship, 32); for (int i = 0; i < 3; i++) { unsigned char v = p[i]; put(w, &v, 8); } close(w);
  ((void (*)(void *, unsigned, void *))nt[5])(net, 0, msg); say(" sent"); return done(s);
}
