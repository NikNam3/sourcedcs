#pragma once
typedef struct { double f, up, r, headingDeg; } DeckPlace;       // metres ahead, up and right of the ship's middle, degrees from her bow

int deckPlace(unsigned id, DeckPlace *place);                    // 1 when there is such an object on a ship
int deckSetPlace(unsigned id, double f, double up, double r, double headingDeg); // 1 when it was set. `up` 0: its height stays; else DCS puts it on what is there
int deckStatus(unsigned shipId, unsigned id);                    // what the ship's tower has written down for that aircraft; -1: it does not know it
int deckSetStatus(unsigned shipId, unsigned id, int status);     // 1 when it was told
int deckLeaveSpot(unsigned shipId, unsigned id);                 // the ship's tower keeps no spot for that aircraft any more; 0 when it still does: it stands on it
