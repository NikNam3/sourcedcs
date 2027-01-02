// helo.c against the real AIFM.dll (mapped, not started) and a made-up helicopter around it. test.sh runs it in Wine.
#include "helo.h"
#include "aircraft.h"
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static char *unit, *fm, *body, *mid, *other; static float pose[16];
char *movingObject(unsigned id) { return id == 7 ? unit : 0; }
const float *lastPosition4(void *o) { (void)o; return pose; }
static int bad; static void ok(const char *what, int is) { printf("%s %s\n", is ? "ok  " : "BAD ", what); bad += !is; }
#define D(p, o) (*(double *)((p) + (o)))
#define P(p, o) (*(void **)((p) + (o)))
static void makeFm(char **f, char **b, void *table, void *bodyTable, double x) {
  *f = calloc(1, 0x400); *b = calloc(1, 0x378); P(*f, 0) = table; P(*f, 0x18) = unit + 0x120; P(*f, 0x20) = *b; P(*b, 0) = bodyTable;
  D(*b, 0x28) = x; D(*b, 0x30) = 80.5; D(*b, 0x38) = -2000; D(*b, 0x40) = 12; }
int main(void) {
  HMODULE m = LoadLibraryExA("AIFM.dll", 0, DONT_RESOLVE_DLL_REFERENCES); ok("AIFM.dll mapped", m != 0); if (!m) return 1;
  void *table = (void *)GetProcAddress(m, "??_7AIHelicopterFM@AIFM@EagleFM@@6B@"), *plane = (void *)GetProcAddress(m, "??_7AIPlaneFM@AIFM@EagleFM@@6B@");
  ok("offsets read from its code", heloOpen() == 0);
  unit = calloc(1, 0x3000); mid = calloc(1, 0x400); pose[12] = 1000; pose[13] = 80; pose[14] = -2000;
  makeFm(&fm, &body, table, (char *)m + 0x145928, 1000.5); makeFm(&other, &(char *){0}, table, (char *)m + 0x145928, 1400);
  P(unit, 0) = plane; *(float *)(unit + 0x40) = 1000; *(float *)(unit + 0x44) = 80; *(float *)(unit + 0x48) = -2000;
  P(unit, 0x1000) = mid; P(mid, 0x30) = fm; P(unit, 0x1010) = other;
  double a[3] = { 0.3, -0.2, 0.1 }, v[3] = { 5, 0, -3 }, big[3] = { 0, 0.6, 0 }, o[7];
  ok("no nudge before the probe", heloNudge(7, a) != 0);
  const char *t = heloProbe(7); puts(t);
  ok("found through plain data", strstr(t, "physics 1000>30>0") && strstr(t, "PHYSICS .?AVAIHelicopterFM@AIFM@EagleFM@@ body .?AVDynamicBody@EagleFM@@"));
  ok("another helicopter's is not taken", strstr(t, "(another's)") != 0);
  ok("nudge", !heloNudge(7, a) && D(body, 0x28) == 1000.8 && D(body, 0x30) == 80.3 && D(body, 0x38) == -1999.9);
  ok("too far refused", heloNudge(7, big) != 0);
  ok("pace", !heloPace(7, v) && D(body, 0x40) == 5 && D(body, 0x50) == -3);
  ok("state", heloState(7, o) && o[3] == 5 && o[6] == 0);
  ok("freeze", !heloFreeze(7, 1) && *(int *)(fm + 0x158) == 1); *(int *)(fm + 0x158) = 0;
  pose[12] = 1020; ok("place elsewhere refused", heloNudge(7, a) != 0 && heloPace(7, v) != 0); pose[12] = 1000;
  P(fm, 0) = plane; ok("another class refused", heloNudge(7, a) != 0); P(fm, 0) = table;
  P(mid, 0x30) = (void *)0x12345678; ok("lost pointer refused", heloNudge(7, a) != 0); P(mid, 0x30) = fm;
  ok("unknown unit refused", heloNudge(8, a) != 0);
  P(unit, 0x1018) = 0; D(other, 0) = D(other, 0); D((char *)P(other, 0x20), 0x28) = 1001; heloProbe(7); ok("two that fit: refused", heloNudge(7, a) != 0);
  P(unit, 0x1010) = 0; P(mid, 0x30) = 0; t = heloProbe(7); ok("none: refused", strstr(t, "NOTHING CHOSEN") && heloNudge(7, a) != 0);
  int which = 0; ok("chosen by hand", strstr(t, "#0 40 f") && heloChoose(7, &which, 1) && !heloNudge(7, a) && *(float *)(unit + 0x40) > 1000.29f);
  printf("%d bad\n", bad); return bad;
}
