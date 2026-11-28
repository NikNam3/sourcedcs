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
import { createHub, type Hub } from './stream/hub.ts';
import { streamRoutes } from './stream/sse-route.ts';

export type { Db } from './db/db.ts';
export type { DomainRegistry } from './domains/registry.ts';

export type AppDeps = {
  env: Record<string, string | undefined>;
  db: Db;
  registry?: DomainRegistry;
  hub?: Hub; // tests inject one to watch subscriptions
  streamHeartbeatMs?: number; // tests shorten it
};

const NO_DOMAINS: DomainRegistry = { domains: [] };
const HEARTBEAT_MS = 15_000;

export function createApp(deps: AppDeps): express.Express {
  // Reading the whole config here makes any config error a start-up error, before the app serves anything.
  const config = readConfig(deps.env);
  const app = express();
  app.disable('x-powered-by');
  app.use(healthRoutes(deps.db));
  const db = databaseErrors(deps.db);
  const registry = deps.registry ?? NO_DOMAINS;
  const hub = deps.hub ?? createHub();
  // The stream first, so /v1/stream is never taken for a domain route.
  app.use(
    '/v1',
    requireApp(config.appKeys),
    streamRoutes(db, registry, hub, { heartbeatMs: deps.streamHeartbeatMs ?? HEARTBEAT_MS }),
    domainRoutes(db, registry, hub),
  );
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
