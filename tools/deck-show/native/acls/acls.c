// --- ACLS: the ship tower's own object for it. Added onto ../showsign.c by build.sh. `acls` and `record` only read.
#include "keys.h"
#define ACLS_AT 0x538     // in the tower; Transport.dll's wAirService::controlSecondaryService hands this pointer to ACLS::updateACLS
#define ACLS_ON 0x30      // a byte there: ActivateACLS was given (woShip::activateACLS)
#define ACLS_NEXT 0x20    // a double: when it works next
#define ACLS_BYTES 0x90   // looked at, not its size: that is not known
#define NO_MESSAGE 4000   // what Transport.dll itself hands to setClientStatus where nothing is to be said

static char *aclsOf(char *tower) { // only an object whose table is DCS's own table of ACLS
  char *a; void *table, *want = fn("??_7ACLS@@6B@");
  return tower && want && readAt(tower + ACLS_AT, &a, sizeof a) && isPointer(a) && readAt(a, &table, sizeof table) && table == want ? a : 0;
}
static Node *recordOf(char *tower, unsigned id) { // the tower's record: its first number is 0 for an aircraft, its second the id, as Transport.dll reads it
  Node *e = tower ? entryAt(tower, id) : 0; int first; unsigned second;
  return e && readAt(e->data, &first, 4) && readAt(e->data + 4, &second, 4) && first == 0 && second == id ? e : 0;
}
static void sayAcls(char *a) {
  unsigned char on = 0; double nextAt = 0; unsigned keys[32]; char *p;
  readAt(a + ACLS_ON, &on, 1); readAt(a + ACLS_NEXT, &nextAt, 8); say("on %d next %.1f", on, nextAt);
  for (int o = 8; o < ACLS_BYTES; o += 8) { int n = keysAt(a + o, keys, 32); if (n < 0) continue; say(" | map %x (%d)", o, n); for (int i = 0; i < n && i < 32; i++) say(" %u", keys[i]); }
  say(" | own"); words(a + 8, ACLS_BYTES - 8);
  for (int o = 8; o < ACLS_BYTES; o += 8) { HMODULE in = 0; if (!readAt(a + o, &p, 8) || !isPointer(p) || keysAt(a + o, keys, 32) >= 0) continue;
    if (GetModuleHandleExA(6, p, &in) && in) continue; say(" | at %x", o); words(p, 0x60); }
}
static int l_acls(lua_State *s) { // ship [, id]: reads only
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)), *a = aclsOf(t); if (!t || !a) { say(t ? "no ACLS" : "no tower"); return done(s); }
  say("case %d status %d record %d | ", caseNow(t), statusOf(entryAt(t, U(s, 2))), recordOf(t, U(s, 2)) != 0); sayAcls(a); return done(s);
}
static int aclsCall(lua_State *s, const char *name, int needsRecord) {
  at = 0; out[0] = 0; unsigned id = U(s, 2); char *t = shipTower(U(s, 1)), *a = aclsOf(t); unsigned char on = 0;
  void (*call)(void *, unsigned) = fn(name);
  if (!t || !a || !call) { say("no: not as expected"); return done(s); }
  if (!movingObject(id)) { say("no: no such aircraft"); return done(s); }
  if (needsRecord && (!readAt(a + ACLS_ON, &on, 1) || on != 1)) { say("no: her ACLS is off"); return done(s); }
  if (needsRecord && !recordOf(t, id) && lua.tonumber(s, 3) != 1) { say("no: the tower has no record of it"); return done(s); }
  call(a, id); say("called, status %d", statusOf(entryAt(t, id))); return done(s);
}
static int l_lock(lua_State *s) { return aclsCall(s, "?lockByACLS@ACLS@@QEAAXI@Z", 1); } // ship, id [, 1 = also without a record: only on a DCS that may crash]
static int l_unlock(lua_State *s) { return aclsCall(s, "?freeClient@ACLS@@QEAAXI@Z", 0); } // ship, id
static int l_landing(lua_State *s) { // ship, id, 17 to 20 or 0: the record's status by the function that Transport.dll itself uses, which is to tell the clients too
  at = 0; out[0] = 0; char *t = shipTower(U(s, 1)); Node *e = recordOf(t, U(s, 2)); int want = (int)lua.tonumber(s, 3), was = statusOf(e);
  void (*set)(void *, void *, int, int) = fn("?setClientStatus@woATC@@MEAAXAEAUClientData@@W4ClientStatus@@W4wMsg@@@Z");
  if (!e || !set || !movingObject(U(s, 2)) || (want != 0 && (want < 17 || want > 20))) { say("no"); return done(s); }
  if ((was > 0 && was < 15) || (was >= 21 && was <= 23)) { say("no: it is on deck (%d)", was); return done(s); }
  set(t, e->data, want, NO_MESSAGE); say("%d -> %d", was, statusOf(entryAt(t, U(s, 2)))); return done(s);
}
