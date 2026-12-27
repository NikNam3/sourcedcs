#pragma once
typedef struct { double f, up, r, headingDeg; } DeckPlace;       // metres ahead, up and right of the ship's middle, degrees from her bow

int deckPlace(unsigned id, DeckPlace *place);                    // 1 when there is such an object on a ship
int deckSetPlace(unsigned id, double f, double r, double headingDeg); // 1 when it was set; its height stays
