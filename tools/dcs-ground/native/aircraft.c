// An AI aircraft of DCS by its id: where it is, where its AI drives to, and its own taxi route. Everything is reached through functions DCS
// offers by name; what has no name is a place in the aircraft's own data, found by search in DCS 2.9.34 (docs/adr/0221) and checked for sense
// at each use. No code of DCS is changed.
#include "aircraft.h"
#include "memory.h"
#include <math.h>

#define AIM 0x202c       // three floats: the place the AI drives to
#define WANTED 0x1fd4    // a float: how fast its AI wants to be, m/s; what is less than that it answers with thrust
#define PLAN 0x1390      // -> +0x10 -> the taxi route
#define FAR_M 3000.0     // no AI drives to a place farther away than this: then AIM is not what it was
#define SLOTS 220
#define MODEL 0xf00      // -> its flight model, DCS's woAIPlane
#define MODEL_PLACE 0x1d0 // there three doubles, and the same as floats at MODEL_SAME: where its physics starts the next step from. The height only stays with both
#define MODEL_SAME 0x1ac
#define MOST_M 0.5

#define FIND 2           // DCS's register of objects: the function that finds one by its id has no name, only its place in the table
#define FUNCTIONS 11     // of that table from FIND on
static void ***manager;
static void **movingTable;
static const float *(*lastPosition)(void *);
static int castSlot = -1, paceSlot = -1;

static int slotOf(HMODULE dll, const char *name) {
  void *f = (void *)GetProcAddress(dll, name);
  if (f) for (int i = 0; i < SLOTS; i++) if (movingTable[i] == f) return i;
  return -1;
}

int aircraftOpen(void) {
  HMODULE world = GetModuleHandleA("WorldGeneral.dll"), objects = GetModuleHandleA("edObjects.dll");
  if (!world || !objects) return 1;
  manager = (void ***)(void *)GetProcAddress(objects, "?instance@RegisterManager@@2PEAV1@EA");
  movingTable = (void **)(void *)GetProcAddress(world, "??_7MovingObject@@6BviObject@@@");
  lastPosition = (void *)GetProcAddress(world, "?GetLastPosition@MovingObject@@QEBAAEBV?$wPosition3@M@@XZ");
  void **registerTable = (void **)(void *)GetProcAddress(objects, "??_7RegisterManager@@6B@");
  if (!manager || !*manager || !registerTable || !movingTable || !lastPosition) return 2;
  // the table of the class DCS offers has one and the same entry for every function without a body: another number of them, and FIND may be another one
  int functions = 0;
  while (functions < 100 && registerTable[FIND + functions] == registerTable[FIND]) functions++;
  if (functions != FUNCTIONS) return 4;
  castSlot = slotOf(world, "?cast_MovingObject@MovingObject@@UEAAPEAV1@XZ");
  paceSlot = slotOf(world, "?VectorVelocity@MovingObject@@UEAAAEBVVec3f@osg@@AEBV23@@Z");
  return castSlot < 0 || paceSlot < 0 ? 3 : 0;
}

#define SLOT(object, n) ((*(void ***)(object))[n])

char *registeredObject(unsigned id) {
  if (castSlot < 0) return 0; // aircraftOpen() did not find its way
  void **m = *manager;
  return ((char *(*)(void *, unsigned))SLOT(m, FIND))(m, id);
}

char *movingObject(unsigned id) {
  void *entry = registeredObject(id);
  return entry ? ((char *(*)(void *))SLOT(entry, castSlot))(entry) : 0;
}

int aircraftPose(unsigned id, Pose *pose) {
  char *o = movingObject(id);
  if (!o) return 0;
  const float *f = lastPosition(o); // forward, up, right, place: four numbers each
  *pose = (Pose){ f[12], f[13], f[14], atan2(f[2], f[0]) };
  return 1;
}

static char *checkedAim(unsigned id, Place *aim) {
  char *o = movingObject(id);
  Pose at;
  if (!o || !readAt(o + AIM, aim, sizeof *aim) || !aircraftPose(id, &at)) return 0;
  return fabs(aim->x - at.x) < FAR_M && fabs(aim->z - at.z) < FAR_M && fabs(aim->y - at.y) < FAR_M ? o : 0;
}

int aircraftAim(unsigned id, Place *aim) { return checkedAim(id, aim) != 0; }

int aircraftSetAim(unsigned id, double x, double z) {
  Place aim;
  char *o = checkedAim(id, &aim);
  if (!o || fabs(x - aim.x) > FAR_M || fabs(z - aim.z) > FAR_M) return 0;
  ((float *)(o + AIM))[0] = (float)x;
  ((float *)(o + AIM))[2] = (float)z;
  return 1;
}

int aircraftSetPace(unsigned id, double x, double z) {
  char *o = movingObject(id);
  if (!o || fabs(x) > 40 || fabs(z) > 40) return 0;
  float v[4] = { (float)x, 0, (float)z, 0 };
  ((const float *(*)(void *, const float *))SLOT(o, paceSlot))(o, v);
  return 1;
}

int aircraftWanted(unsigned id, float *speed) {
  char *o = movingObject(id);
  return o && readAt(o + WANTED, speed, sizeof *speed) && isfinite(*speed) && *speed >= 0 && *speed < 400;
}

int aircraftSetWanted(unsigned id, double speed) {
  float now;
  if (!(speed >= 0 && speed <= 40) || !aircraftWanted(id, &now)) return 0;
  *(float *)(movingObject(id) + WANTED) = (float)speed;
  return 1;
}

// The taxi route, n points long. The way is the uniform cubic B-spline over them, so it rounds corners by itself, and starts at the second
// point and ends at the last but one. Beside the points DCS keeps what it worked out from them, and takes that for driving.
enum { PLACES, NORMALS, LENGTHS, SPEEDS, CURVES, STRETCHES, LISTS };
static const struct { int at, size, less; } lists[LISTS] = {
  [PLACES] = { 0x40, 24, 0 },     // x, y, z
  [NORMALS] = { 0x58, 24, 0 },    // to the left of the way there, level
  [LENGTHS] = { 0xa8, 8, 2 },     // of the way up to the start of each curve, and of all of it
  [SPEEDS] = { 0xc0, 8, 3 },      // m/s
  [CURVES] = { 0xf0, 64, 3 },     // the curve from point i+1 to i+2 seen from point i: for x, y, z (and nothing) four floats, 1, t, t^2, t^3
  [STRETCHES] = { 0x130, 16, 2 }, // the length up to there, and how fast the curve runs
};
#define SPEED (10 / 3.6)
#define PARTS 50

// where the lists of the aircraft's taxi route are; how many points it has, 0 where it has none or they do not fit together
static int routeOf(unsigned id, char *list[LISTS]) {
  char *o = movingObject(id), *plan, *route;
  int count = 0;
  if (!o || !readAt(o + PLAN, &plan, 8) || !isPointer(plan) || !readAt(plan + 0x10, &route, 8) || !isPointer(route)) return 0;
  for (int k = 0; k < LISTS; k++) {
    char *ends[2];
    if (!readAt(route + lists[k].at, ends, sizeof ends) || !isPointer(ends[0]) || ends[1] <= ends[0] || (ends[1] - ends[0]) % lists[k].size) return 0;
    int n = (int)((ends[1] - ends[0]) / lists[k].size) + lists[k].less;
    if (k == PLACES) count = n;
    if (n != count || count < 5) return 0;
    list[k] = ends[0];
  }
  return count;
}

int aircraftRoute(unsigned id, double *xyz, int most) {
  char *list[LISTS];
  int n = routeOf(id, list);
  if (!n || n > most || !readAt(list[PLACES], xyz, (size_t)n * 24)) return 0;
  for (int i = 0; i < 3 * n; i++) if (!isfinite(xyz[i]) || fabs(xyz[i]) > 1e7) return 0;
  return n;
}

// the four numbers of one axis of the curve over a, b, c, d; the first is seen from a
static void curveOf(double a, double b, double c, double d, double k[4]) {
  k[0] = (a + 4 * b + c) / 6 - a;
  k[1] = (c - a) / 2;
  k[2] = (a - 2 * b + c) / 2;
  k[3] = (3 * b - a - 3 * c + d) / 6;
}

static double speedAt(double k[3][4], double t) {
  double sum = 0;
  for (int j = 0; j < 3; j++) { double v = k[j][1] + t * (2 * k[j][2] + 3 * k[j][3] * t); sum += v * v; }
  return sqrt(sum);
}

static void setNormal(double *normal, double dx, double dz) {
  double len = sqrt(dx * dx + dz * dz);
  if (len > 1e-6) { normal[0] = -dz / len; normal[1] = 0; normal[2] = dx / len; }
}

int aircraftSetRoute(unsigned id, const double *xyz, int count) {
  char *list[LISTS];
  if (count < 5 || routeOf(id, list) != count) return 0;
  for (int i = 0; i < 3 * count; i++) if (!isfinite(xyz[i]) || fabs(xyz[i]) > 1e7) return 0;
  double *normals = (double *)list[NORMALS], *lengths = (double *)list[LENGTHS], *speeds = (double *)list[SPEEDS], *stretches = (double *)list[STRETCHES];
  float *curves = (float *)list[CURVES];
  double total = 0;
  memcpy(list[PLACES], xyz, (size_t)count * 24);
  for (int i = 0; i < count - 3; i++) {
    const double *p = xyz + 3 * i;
    double k[3][4];
    for (int j = 0; j < 3; j++) curveOf(p[j], p[3 + j], p[6 + j], p[9 + j], k[j]);
    for (int j = 0; j < 16; j++) curves[16 * i + j] = j < 12 ? (float)k[j / 4][j % 4] : 0;
    lengths[i] = stretches[2 * i] = total;
    stretches[2 * i + 1] = speedAt(k, 0);
    speeds[i] = SPEED;
    setNormal(normals + 3 * (i + 1), k[0][1], k[2][1]);
    if (i == 0) setNormal(normals, k[0][1], k[2][1]);
    if (i == count - 4) {
      stretches[2 * i + 3] = speedAt(k, 1);
      for (int j = i + 2; j < count; j++) setNormal(normals + 3 * j, k[0][1] + 2 * k[0][2] + 3 * k[0][3], k[2][1] + 2 * k[2][2] + 3 * k[2][3]);
    }
    for (int s = 0; s < PARTS; s++) total += speedAt(k, (s + 0.5) / PARTS) / PARTS;
  }
  lengths[count - 3] = stretches[2 * (count - 3)] = total;
  return 1;
}

// An AI aircraft's flight model works out its speed by itself and takes none from outside, but the place it starts from is kept as it is written: moved a
// little each frame it flies on, and its attitude, engines and autopilot stay DCS's (found in DCS 2.9.34, 2026-12-29, docs/adr/0225).
static char *modelOf(char *o) {
  char *model, *table, *type, name[17];
  unsigned h[4];
  HMODULE of = 0;
  if (!o || !readAt(o + MODEL, &model, sizeof model) || !isPointer(model) || !readAt(model, &table, sizeof table) || !readAt(table - 8, &type, sizeof type) || !readAt(type, h, sizeof h)) return 0;
  if (h[0] != 1 || !GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, table, &of)) return 0;
  return readAt((char *)of + h[3] + 16, name, sizeof name) && !memcmp(name, ".?AVwoAIPlane@@", 16) ? model : 0;
}

int aircraftNudge(unsigned id, const double by[3]) {
  char *o = movingObject(id);
  char *model = modelOf(o);
  double at[3];
  float same[3];
  if (!model || !readAt(model + MODEL_PLACE, at, sizeof at) || !readAt(model + MODEL_SAME, same, sizeof same)) return 0;
  const float *seen = lastPosition(o) + 12;
  for (int i = 0; i < 3; i++) if (!(fabs(by[i]) <= MOST_M) || !(fabs(at[i] - seen[i]) < 10) || !(fabs(same[i] - seen[i]) < 10)) return 0; // not its place: DCS is not as it was
  for (int i = 0; i < 3; i++) {
    ((double *)(model + MODEL_PLACE))[i] = at[i] + by[i];
    ((float *)(model + MODEL_SAME))[i] = same[i] + (float)by[i];
  }
  return 1;
}
