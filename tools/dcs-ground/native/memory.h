// Reading what may not be there: every place is asked of Windows first, so a DCS update that moves something gives "no" and not a crash.
#pragma once
#include <windows.h>
#include <string.h>

static inline int readAt(const void *from, void *to, size_t bytes) {
  SIZE_T got = 0;
  return from && ReadProcessMemory(GetCurrentProcess(), from, to, bytes, &got) && got == bytes;
}
static inline int isPointer(const void *p) { return (size_t)p > 0x10000 && (size_t)p < 0x7ff000000000ull && !((size_t)p & 7); }
