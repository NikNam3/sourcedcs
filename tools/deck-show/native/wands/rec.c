// Goes in after mail.c (build.sh). Records what the server sends about its crew, and sends one recorded message again (changed). Never run on the server.
// Recording: the network object (Inter.dll globalWorldNet) gets a copy of its own function table in which only "send" (slot 5) is ours: note the message, then DCS's own send. One 8-byte write in the server's memory, undone by rec(0).
typedef void (*Send)(void *, unsigned long long, void *, void *);
static struct { double t; unsigned who; int id, size; unsigned char b[240]; } tape[4096]; static volatile LONG taped; // ponytail: 4096 messages, then it stops noting
static unsigned char wanted[0x2000]; static int known[64]; static const char *knownAs[64]; static int knownN;
static void *ourTable[0x401], **hisTable, **hisNet; static Send hisSend;
static int mailBytes(char *msg, unsigned char *to, int most) { // the message's text: pieces, each next +8, from +0x28, to +0x30
  int n = 0; char *c, *a, *e; if (!readAt(msg + 0x28, &c, 8)) return -1;
  for (int i = 0; c && i < 64; i++) { if (!readAt(c + 0x28, &a, 8) || !readAt(c + 0x30, &e, 8) || e < a || e - a > 0x10000) return -1; int l = e - a, k = l < most - n ? l : most - n; if (k > 0 && !readAt(a, to + n, k)) return -1; n += l; if (!readAt(c + 8, &c, 8)) return -1; } return n;
}
static double modelNow(void) { HMODULE a = GetModuleHandleA("animator.dll"); double (*now)(void) = a ? (void *)GetProcAddress(a, "?get_model_time@Animator@@YANXZ") : 0; return now ? now() : 0; }
static void ourSend(void *net, unsigned long long who, void *ptr, void *r9) {
  char *m = 0; int id = -1; if (readAt(ptr, &m, 8) && m && readAt(m + 4, &id, 4) && id > 0 && id < 0x2000 && wanted[id] && taped < 4096) { LONG i = InterlockedIncrement(&taped) - 1; if (i < 4096) { tape[i].t = modelNow(); tape[i].who = who; tape[i].size = mailBytes(m, tape[i].b, 240); tape[i].id = id; } } // number last: 0 = not ready
  hisSend(net, who, ptr, r9);
}
static int findKnown(Mails *m) { // every crew receiver Flight.dll exports, with its message number
  char *f = (char *)GetModuleHandleA("Flight.dll"); int pe, dir; if (!f || !m) return 0; if (knownN) return knownN; pe = *(int *)(f + 0x3c); dir = *(int *)(f + pe + 24 + 112); if (!dir) return 0;
  int *d = (int *)(f + dir), count = d[6], *names = (int *)(f + d[8]);
  for (int i = 0; i < count && knownN < 64; i++) { const char *n = f + names[i]; if (strncmp(n, "?proc", 5) || !strstr(n, "Crew") || !strstr(n, "@wAirbase@@")) continue; int id = mailFor(m, (void *)GetProcAddress((HMODULE)f, n)); if (id > 0 && id < 0x2000) { known[knownN] = id; knownAs[knownN++] = n; wanted[id] = 1; } }
  for (int id = 1; id < 0x2000 && knownN < 64; id++) { char b[64] = ""; const char *q; if (!wanted[id] && (q = mailName(m, id)) && *q && readAt(q, b, 32) && (b[63] = 0, strstr(b, "Crew"))) { known[knownN] = id; knownAs[knownN++] = q; wanted[id] = 1; } } return knownN; // or by DCS's own name for it
}
static void **netNow(void) { HMODULE in = GetModuleHandleA("Inter.dll"); void ***at = in ? (void ***)GetProcAddress(in, "?globalWorldNet@@3PEAVIWorldNet@@EA") : 0, **net = 0; return at && readAt(at, &net, 8) && isPointer(net) ? net : 0; }
static int l_rec(lua_State *s) { // 1 = start, 0 = stop, 2 = only tell
  at = 0; out[0] = 0; int w = (int)lua.tonumber(s, 1); void **net = netNow(), **t = 0; int n = findKnown(mailServer()); if (!net || !readAt(net, &t, 8) || !n) { say("no network or no crew messages %d", n); return done(s); }
  if (w == 1 && t != ourTable + 1) { int k = 0; memset(ourTable, 0, sizeof ourTable); while (k < 0x401 && readAt(t - 1 + k, ourTable + k, 8)) k++; if (k < 0x20) { say("table too short"); return done(s); }
    hisSend = (Send)ourTable[6]; ourTable[6] = (void *)ourSend; hisTable = t; hisNet = net; taped = 0; memset(tape, 0, sizeof tape); MemoryBarrier(); InterlockedExchangePointer((void *volatile *)net, ourTable + 1); }
  if (w == 0 && t == ourTable + 1 && net == hisNet) InterlockedExchangePointer((void *volatile *)net, hisTable);
  readAt(net, &t, 8); say("recording %d noted %ld ", t == ourTable + 1, taped); for (int i = 0; i < n; i++) say("| %x %s ", known[i], knownAs[i]); return done(s);
}
static int l_tape(lua_State *s) { // from message number: time, to whom, message number, bytes
  at = 0; out[0] = 0; int i = (int)lua.tonumber(s, 1), n = taped < 4096 ? taped : 4096; say("%d ", n);
  for (; i < n && at < sizeof out - 700 && tape[i].id; i++) { say("| %d %.2f %u %x %d ", i, tape[i].t, tape[i].who, tape[i].id, tape[i].size); for (int k = 0; k < tape[i].size && k < 240; k++) say("%02x", tape[i].b[k]); say(" "); } return done(s);
}
static char *makeMail(int id, int flags, const unsigned char *b, int n) { // as receiveCommandFromStationHQ in Transport.dll does; byte by byte gives the same bits
  HMODULE e = GetModuleHandleA("edCore.dll"); void *(*alloc)(int, size_t) = (void *)GetProcAddress(e, "?mem_alloc@Mail@@YAPEAXW4AllocType@1@_K@Z"); void (*open)(void *, void *) = (void *)GetProcAddress(e, "??0Writer@Mail@@QEAA@AEBVMessage@1@@Z"), (*close)(void *) = (void *)GetProcAddress(e, "??1Writer@Mail@@UEAA@XZ"); char *m;
  if (!alloc || !open || !close || !(m = alloc(2, 0x48))) return 0; memset(m, 0, 0x48); *(int *)m = 1; *(int *)(m + 4) = id; *(int *)(m + 8) = flags; void *msg[2] = { m, 0 }; static __attribute__((aligned(16))) char w[0x100]; memset(w, 0, sizeof w);
  open(w, msg); void (*put)(void *, void *, int) = (*(void ***)w)[1]; for (int i = 0; i < n; i++) { unsigned char v = b[i]; put(w, &v, 8); } close(w); return m; // ponytail: our one count is never given back, 72 bytes and the text a message
}
static int l_again(lua_State *s) { // ship, message number, bytes as hex, 1 = send (0 = only build it and read it back): to every player, not to the server itself
  at = 0; out[0] = 0; const char *(*text)(lua_State *, int, size_t *) = (void *)GetProcAddress(GetModuleHandleA("lua.dll"), "lua_tolstring"); size_t l = 0; const char *h = text ? text(s, 3, &l) : 0; Mails *ms = mailServer(); int id = (int)lua.tonumber(s, 2), n = (int)l / 2; unsigned ship = U(s, 1); unsigned char b[240], back[240]; void **net = netNow(), **t = 0;
  if (!h || (l & 1) || n < 4 || n > 240 || !shipOf(ship) || !findKnown(ms) || id <= 0 || id >= 0x2000 || !wanted[id] || !net || !readAt(net, &t, 8)) { say("no"); return done(s); }
  for (int i = 0; i < n; i++) { unsigned v; if (sscanf(h + 2 * i, "%2x", &v) != 1) { say("not hex"); return done(s); } b[i] = v; } if (((unsigned)b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) != ship) { say("not for this ship"); return done(s); }
  int flags = ((int (*)(void *, unsigned, int))ms->table[4])(ms, id, 0); char *m = makeMail(id, flags, b, n); int k = m ? mailBytes(m, back, 240) : -1; if (k != n || memcmp(b, back, n)) { say("built wrong %d of %d", k, n); return done(s); } say("message %x flags %x, %d bytes, built and read back right", id, flags, n);
  if (lua.tonumber(s, 4) != 1 || !(((char (*)(void *))t[1])(net) & 1)) return done(s); void *msg[2] = { m, 0 }; ((Send)t[5])(net, 0, msg, 0); say(", sent"); return done(s);
}
