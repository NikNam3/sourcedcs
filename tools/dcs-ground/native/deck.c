// An object of DCS on a ship: DCS keeps its place in the ship's own frame and works out from it where in the world it is, so a place written there
// sails with her. A display object and an aircraft keep the same numbers in the same order, each at a place of its own. Found by search in DCS 2.9.34
// (docs/adr/0229) and checked for sense at each use. No code of DCS is changed.
#include "deck.h"
#include "aircraft.h"
#include "memory.h"
#include <math.h>

#define DISPLAY 0x158     // where the numbers of a display object are
#define AIRCRAFT 0x2118   // and of an aircraft
#define AIM 0x202c        // an aircraft's: the place its AI drives to, on a ship in her frame
#define FAR_M 250.0f      // no deck is larger: then this is not what it was
#define OFF 0.02f

typedef struct { float forward[4], up[4], right[4], place[4]; } Frame; // three numbers and one more, each

static int isLevel(const float *v) { return fabsf(v[1]) < 0.2f && fabsf(v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - 1) < OFF; }
static int isNear(const float *v) { return fabsf(v[0]) < FAR_M && fabsf(v[1]) < FAR_M && fabsf(v[2]) < FAR_M; }

// Display objects are of a class of Terrain.dll. On land an aircraft has nothing of sense in these numbers.
static Frame *frameOf(unsigned id, Frame *at, char **aircraft) {
  char *o = registeredObject(id);
  void *table;
  HMODULE of = 0;
  *aircraft = 0;
  if (!o || !readAt(o, &table, sizeof table) || !GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, table, &of) || !of) return 0;
  int isDisplay = of == GetModuleHandleA("Terrain.dll");
  if (!isDisplay && !(o = *aircraft = movingObject(id))) return 0;
  Frame *frame = (Frame *)(o + (isDisplay ? DISPLAY : AIRCRAFT));
  if (!readAt(frame, at, sizeof *at) || !isLevel(at->forward) || !isLevel(at->right) || !isNear(at->place)) return 0;
  return fabsf(at->forward[0] - at->right[2]) < 0.1f && fabsf(at->forward[2] + at->right[0]) < 0.1f ? frame : 0;
}

int deckPlace(unsigned id, DeckPlace *place) {
  Frame at;
  char *aircraft;
  if (!frameOf(id, &at, &aircraft)) return 0;
  *place = (DeckPlace){ at.place[0], at.place[1], at.place[2], atan2(at.forward[2], at.forward[0]) * 180 / M_PI };
  return 1;
}

int deckSetPlace(unsigned id, double f, double r, double headingDeg) {
  Frame at;
  char *aircraft;
  Frame *frame = frameOf(id, &at, &aircraft);
  if (!frame || !(fabs(f) < FAR_M) || !(fabs(r) < FAR_M) || !isfinite(headingDeg)) return 0;
  float c = (float)cos(headingDeg * M_PI / 180), s = (float)sin(headingDeg * M_PI / 180), aim[3];
  frame->forward[0] = c; frame->forward[2] = s;
  frame->right[0] = -s; frame->right[2] = c;
  frame->place[0] = (float)f; frame->place[2] = (float)r;
  if (aircraft && readAt(aircraft + AIM, aim, sizeof aim) && isNear(aim)) { // its AI wants to be where it is
    ((float *)(aircraft + AIM))[0] = (float)f + c;
    ((float *)(aircraft + AIM))[2] = (float)r + s;
  }
  return 1;
}
