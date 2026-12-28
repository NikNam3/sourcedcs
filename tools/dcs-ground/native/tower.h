#pragma once
int towerStatus(unsigned id);              // what the airfield's tower has written down for the aircraft; -1: no tower knows it
int towerSetStatus(unsigned id, int status); // 1 when it was told
int towerStatusAt(char *tower, unsigned id); // the same at this tower, which the caller knows to be one
int towerMayLand(unsigned id);             // whether the tower that knows it would clear a landing now; -1 as above
