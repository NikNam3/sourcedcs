// GET /v1/:domain/:item answers the item's current Answer (200 for OK and for NONE); POST sends a change to it
// through the change pipeline, which publishes it to the stream hub: 200 { seq, result } (result only when the domain
// gave one), or a refusal's status with { error, conflict? }. An item the registry does not hold is 404. Mounted behind
// requireApp, which names the calling app in res.locals.app. Errors (a DatabaseError among them) go to the app's error handler.

import express, { Router, type RequestHandler } from 'express';

import { readActor } from '../auth/actor.ts';
import { submitChange } from '../changes.ts';
import type { Db } from '../db/db.ts';
import { topicOf, type DomainRegistry, type ItemDef } from '../domains/registry.ts';
import { isName } from '../names.ts';
import type { Hub } from '../stream/hub.ts';

type Found = { domain: string; item: string; def: ItemDef; readBody: RequestHandler };

export function domainRoutes(db: Db, registry: DomainRegistry, hub: Hub): Router {
  const items = indexItems(registry);
  const router = Router();

  router.get('/:domain/:item', async (req, res) => {
    const found = items.get(topicOf(req.params.domain, req.params.item));
    if (found === undefined) {
      res.status(404).json({ error: 'unknown item' });
      return;
    }
    res.locals['item'] = topicOf(found.domain, found.item);
    res.status(200).json(await found.def.read(db));
  });

  // The body is read once the item is known: how large it may be is the item's.
  router.post('/:domain/:item', (req, res, next) => {
    const found = items.get(topicOf(req.params.domain, req.params.item));
    if (found === undefined) {
      res.status(404).json({ error: 'unknown item' });
      return;
    }
    res.locals['found'] = found;
    found.readBody(req, res, next);
  });
  router.post('/:domain/:item', async (req, res) => {
    const found = res.locals['found'] as Found;
    res.locals['item'] = topicOf(found.domain, found.item);
    const actor = readActor(req.get('x-sot-actor'));
    if ('error' in actor) {
      res.status(400).json({ error: 'invalid X-SOT-Actor header', detail: actor.error });
      return;
    }
    const app = res.locals['app'] as string;
    const result = await submitChange(db, {
      domain: found.domain,
      item: found.item,
      def: found.def,
      app,
      actor,
      body: req.body as unknown,
      hub,
    });
    // Every arm is its body plus the status: 200 { seq, result? }, or the error.
    const { status, ...body } = result;
    res.status(status).json(body);
  });

  return router;
}

// Keyed by topic. Own properties only, so a name such as `constructor` is never an item. A domain or item name that
// is not a NAME (names.ts) is a start-up error: it could break the cursor or share a topic with another item.
function indexItems(registry: DomainRegistry): ReadonlyMap<string, Found> {
  const items = new Map<string, Found>();
  const names = new Set<string>();
  for (const domain of registry.domains) {
    if (!isName(domain.name)) throw new Error(`domain name ${JSON.stringify(domain.name)} is not a valid name`);
    if (names.has(domain.name)) throw new Error(`domain ${domain.name} is registered twice`);
    names.add(domain.name);
    for (const [item, def] of Object.entries(domain.items)) {
      if (!isName(item)) {
        throw new Error(`item name ${JSON.stringify(item)} in domain ${domain.name} is not a valid name`);
      }
      items.set(topicOf(domain.name, item), {
        domain: domain.name,
        item,
        def,
        readBody: express.json(def.maxBodyBytes === undefined ? {} : { limit: def.maxBodyBytes }),
      });
    }
  }
  return items;
}
