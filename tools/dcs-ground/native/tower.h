#pragma once
int towerStatus(unsigned id);              // what the airfield's tower has written down for the aircraft; -1: no tower knows it
int towerSetStatus(unsigned id, int status); // 1 when it was told
int towerStatusAt(char *tower, unsigned id); // the same at this tower, which the caller knows to be one
int towerCatapultAt(char *tower, unsigned id); // which of a ship's catapults it is to launch from, counted from 0; -1: not known there
int towerMayLand(unsigned id);             // whether the tower that knows it would clear a landing now; -1 as above
int towerSetApproach(char *tower, unsigned id, int minute, double angels, double nm); // 1 when a ship's tower lets that aircraft leave its marshal then and there
