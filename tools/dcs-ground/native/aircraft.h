#pragma once
typedef struct { double x, y, z, headingRad; } Pose;               // DCS's axes: x north, y up, z east
typedef struct { float x, y, z; } Place;

int aircraftOpen(void);                                            // 0, or which part of DCS was not found
int aircraftPose(unsigned id, Pose *pose);                         // 1 when there is one
int aircraftAim(unsigned id, Place *aim);                          // the place its AI drives to
int aircraftSetAim(unsigned id, double x, double z);               // 1 when it was set
int aircraftSetPace(unsigned id, double x, double z);              // the speed its physics starts the next step from, m/s
int aircraftWanted(unsigned id, float *speed); // how fast its AI wants to be, m/s
int aircraftSetWanted(unsigned id, double speed);
int aircraftRoute(unsigned id, double *xyz, int most);             // its AI's own taxi route, x, y, z a point; how many, 0 with none
int aircraftSetRoute(unsigned id, const double *xyz, int count);   // another way for it, of just as many points; 1 when it was set
char *registeredObject(unsigned id);                               // any object of DCS, not only an aircraft; 0 when there is none
char *movingObject(unsigned id);                                   // the same as DCS's MovingObject: a unit, never a display object
int aircraftNudge(unsigned id, const double by[3]);                // one that flies is moved by so much, x, y, z in metres, half a metre at most; 1 when it was
