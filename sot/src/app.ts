// createApp: the SOT's composition root. Everything it needs is injected; config comes from `env`.

import express from 'express';

import { healthRoutes, type HealthDb } from './routes/health.ts';

// Placeholders until Task 2 (the database layer) and Task 4 (the domain registry) define them.
export type Db = HealthDb;
export type DomainRegistry = unknown;

export type AppDeps = { env: Record<string, string | undefined>; db: Db; registry?: DomainRegistry };

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(healthRoutes(deps.db));
  return app;
}
