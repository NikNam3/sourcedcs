#pragma once
typedef struct { double f, up, r, headingDeg; } DeckPlace;       // metres ahead, up and right of the ship's middle, degrees from her bow

int deckPlace(unsigned id, DeckPlace *place);                    // 1 when there is such an object on a ship
int deckSetPlace(unsigned id, double f, double up, double r, double headingDeg); // 1 when it was set. `up` 0: its height stays; else DCS puts it on what is there
int deckStatus(unsigned shipId, unsigned id);                    // what the ship's tower has written down for that aircraft; -1: it does not know it
int deckSetStatus(unsigned shipId, unsigned id, int status);     // 1 when it was told
int deckLeaveSpot(unsigned shipId, unsigned id);                 // the ship's tower keeps no spot for that aircraft any more; 0 when it still does: it stands on it
int deckSetApproach(unsigned shipId, unsigned id, int minute, double angels, double nm); // where and when it begins its approach to her; 0: she has none for it (yet)
int deckSetCatapult(unsigned shipId, unsigned id, int no);       // one that may taxi goes to that catapult, from 1; to be told at once, before DCS has worked out its way. 1 when it is so
int deckCase(unsigned shipId);                                   // the recovery Case her tower goes by: 1, 2 or 3; 0: not known
