// An object of DCS on a ship: DCS keeps its place in the ship's own frame and works out from it where in the world it is, so a place written there
// sails with her. A display object and an aircraft keep the same numbers in the same order, each at a place of its own. Found by search in DCS 2.9.34
// (docs/adr/0229) and checked for sense at each use. No code of DCS is changed.
#include "deck.h"
#include "aircraft.h"
#include "memory.h"
#include "tower.h"
#include <math.h>
#include <string.h>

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

int deckSetPlace(unsigned id, double f, double up, double r, double headingDeg) {
  Frame at;
  char *aircraft;
  Frame *frame = frameOf(id, &at, &aircraft);
  if (!frame || !(fabs(f) < FAR_M) || !(fabs(r) < FAR_M) || !(fabs(up) < FAR_M) || !isfinite(headingDeg)) return 0;
  float c = (float)cos(headingDeg * M_PI / 180), s = (float)sin(headingDeg * M_PI / 180), aim[3];
  frame->forward[0] = c; frame->forward[2] = s;
  frame->right[0] = -s; frame->right[2] = c;
  frame->place[0] = (float)f; frame->place[2] = (float)r;
  if (up > 0) frame->place[1] = (float)up; // near the flight deck or the hangar's floor: DCS keeps it on the one it is near
  if (aircraft && readAt(aircraft + AIM, aim, sizeof aim) && isNear(aim)) { // its AI wants to be where it is
    ((float *)(aircraft + AIM))[0] = (float)f + c;
    ((float *)(aircraft + AIM))[2] = (float)r + s;
  }
  return 1;
}

// A ship's tower keeps the spot an aircraft began the mission on for it until DCS itself taxies it away, also when we have moved it: nobody else appears
// there. DCS's own functions, by name, and only on an object that is what they want.
#define PRE "@woATC@@"
static struct { void *shipTable; char *(*towerOf)(void *ship); int (*spotOf)(void *tower, unsigned id, char); char (*free)(void *tower, unsigned id); void (*setStatus)(void *tower, unsigned id, int); } dcs;
#define WAITING 3 // for a departure: nobody of the AI may land on her while one waits
#define AWAY 15 // the tower's status of one that has taken off: with another it takes a spot for it again by itself

/** Transport.dll's own class, built on Flight.dll's woATC: known by its type name. */
static int isShipTower(char *tower) {
  char *dll = (char *)GetModuleHandleA("Transport.dll"), *table, *type, name[22];
  unsigned h[4];
  if (!tower || ((size_t)tower & 7) || !readAt(tower, &table, sizeof table) || !readAt(table - 8, &type, sizeof type) || type < dll || type > dll + 0x1000000 || !readAt(type, h, sizeof h)) return 0;
  return h[0] == 1 && h[1] == 0 && h[3] < 0x1000000 && readAt(dll + h[3] + 16, name, sizeof name) && !memcmp(name, ".?AVwAirServiceATC@@", 21);
}

static char *shipTower(unsigned shipId) {
  HMODULE transport = GetModuleHandleA("Transport.dll"), flight = GetModuleHandleA("Flight.dll");
  void *table;
  if (!transport || !flight) return 0;
  dcs.shipTable = (void *)GetProcAddress(transport, "??_7woShip@@6BviObject@@@");
  dcs.towerOf = (void *)GetProcAddress(transport, "?getATC@woShip@@UEBAPEAVwoATC@@XZ");
  dcs.spotOf = (void *)GetProcAddress(flight, "?getTerminalByClient" PRE "QEAAHI_N@Z");
  dcs.free = (void *)GetProcAddress(flight, "?freeUnusedTerminalAcquirement" PRE "AEAA_NI@Z");
  dcs.setStatus = (void *)GetProcAddress(flight, "?procSetClientStatus" PRE "QEAAXIW4ClientStatus@@@Z");
  if (!dcs.shipTable || !dcs.towerOf || !dcs.spotOf || !dcs.free || !dcs.setStatus) return 0;
  char *ship = registeredObject(shipId);
  if (!ship || !readAt(ship, &table, sizeof table) || table != dcs.shipTable) return 0;
  char *tower = dcs.towerOf(ship);
  return isShipTower(tower) ? tower : 0;
}

int deckStatus(unsigned shipId, unsigned id) { return towerStatusAt(shipTower(shipId), id); }

int deckSetStatus(unsigned shipId, unsigned id, int status) {
  char *tower = shipTower(shipId);
  if (!tower || towerStatusAt(tower, id) < 0) return 0;
  dcs.setStatus(tower, id, status);
  return 1;
}

int deckSetApproach(unsigned shipId, unsigned id, int minute, double angels, double nm) { return towerSetApproach(shipTower(shipId), id, minute, angels, nm); }

int deckSetCatapult(unsigned shipId, unsigned id, int no) {
  char *tower = shipTower(shipId);
  void (*set)(void *, unsigned, int) = tower ? (void *)GetProcAddress(GetModuleHandleA("Flight.dll"), "?setRunwayNumberToClient" PRE "QEAAXIH@Z") : 0;
  if (!set || no < 1 || no > 4 || towerCatapultAt(tower, id) < 0) return 0;
  set(tower, id, no - 1);
  return towerCatapultAt(tower, id) == no - 1;
}

int deckCase(unsigned shipId) {
  char *tower = shipTower(shipId);
  int (*of)(void *) = tower ? (void *)GetProcAddress(GetModuleHandleA("Flight.dll"), "?getRecoveryCASE" PRE "QEAA?AW4RecoveryCASE@@XZ") : 0;
  int v = of ? of(tower) : -1;
  return v >= 0 && v <= 2 ? v + 1 : 0;
}

int deckLeaveSpot(unsigned shipId, unsigned id) {
  char *tower = shipTower(shipId);
  if (!tower) return 0;
  if (dcs.spotOf(tower, id, 0) < 0) {
    if (towerStatusAt(tower, id) == WAITING) dcs.setStatus(tower, id, AWAY); // it never had one, or lost it by itself
    return 1;
  }
  dcs.setStatus(tower, id, AWAY);
  return dcs.free(tower, id) != 0;
}
