// createApp: the SOT's composition root. Everything it needs is injected; config is read here, from `env`.

import express from 'express';

import { readConfig } from './config.ts';
import type { Db } from './db/db.ts';
import { healthRoutes } from './routes/health.ts';

export type { Db } from './db/db.ts';
// Placeholder until Task 4 (the domain registry) defines it.
export type DomainRegistry = unknown;

export type AppDeps = { env: Record<string, string | undefined>; db: Db; registry?: DomainRegistry };

export function createApp(deps: AppDeps): express.Express {
  // Reading the whole config here makes any config error a start-up error, before the app serves anything.
  readConfig(deps.env);
  const app = express();
  app.disable('x-powered-by');
  app.use(healthRoutes(deps.db));
  return app;
}
