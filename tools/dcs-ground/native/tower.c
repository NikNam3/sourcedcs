// DCS's own airfield towers (woATC in Flight.dll), through the functions it offers by name. The one thing changed is the status a tower has
// written down for an aircraft, with DCS's own function for it. No function is called on anything that is not a tower by its table.
#include "tower.h"
#include "memory.h"

#define STATUS 0x20        // in what the tower keeps of an aircraft
#define CATAPULT 0x14      // there too
#define FIELD_BYTES 0x3000 // where in an airfield its tower is looked for
#define MOST_FIELDS 400
#define MOST_CLIENTS 500
#define DAY_MIN 1440

// the map a tower keeps its aircraft in: Visual C++'s std::map
typedef struct Node { struct Node *left, *parent, *right; char color, isEnd, pad[6]; unsigned id; int gap; char data[8]; } Node;
typedef struct { Node *head; size_t count; } Clients;

static HMODULE flight;
#define FUNCTION(name) ((void *)GetProcAddress(flight, name))

static int isTower(char *p) {
  static const char *tables[] = { "??_7woATC@@6BwSharedSurfaceAIHumanCommunicator@@@", "??_7woATC@@6B?$FakeUnknown@VIdentifiable@Common@@@Common@@@" };
  void *table;
  if (!readAt(p, &table, 8)) return 0;
  for (int i = 0; i < 2; i++) { void *known = FUNCTION(tables[i]); if (known && known == table) return 1; }
  return 0;
}

static char *towerOfField(char *field) {
  char *p;
  for (int o = 0; field && o < FIELD_BYTES; o += 8) {
    if (!readAt(field + o, &p, 8)) return 0;
    if (isPointer(p) && isTower(p)) return p;
  }
  return 0;
}

static Node *next(Node *n) {
  if (!n->right->isEnd) { for (n = n->right; !n->left->isEnd; n = n->left); return n; }
  Node *p;
  while (!(p = n->parent)->isEnd && n == p->right) n = p;
  return p;
}

static Node *inMap(const Clients *map, unsigned id) {
  Clients all;
  if (!readAt(map, &all, sizeof all) || !all.count || all.count > MOST_CLIENTS) return 0;
  for (Node *c = all.head->left; c != all.head; c = next(c)) if (c->id == id) return c;
  return 0;
}

static Node *entryAt(char *tower, unsigned id) {
  flight = GetModuleHandleA("Flight.dll");
  Clients *(*clientsOf)(void *) = flight ? FUNCTION("?getClients@woATC@@QEBAAEBV?$map@IUClientData@@U?$less@I@std@@V?$allocator@U?$pair@$$CBIUClientData@@@std@@@ed@@@std@@XZ") : 0;
  return tower && clientsOf ? inMap(clientsOf(tower), id) : 0;
}

// the aircraft's entry at the airfield's tower that knows it, and that tower
static Node *entryOf(unsigned id, char **tower) {
  flight = GetModuleHandleA("Flight.dll");
  if (!flight) return 0;
  unsigned (*count)(void) = FUNCTION("?getAirdromeCount@wAirdrome@@SAIXZ");
  char *(*fieldAt)(unsigned) = FUNCTION("?getAirdrome@wAirdrome@@SAPEAV1@I@Z");
  unsigned n = count && fieldAt ? count() : 0;
  for (unsigned i = 0; i < n && n <= MOST_FIELDS; i++) {
    *tower = towerOfField(fieldAt(i));
    Node *entry = entryAt(*tower, id);
    if (entry) return entry;
  }
  return 0;
}

static int statusOf(Node *entry) { int status; return entry && readAt(entry->data + STATUS, &status, 4) ? status : -1; }
int towerStatus(unsigned id) { char *tower; return statusOf(entryOf(id, &tower)); }
int towerStatusAt(char *tower, unsigned id) { return statusOf(entryAt(tower, id)); }
int towerCatapultAt(char *tower, unsigned id) { int no; Node *entry = entryAt(tower, id); return entry && readAt(entry->data + CATAPULT, &no, 4) ? no : -1; }

int towerSetStatus(unsigned id, int status) {
  char *tower;
  if (!entryOf(id, &tower)) return 0;
  void (*set)(void *, unsigned, int) = FUNCTION("?procSetClientStatus@woATC@@QEAAXIW4ClientStatus@@@Z");
  if (!set) return 0;
  set(tower, id, status);
  return 1;
}

int towerMayLand(unsigned id) {
  char *tower;
  if (!entryOf(id, &tower)) return -1;
  char (*may)(void *) = FUNCTION("?canStartLanding@woATC@@QEBA_NXZ");
  return may ? may(tower) != 0 : -1;
}

// What a ship's tower gives each aircraft that is to land in Case II and III, and its pilot flies: when it leaves its marshal, how high that is and how far
// astern. The minute is of the mission's local day. An entry whose numbers make no sense is not what it was, and is left alone.
typedef struct { int minute, slot; float angels, nm; } Marshal;

int towerSetApproach(char *tower, unsigned id, int minute, double angels, double nm) {
  const Clients *(*listOf)(void *) = GetModuleHandleA("Flight.dll") ? (void *)GetProcAddress(GetModuleHandleA("Flight.dll"),
    "?getMarshalClients@woATC@@QEBAPEBV?$map@HUMarshalStackClient@LSO@@U?$less@H@std@@V?$allocator@U?$pair@$$CBHUMarshalStackClient@LSO@@@std@@@ed@@@std@@XZ") : 0;
  Node *entry = tower && listOf ? inMap(listOf(tower), id) : 0;
  Marshal is, *at = entry ? (Marshal *)&entry->gap : 0; // right behind its key
  if (!at || !readAt(at, &is, sizeof is) || is.minute < 0 || is.minute > 2 * DAY_MIN || is.slot < 0 || is.slot > MOST_CLIENTS) return 0;
  if (!(is.angels > 0 && is.angels < 60 && is.nm > 0 && is.nm < 200) || minute < 0 || minute >= DAY_MIN || !(angels > 0 && angels < 60) || !(nm > 0 && nm < 200)) return 0;
  at->minute = minute; at->angels = (float)angels; at->nm = (float)nm;
  return 1;
}
