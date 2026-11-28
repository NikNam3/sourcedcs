// GET /healthz: OK with db up when the database answers `select 1`, else 503 DB_UNAVAILABLE.

import { Router } from 'express';

import { none, ok } from '../answer.ts';

export type HealthDb = { query(sql: string): Promise<unknown> };

export function healthRoutes(db: HealthDb): Router {
  const router = Router();
  router.get('/healthz', async (_req, res) => {
    try {
      await db.query('select 1');
    } catch {
      res.status(503).json(none('DB_UNAVAILABLE'));
      return;
    }
    res.status(200).json(ok({ db: 'up' }, new Date()));
  });
  return router;
}
