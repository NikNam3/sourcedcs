// An AI helicopter's physics is EagleFM::AIFM::AIHelicopterFM of AIFM.dll, which holds a pointer to an EagleFM::DynamicBody: its place and speed there are what
// the next step starts from. Where the offsets are is read from AIFM.dll's own small functions at run time; which way leads from the unit to its physics is
// searched, by class. Nothing is written before the class and the place have been looked at again in that same call.
#include "helo.h"
#include "aircraft.h"
#include "memory.h"
#include <math.h>
#include <stdio.h>
#include <stdarg.h>

const float *lastPosition4(void *o); // tower-trial/aircraft.c

#define NEAR_M 5.0      // the probe takes a triple so near the helicopter for its place
#define GUARD_M 10.0    // and nothing is written where it is farther away than this
#define NUDGE_M 0.5
#define PACE_MS 60.0
#define READS 60000     // the probe stops there, so the simulation does not stand still for long
#define HELO_CLASS ".?AVAIHelicopterFM@AIFM@EagleFM@@"
#define BODY_BYTES 0x378 // what AIFM.dll allocates for a DynamicBody
#define OWNER 0x18

static int bodyAt, placeAt, paceAt, freezeAt; // in the physics, in its body, in its body, in the physics
static void (*setFreeze)(void *, int);
static void (*setPositionState)(void *, const double *, const double *, float, float, float);
static double (*getYaw)(void *), (*getPitch)(void *), (*getRoll)(void *);
static int isOpen;
static int reads;

// wider than memory.h's isPointer: the tables of functions lie in DCS's modules, above its limit
static int isHere(const void *p) { return (size_t)p > 0x10000 && (size_t)p < 0x7fffffff0000ull && !((size_t)p & 7); }
static int rd(const void *from, void *to, size_t n) { reads++; return readAt(from, to, n); }

// ---- text
static char text[24000];
static int used;
static void say(const char *f, ...) {
  va_list a; va_start(a, f);
  int n = vsnprintf(text + used, sizeof text - (size_t)used, f, a);
  va_end(a);
  if (n > 0) used = used + n < (int)sizeof text ? used + n : (int)sizeof text - 1;
}

// ---- classes, by what the compiler leaves beside each table of functions
typedef struct { char *table; int isHelo; char name[72]; } Class;
static Class classes[2048];

static Class *classOf(char *table) { // 0 when that is no such table
  if (!isHere(table)) return 0;
  unsigned slot = (unsigned)((size_t)table >> 3) * 2654435761u >> 21;
  Class *c = classes + slot;
  if (c->table == table) return c->name[0] ? c : 0;
  memset(c, 0, sizeof *c);
  c->table = table;
  char *type; unsigned h[6], tree[4]; HMODULE of = 0;
  if (!rd(table - 8, &type, 8) || !rd(type, h, sizeof h) || h[0] != 1) return 0;
  if (!GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, table, &of)) return 0;
  char *base = (char *)of, name[72] = "";
  if (type != base + h[5] || !rd(base + h[3] + 16, name, sizeof name - 1) || memcmp(name, ".?A", 3)) return 0;
  if (rd(base + h[4], tree, sizeof tree)) for (unsigned i = 0; i < tree[2] && i < 40; i++) {
    unsigned rva, td; char is[sizeof HELO_CLASS];
    if (rd(base + tree[3] + 4 * i, &rva, 4) && rd(base + rva, &td, 4) && rd(base + td + 16, is, sizeof is) && !memcmp(is, HELO_CLASS, sizeof is)) c->isHelo = 1;
  }
  memcpy(c->name, name, sizeof name);
  return c;
}
static Class *classAt(char *object) { char *table; return rd(object, &table, 8) ? classOf(table) : 0; }

// ---- ways: from the unit, follow the pointer at each of the first n-1 offsets, then add the last
typedef struct { int n, at[5]; } Way;
typedef struct { Way way; int isFloat, isDead, checked; char *table; } Spot; // after `checked` pointers of its way there is an object with that table
#define SPOTS 160
typedef struct {
  unsigned id; char *unit; Way fm; char *fmTable; int fms;
  Spot spots[SPOTS]; int count, chosen[4], chosenCount;
} Found;
static Found found[6];

static Found *foundOf(unsigned id) { for (int i = 0; i < 6; i++) if (found[i].unit && found[i].id == id) return found + i; return 0; }

static char *follow(char *p, const Way *w, char *table, int checked) { // 0 when the way is not there any more
  char *is;
  for (int i = 0; ; i++) {
    if (table && i == checked && (!rd(p, &is, 8) || is != table)) return 0;
    if (i == w->n - 1) return p + w->at[i];
    if (!rd(p + w->at[i], &p, 8) || !isHere(p)) return 0;
  }
}
static int triple(const char *p, int isFloat, double v[3]) {
  float f[3];
  if (!isFloat) { if (!rd(p, v, 24)) return 0; }
  else { if (!rd(p, f, 12)) return 0; for (int i = 0; i < 3; i++) v[i] = f[i]; }
  return isfinite(v[0]) && isfinite(v[1]) && isfinite(v[2]);
}
static double apart(const double a[3], const double b[3]) {
  double m = 0; for (int i = 0; i < 3; i++) { double d = fabs(a[i] - b[i]); if (!(d <= m)) m = d; } return m;
}
static void seenOf(char *unit, double at[3]) { const float *f = lastPosition4(unit); for (int i = 0; i < 3; i++) at[i] = f[12 + i]; }
static void sayWay(const Way *w) { for (int i = 0; i < w->n; i++) say("%s%x", i ? ">" : "", w->at[i]); }
static Way longer(const Way *w, int at) { Way l = *w; l.at[l.n++] = at; return l; }

// ---- the search
typedef struct { char *p; Way way; int onlyFm; } Task; // `way` leads to the pointer: its last offset is where that lies
#define TASKS 6000
static Task tasks[TASKS];
static int taskCount;
static char *met[16384];
static int isNew(char *p) {
  unsigned i = (unsigned)((size_t)p >> 3) * 2654435761u >> 18;
  for (int k = 0; k < 64; k++, i = (i + 1) & 16383) { if (met[i] == p) return 0; if (!met[i]) { met[i] = p; return 1; } }
  return 0;
}
static void addSpot(Found *f, Way way, int isFloat, char *table, int checked) {
  if (f->count < SPOTS) f->spots[f->count++] = (Spot){ way, isFloat, 0, checked, table };
}

static char *bodyOf(char *fm) { char *b; return fm && rd(fm + bodyAt, &b, 8) && isHere(b) ? b : 0; }

static void meetFm(Found *f, char *fm, Way way, const double seen[3]) { // `way` leads to the physics itself
  double at[3];
  char *body = isOpen ? bodyOf(fm) : 0, *table;
  say("  physics "); sayWay(&way);
  if (!body || !triple(body + placeAt, 0, at) || !rd(fm, &table, 8)) { say(" unreadable\n"); return; }
  double d = apart(at, seen);
  say(" place off by %.2f %.2f %.2f%s\n", at[0] - seen[0], at[1] - seen[1], at[2] - seen[2], d < GUARD_M ? "" : " (another's)");
  if (!(d < GUARD_M)) return;
  if (!f->fms++) { f->fm = way; f->fmTable = table; }
}

static void scan(Found *f, char *p, int size, Way way, int depth, int onlyFm, const double seen[3]) { // `way` leads to p
  static char b[0x3000];
  int have = 0;
  char *table = 0;
  while (have < size && rd(p + have, b + have, 0x200)) have += 0x200;
  if (have >= 8) memcpy(&table, b, 8);
  if (!classOf(table)) table = 0;
  for (int i = 0; i + 8 <= have; i += 4) {
    Way here = way; here.at[here.n - 1] += i;
    if (!onlyFm) {
      float s[3]; double v[3];
      if (i + 12 <= have) { memcpy(s, b + i, 12); double w[3] = { s[0], s[1], s[2] }; if (apart(w, seen) < NEAR_M) addSpot(f, here, 1, table, way.n - 1); }
      if (!(i & 7) && i + 24 <= have) { memcpy(v, b + i, 24); if (apart(v, seen) < NEAR_M) addSpot(f, here, 0, table, way.n - 1); }
    }
    if (i & 7) continue;
    char *q; memcpy(&q, b + i, 8);
    if (i && classOf(q) && classOf(q)->isHelo) meetFm(f, p + i, here, seen); // it may lie inside the unit
    else if (depth < 2 && isHere(q) && taskCount < TASKS && isNew(q)) tasks[taskCount++] = (Task){ q, here, onlyFm };
  }
}

static void sayList(Found *f, double most) {
  double seen[3], v[3];
  seenOf(f->unit, seen);
  for (int i = 0; i < f->count; i++) {
    Spot *s = f->spots + i;
    if (s->isDead) continue;
    char *p = follow(f->unit, &s->way, s->table, s->checked);
    if (!p || !triple(p, s->isFloat, v) || (most > 0 && apart(v, seen) > most)) { s->isDead = 1; continue; }
    int isChosen = 0; for (int k = 0; k < f->chosenCount; k++) if (f->chosen[k] == i) isChosen = 1;
    Class *c = classOf(s->table);
    say("%s#%d ", isChosen ? "*" : "", i); sayWay(&s->way);
    say(" %s %s %.2f %.2f %.2f\n", s->isFloat ? "f" : "d", c ? c->name : "-", v[0] - seen[0], v[1] - seen[1], v[2] - seen[2]);
  }
}

const char *heloProbe(unsigned id) {
  used = 0; text[0] = 0; reads = 0;
  char *unit = movingObject(id);
  if (!unit) { say("no such unit"); return text; }
  Found *f = foundOf(id);
  if (!f) { static int next; f = found + next; next = (next + 1) % 6; }
  memset(f, 0, sizeof *f); memset(met, 0, sizeof met); memset(classes, 0, sizeof classes); taskCount = 0;
  f->id = id; f->unit = unit;
  double seen[3]; seenOf(unit, seen);
  Class *c = classAt(unit);
  say("unit %u class %s at %.2f %.2f %.2f\n", id, c ? c->name : "(none)", seen[0], seen[1], seen[2]);
  if (!isOpen) say("  AIFM.dll is not as it was read: no physics, only the search\n");
  char *model; Class *m = rd(unit + 0xf00, &model, 8) && isHere(model) ? classAt(model) : 0;
  say("  at f00, where an aeroplane has its model: %s\n", m ? m->name : "no object");
  isNew(unit);
  scan(f, unit, 0x3000, (Way){ 1, { 0 } }, 0, 0, seen);
  // first the objects the unit points to, then what those point to; plain data only to find the physics behind it
  int done = 0;
  for (; done < taskCount && reads < READS; done++) {
    Task t = tasks[done];
    Way to = longer(&t.way, 0);
    Class *k = classAt(t.p);
    if (k && k->isHelo) { meetFm(f, t.p, to, seen); continue; }
    if (k && !t.onlyFm) scan(f, t.p, t.way.n == 1 ? 0x1000 : 0x800, to, t.way.n, 0, seen);
    else if (t.way.n == 1) scan(f, t.p, 0x400, to, 1, 1, seen);
  }
  say("  looked at %d of %d, %d reads%s\n", done, taskCount, reads, taskCount == TASKS ? ", list full" : "");
  if (f->fms) {
    char *fm = follow(unit, &f->fm, f->fmTable, f->fm.n - 1), *body = bodyOf(fm), *owner = 0;
    double v[3] = { 0 }, at[3]; int z = -1;
    if (body) {
      triple(body + paceAt, 0, v); rd(fm + freezeAt, &z, 4); rd(fm + OWNER, &owner, 8);
      Way place = f->fm; place.at[place.n - 1] += bodyAt; place = longer(&place, placeAt);
      Class *fc = classAt(fm), *bc = classAt(body);
      say("PHYSICS %s body %s speed %.2f %.2f %.2f freeze %d owner ", fc ? fc->name : "?", bc ? bc->name : "?", v[0], v[1], v[2], z);
      if (owner >= unit && owner < unit + 0x4000) say("unit+%x\n", (int)(owner - unit)); else say("elsewhere\n");
      triple(body + placeAt, 0, at);
      for (int i = 0; i + 24 <= BODY_BYTES; i += 4) for (int s = 0; s < 2; s++) { // the same place again in the body: then DCS may want both
        double w[3]; if ((i == placeAt && !s) || (!s && (i & 7)) || !triple(body + i, s, w) || apart(w, at) > 0.6) continue;
        say("  again in its body at %x, %s, off by %.3f %.3f %.3f\n", i, s ? "floats" : "doubles", w[0] - at[0], w[1] - at[1], w[2] - at[2]);
        Way same = place; same.at[same.n - 1] = i; addSpot(f, same, s, f->fmTable, f->fm.n - 1);
      }
      Spot s = { place, 0, 0, f->fm.n - 1, f->fmTable };
      if (f->count == SPOTS) f->count--;
      f->spots[f->count++] = s;
      if (f->fms == 1) { f->chosen[0] = f->count - 1; f->chosenCount = 1; }
    }
  }
  if (!f->chosenCount) say("NOTHING CHOSEN: %s\n", f->fms > 1 ? "more than one physics fits" : "no physics of the class AIHelicopterFM");
  sayList(f, 0);
  return text;
}

const char *heloWatch(unsigned id, double most) {
  used = 0; text[0] = 0;
  Found *f = foundOf(id);
  if (!f) say("not probed");
  else if (movingObject(id) != f->unit) { say("gone"); f->unit = 0; }
  else sayList(f, most);
  return text;
}

int heloChoose(unsigned id, const int *which, int n) {
  Found *f = foundOf(id);
  if (!f || n < 1 || n > 4) return 0;
  for (int i = 0; i < n; i++) if (which[i] < 0 || which[i] >= f->count || f->spots[which[i]].isDead) return 0;
  for (int i = 0; i < n; i++) f->chosen[i] = which[i];
  f->chosenCount = n;
  return 1;
}

// ---- writing
static int put(char *to, const void *from, size_t n) { SIZE_T got = 0; return WriteProcessMemory(GetCurrentProcess(), to, from, n, &got) && got == n; }

static Found *still(unsigned id, const char **why) {
  Found *f = foundOf(id);
  *why = !f ? "not probed" : movingObject(id) != f->unit ? "not the unit that was probed" : 0;
  return *why ? 0 : f;
}

static const char *few(const double v[3], double most) { for (int i = 0; i < 3; i++) if (!(fabs(v[i]) <= most)) return "too much at once"; return 0; }

const char *heloNudge(unsigned id, const double by[3]) {
  const char *why; Found *f = still(id, &why);
  char *to[4]; double at[4][3], seen[3];
  if (!f) return why;
  if ((why = few(by, NUDGE_M))) return why;
  if (!f->chosenCount) return "nothing chosen";
  seenOf(f->unit, seen);
  for (int k = 0; k < f->chosenCount; k++) { // all are looked at before the first is written
    Spot *s = f->spots + f->chosen[k];
    if (!(to[k] = follow(f->unit, &s->way, s->table, s->checked)) || !triple(to[k], s->isFloat, at[k])) return "the way is not there any more";
    if (!(apart(at[k], seen) < GUARD_M)) return "not its place any more";
  }
  for (int k = 0; k < f->chosenCount; k++) {
    double d[3]; float s[3];
    for (int i = 0; i < 3; i++) s[i] = (float)(d[i] = at[k][i] + by[i]);
    int isFloat = f->spots[f->chosen[k]].isFloat;
    if (!put(to[k], isFloat ? (void *)s : (void *)d, isFloat ? sizeof s : sizeof d)) return "not written";
  }
  return 0;
}

static char *physics(unsigned id, const char **why, char **body) { // looked at again: class, and that its place is the helicopter's
  Found *f = still(id, why);
  double at[3], seen[3];
  if (!f) return 0;
  *why = "no one physics found for it";
  if (f->fms != 1) return 0;
  char *fm = follow(f->unit, &f->fm, f->fmTable, f->fm.n - 1);
  *why = "the way is not there any more";
  if (!(*body = bodyOf(fm)) || !triple(*body + placeAt, 0, at)) return 0;
  seenOf(f->unit, seen);
  *why = "not its place any more";
  return apart(at, seen) < GUARD_M ? fm : 0;
}

const char *heloPace(unsigned id, const double v[3]) {
  const char *why; char *body; double now[3];
  if ((why = few(v, PACE_MS))) return why;
  if (!physics(id, &why, &body)) return why;
  if (!triple(body + paceAt, 0, now) || few(now, 150)) return "that is no speed";
  return put(body + paceAt, v, 24) ? 0 : "not written";
}

const char *heloFreeze(unsigned id, int state) {
  const char *why; char *body, *fm = physics(id, &why, &body); int is;
  if (!fm) return why;
  if (!setFreeze || (state != 0 && state != 1) || !rd(fm + freezeAt, &is, 4) || is < 0 || is > 1) return "DCS has it in another state";
  setFreeze(fm, state);
  return 0;
}

const char *heloPut(unsigned id, const double by[3], const double v[3]) {
  const char *why; char *body, *fm; double at[3], turn[3];
  if ((why = few(by, NUDGE_M)) || (why = few(v, PACE_MS))) return why;
  if (!(fm = physics(id, &why, &body))) return why;
  if (!setPositionState || !getYaw || !getPitch || !getRoll || !triple(body + placeAt, 0, at)) return "not offered";
  turn[0] = getYaw(fm); turn[1] = getPitch(fm); turn[2] = getRoll(fm);
  if (few(turn, 7)) return "those are no angles";
  for (int i = 0; i < 3; i++) at[i] += by[i];
  setPositionState(fm, at, v, (float)turn[0], (float)turn[1], (float)turn[2]);
  return 0;
}

int heloState(unsigned id, double out[7]) {
  const char *why; char *body, *fm = physics(id, &why, &body); int z;
  if (!fm || !triple(body + placeAt, 0, out) || !triple(body + paceAt, 0, out + 3) || !rd(fm + freezeAt, &z, 4)) return 0;
  out[6] = z;
  return 1;
}

// mov rax,[rcx+body]; movups xmm0,[rax+A]; movsd xmm1,[rax+A+16]
static int vectorAt(const unsigned char *f, int body) {
  static const unsigned char start[] = { 0x48, 0x8b, 0x41 }, next[] = { 0x0f, 0x10, 0x40 }, last[] = { 0xf2, 0x0f, 0x10, 0x48 };
  unsigned char c[13];
  if (!readAt(f, c, sizeof c) || memcmp(c, start, 3) || c[3] != body || memcmp(c + 4, next, 3) || memcmp(c + 8, last, 4) || c[12] != c[7] + 16 || c[7] > 0x60) return 0;
  return c[7];
}

int heloOpen(void) {
  HMODULE dll = GetModuleHandleA("AIFM.dll");
  unsigned char c[7];
  isOpen = 0;
  if (!dll) return 1;
#define OF(name) ((void *)GetProcAddress(dll, name))
  const void *body = OF("?getDynamicBody@AIAerodyneFM@AIFM@EagleFM@@QEBAPEBVDynamicBody@3@XZ"), *freeze = OF("?getFreeze@AIAerodyneFM@AIFM@EagleFM@@QEBA?AW4AIFreezeState@23@XZ");
  if (!body || !readAt(body, c, 5) || c[0] != 0x48 || c[1] != 0x8b || c[2] != 0x41 || c[4] != 0xc3) return 2;
  bodyAt = c[3];
  placeAt = vectorAt(OF("?getPosition@AIAerodyneFM@AIFM@EagleFM@@QEBA?AV?$Vector@$02N@Math@@XZ"), bodyAt);
  paceAt = vectorAt(OF("?getVelocity_w@AIAerodyneFM@AIFM@EagleFM@@QEBA?AV?$Vector@$02N@Math@@XZ"), bodyAt);
  if (!placeAt || !paceAt) return 3;
  if (!freeze || !readAt(freeze, c, 7) || c[0] != 0x8b || c[1] != 0x81 || c[6] != 0xc3) return 4;
  memcpy(&freezeAt, c + 2, 4);
  if (freezeAt <= 0 || freezeAt > 0x1000) return 4;
  setFreeze = OF("?setFreeze@AIAerodyneFM@AIFM@EagleFM@@QEAAXW4AIFreezeState@23@@Z");
  setPositionState = OF("?setPositionState@AIAerodyneFM@AIFM@EagleFM@@QEAAXAEBV?$Vector@$02N@Math@@0MMM@Z");
  getYaw = OF("?getYaw@AIAerodyneFM@AIFM@EagleFM@@QEBANXZ");
  getPitch = OF("?getPitch@AIAerodyneFM@AIFM@EagleFM@@QEBANXZ");
  getRoll = OF("?getRoll@AIAerodyneFM@AIFM@EagleFM@@QEBANXZ");
  isOpen = 1;
  return 0;
}
