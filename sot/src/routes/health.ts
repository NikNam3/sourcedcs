// GET /healthz: OK with db up when the database answers `select 1` within the timeout, else 503 DB_UNAVAILABLE.

import { Router } from 'express';

import { none, ok } from '../answer.ts';
import type { Db } from '../db/db.ts';

const HEALTH_TIMEOUT_MS = 3000;

export function healthRoutes(db: Pick<Db, 'query'>, timeoutMs: number = HEALTH_TIMEOUT_MS): Router {
  const router = Router();
  router.get('/healthz', async (_req, res) => {
    try {
      await withTimeout(db.query('select 1'), timeoutMs);
    } catch {
      res.status(503).json(none('DB_UNAVAILABLE'));
      return;
    }
    res.status(200).json(ok({ db: 'up' }, new Date()));
  });
  return router;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer within ${String(ms)} ms`));
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
