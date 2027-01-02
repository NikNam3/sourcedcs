#include <assert.h>
#include <stdio.h>
#include <string.h>
static const void *bad;
static int readAt(const void *from, void *to, size_t n) { if (!from || from == bad) return 0; memcpy(to, from, n); return 1; }
static int isPointer(const void *p) { return (size_t)p > 0x10000 && !((size_t)p & 7); }
#include "keys.h"
int main(void) {
  MapNode h = { .isEnd = 1 }, a = { .id = 5 }, b = { .id = 9 }, c = { .id = 7 };
  struct { void *head; unsigned long long count; } m = { &h, 0 };
  unsigned to[8];
#define P(x) ((char *)&(x))
  h.left = h.parent = h.right = P(h);
  assert(keysAt(P(m), to, 8) == 0);
  a = (MapNode){ P(h), P(h), P(b), 1, 0, {0}, 5, 0 }; b = (MapNode){ P(c), P(a), P(h), 1, 0, {0}, 9, 0 }; c = (MapNode){ P(h), P(b), P(h), 0, 0, {0}, 7, 0 };
  h.parent = P(a); h.left = P(a); h.right = P(b); m.count = 3;
  assert(keysAt(P(m), to, 8) == 3 && to[0] == 5 && to[1] == 7 && to[2] == 9);
  m.count = 2; assert(keysAt(P(m), to, 8) == -1); m.count = 3;      // the number does not fit
  bad = &c; assert(keysAt(P(m), to, 8) == -1); bad = 0;              // a node that cannot be read
  c.left = P(a); assert(keysAt(P(m), to, 8) == -1); c.left = P(h);   // a ring
  h.isEnd = 0; assert(keysAt(P(m), to, 8) == -1);                    // no map
  puts("keys ok"); return 0;
}
