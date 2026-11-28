// createApp: the SOT's composition root. Everything it needs is injected; config is read here, from `env`.

import express from 'express';

import { requireApp } from './auth/app-keys.ts';
import { readConfig } from './config.ts';
import { databaseErrors } from './db/database-error.ts';
import type { Db } from './db/db.ts';
import type { DomainRegistry } from './domains/registry.ts';
import { domainRoutes } from './routes/domains.ts';
import { errorHandler, notFound } from './routes/errors.ts';
import { healthRoutes } from './routes/health.ts';

export type { Db } from './db/db.ts';
export type { DomainRegistry } from './domains/registry.ts';

export type AppDeps = { env: Record<string, string | undefined>; db: Db; registry?: DomainRegistry };

const NO_DOMAINS: DomainRegistry = { domains: [] };

export function createApp(deps: AppDeps): express.Express {
  // Reading the whole config here makes any config error a start-up error, before the app serves anything.
  const config = readConfig(deps.env);
  const app = express();
  app.disable('x-powered-by');
  app.use(healthRoutes(deps.db));
  app.use('/v1', requireApp(config.appKeys), domainRoutes(databaseErrors(deps.db), deps.registry ?? NO_DOMAINS));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
