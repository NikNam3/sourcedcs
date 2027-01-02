// rec.c against DCS's real edCore.dll, in Wine (test.sh): what it notes, what it sends, and that the object is left as it was
#include <windows.h>
#include <stdio.h>
#include <stdarg.h>
#include "memory.h"
typedef struct lua_State lua_State; static double num[8]; static const char *str; static double tonumber(lua_State *s, int i) { return num[i]; } static struct { double (*tonumber)(lua_State *, int); } lua = { tonumber };
__declspec(dllexport) const char *dummy;
static char out[60000]; static size_t at; static void say(const char *f, ...) { va_list a; va_start(a, f); int n = vsnprintf(out + at, sizeof out - at, f, a); va_end(a); if (n > 0) at += n; }
static int done(lua_State *s) { return 1; } static unsigned U(lua_State *s, int i) { return (unsigned)num[i]; }
static void *fn(const char *n) { return (void *)GetProcAddress(GetModuleHandleA("Flight.dll"), n); }
static char *shipOf(unsigned i) { return i == 16777473 ? "ship" : 0; } static char *asClass(char *a, const char *b) { return 0; } static int className(void *a, char *b) { return 0; } static void *crewEnv(unsigned i) { return 0; } static int crewList(void *e, char **m, int n) { return 0; }
#include "mail.c"
#include "rec.c"
static int sent, sentWho, sentSize; static unsigned char sentBytes[240]; static void *sentNet;
static void realSend(void *net, unsigned who, void **p) { sent++; sentNet = net; sentWho = who; sentSize = mailBytes(*p, sentBytes, 240); }
static char yes(void *n) { return 1; }
#define CHECK(x) do { if (!(x)) { printf("FAILED line %d: %s | %s\n", __LINE__, #x, out); return 1; } } while (0)
int main(void) {
  setvbuf(stdout, 0, _IONBF, 0); CHECK(LoadLibraryA("lua.dll")); CHECK(LoadLibraryA("Flight.dll")); HMODULE in = LoadLibraryA("Inter.dll"), e = LoadLibraryA("edCore.dll"); CHECK(in); if (!e) printf("edCore %lu\n", GetLastError()); CHECK(e);
  static void *table[0x60]; for (int i = 0; i < 0x60; i++) table[i] = (void *)yes; table[6] = (void *)realSend; void *net[4] = { table + 1 }; *(void ***)GetProcAddress(in, "?globalWorldNet@@3PEAVIWorldNet@@EA") = net;
  Mails *m = mailServer(); CHECK(m); static struct { void **vt; int ref, id; int flags, pad; void *name, *f, *adj; } h[3]; static void *hv[4] = { (void *)yes, (void *)yes };
  const char *fs[3] = { NETEVENT, "?procCrewAssignAircraft@wAirbase@@QEAAXIE_NAEBUInfo@Mail@@@Z", "?procOther@wAirbase@@QEAAXXZ" };
  for (int i = 0; i < 3; i++) { h[i].vt = hv; h[i].ref = 5; h[i].id = 0x1432 + i; h[i].flags = 0x8000; h[i].f = fn(fs[i]); CHECK(h[i].f); void *p[2] = { h + i, 0 }; ((void *(*)(void *, void *))m->table[1])(m, p); }
  CHECK(mailFor(m, fn(NETEVENT)) == 0x1432);
  num[1] = 1; l_rec(0); CHECK(strstr(out, "recording 1")); CHECK(net[0] == ourTable + 1); CHECK(strstr(out, "1433 ?procCrewAssign")); CHECK(!strstr(out, "procOther"));
  unsigned char a[9] = { 1, 0, 1, 1, 0, 10, 6, 0x80, 7 }; char *x = makeMail(0x1432, 0x8000, a, 7); void *p[2] = { x, 0 }; (*(Send **)net)[5](net, 3, p, 0); CHECK(sent == 1 && sentWho == 3 && sentNet == net && sentSize == 7 && !memcmp(sentBytes, a, 7));
  x = makeMail(0x1434, 0x8000, a, 7); p[0] = x; (*(Send **)net)[5](net, 0, p, 0); CHECK(sent == 2 && taped == 1);
  // as DCS writes it: ship 32 bits, then three times 8; the same bytes must come out
  { void (*open)(void *, void *) = (void *)GetProcAddress(e, "??0Writer@Mail@@QEAA@AEBVMessage@1@@Z"), (*close)(void *) = (void *)GetProcAddress(e, "??1Writer@Mail@@UEAA@XZ"); static char w[0x100]; x = makeMail(0x1432, 0x8000, a, 0); p[0] = x; open(w, p); void (*put)(void *, void *, int) = (*(void ***)w)[1]; unsigned ship = 16777473; put(w, &ship, 32); put(w, a + 4, 8); put(w, a + 5, 8); put(w, a + 6, 8); close(w); (*(Send **)net)[5](net, 0, p, 0); }
  num[1] = 0; l_tape(0); puts(out); CHECK(taped == 2 && !memcmp(tape[1].b, tape[0].b, 7) && tape[1].size == 7);
  num[1] = 16777473; num[2] = 0x1433; num[4] = 0; str = "01000101000a06"; l_again(0); CHECK(strstr(out, "read back right") && sent == 3); num[4] = 1; l_again(0); CHECK(strstr(out, "sent") && sent == 4 && sentWho == 0 && !memcmp(sentBytes, a, 7));
  str = "01000102000a06"; l_again(0); CHECK(strstr(out, "not for this ship") && sent == 4); num[2] = 0x1434; l_again(0); CHECK(!strcmp(out, "no") && sent == 4);
  num[1] = 0; l_rec(0); CHECK(net[0] == table + 1 && strstr(out, "recording 0")); puts("all right"); return 0;
}
