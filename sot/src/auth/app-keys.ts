// The app-key gate: every SOT route an app calls sits behind it. It names the calling app in res.locals.app.
// Status policy, as crc-sync's service-token.js: no keys configured -> 503 (an operator problem, never
// mistaken for a bad caller), as the Answer NONE NOT_CONFIGURED so a client tells it from an outage; a missing or
// wrong key -> 401.

import { createHash, timingSafeEqual } from 'node:crypto';

import type express from 'express';

import { none } from '../answer.ts';

const BEARER = 'Bearer ';

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

export function requireApp(appKeys: ReadonlyMap<string, string>): express.RequestHandler {
  // Hashed once; the given key is hashed per request, so each comparison is constant-time and length-blind.
  const hashed = [...appKeys].map(([app, key]) => ({ app, hash: sha256(key) }));
  return (req, res, next) => {
    if (hashed.length === 0) {
      res.status(503).json(none('NOT_CONFIGURED'));
      return;
    }
    const app = matchingApp(hashed, req.headers.authorization);
    if (app === null) {
      res.status(401).json({ error: 'Invalid or missing SOT app key' });
      return;
    }
    res.locals['app'] = app;
    next();
  };
}

// Compares against every key with no early exit, so the work per request does not depend on which key matched.
// readConfig refuses two apps with the same key, so at most one matches.
function matchingApp(
  hashed: readonly { app: string; hash: Buffer }[],
  authorization: string | undefined,
): string | null {
  const given = authorization?.startsWith(BEARER) === true ? authorization.slice(BEARER.length) : '';
  const givenHash = sha256(given);
  let match: string | null = null;
  for (const { app, hash } of hashed) {
    if (timingSafeEqual(givenHash, hash)) match = app;
  }
  return given === '' ? null : match;
}
