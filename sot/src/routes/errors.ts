// The app's last handlers: every response is JSON, never Express's HTML page and never a stack.
// An unavailable database is 503 DB_UNAVAILABLE; a request Express refuses itself (bad JSON, too large) keeps its
// 4xx; anything else is logged once and answered 500. Any other database error is logged with its SQLSTATE and
// the item (res.locals.item) only: its message may quote values from the request body.

import type express from 'express';

import { none } from '../answer.ts';
import { DatabaseError } from '../db/database-error.ts';

export const notFound: express.RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'not found' });
};

export const errorHandler: express.ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof DatabaseError) {
    if (error.unavailable) {
      res.status(503).json(none('DB_UNAVAILABLE'));
      return;
    }
    const item = typeof res.locals['item'] === 'string' ? res.locals['item'] : `${req.method} ${req.path}`;
    console.error(`database error ${error.sqlstate ?? '(no SQLSTATE)'} on ${item}`);
    res.status(500).json({ error: 'internal error' });
    return;
  }
  const clientStatus = clientErrorStatus(error);
  if (clientStatus !== null) {
    res.status(clientStatus).json({ error: 'invalid request', detail: (error as Error).message });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'internal error' });
};

// body-parser's errors carry an exposable 4xx status (http-errors).
function clientErrorStatus(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const { status, expose } = error as Error & { status?: unknown; expose?: unknown };
  if (typeof status !== 'number' || status < 400 || status > 499 || expose !== true) return null;
  return status;
}
