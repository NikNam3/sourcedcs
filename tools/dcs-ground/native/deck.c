// A display object of DCS that is tied to a ship: DCS keeps its place in the ship's own frame and works out from it where in the world it is, so a
// place written there sails with her. Found by search in DCS 2.9.34 (docs/adr/0229) and checked for sense at each use. No code of DCS is changed.
#include "deck.h"
#include "aircraft.h"
#include "memory.h"
#include <math.h>

#define FORWARD 0x158     // three floats and one more, each: where its nose looks, its top, its right side
#define UP 0x168
#define RIGHT 0x178
#define PLACE 0x188
#define FAR_M 250.0f      // no deck is larger: then PLACE is not what it was
#define OFF 0.02f

typedef struct { float forward[4], up[4], right[4], place[4]; } Frame;
_Static_assert(UP - FORWARD == 16 && RIGHT - UP == 16 && PLACE - RIGHT == 16, "read in one piece");

static int isLevel(const float *v) { return fabsf(v[1]) < 0.2f && fabsf(v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - 1) < OFF; }

// Objects without a will of their own are of a class of Terrain.dll; an aircraft keeps something else at these places.
static char *checked(unsigned id, Frame *at) {
  char *o = registeredObject(id);
  void *table;
  HMODULE of = 0;
  if (!o || !readAt(o, &table, sizeof table) || !GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, table, &of)) return 0;
  if (!of || of != GetModuleHandleA("Terrain.dll") || !readAt(o + FORWARD, at, sizeof *at)) return 0;
  if (!isLevel(at->forward) || !isLevel(at->right) || fabsf(at->forward[0] - at->right[2]) > 0.1f || fabsf(at->forward[2] + at->right[0]) > 0.1f) return 0;
  return fabsf(at->place[0]) < FAR_M && fabsf(at->place[1]) < FAR_M && fabsf(at->place[2]) < FAR_M ? o : 0;
}

int deckPlace(unsigned id, DeckPlace *place) {
  Frame at;
  if (!checked(id, &at)) return 0;
  *place = (DeckPlace){ at.place[0], at.place[1], at.place[2], atan2(at.forward[2], at.forward[0]) * 180 / M_PI };
  return 1;
}

int deckSetPlace(unsigned id, double f, double r, double headingDeg) {
  Frame at;
  char *o = checked(id, &at);
  if (!o || !(fabs(f) < FAR_M) || !(fabs(r) < FAR_M) || !isfinite(headingDeg)) return 0;
  float c = (float)cos(headingDeg * M_PI / 180), s = (float)sin(headingDeg * M_PI / 180);
  float *forward = (float *)(o + FORWARD), *right = (float *)(o + RIGHT), *place = (float *)(o + PLACE);
  forward[0] = c; forward[2] = s;
  right[0] = -s; right[2] = c;
  place[0] = (float)f; place[2] = (float)r;
  return 1;
}
