// GET /v1/stream?topics=t1,t2: the change stream, as Server-Sent Events. Mounted behind requireApp.
//
// The cursor comes from Last-Event-ID (or the `cursor` query, for clients that cannot set headers). Per topic:
// a missing cursor, another epoch, or a seq the kept events no longer reach gets one `resync` (the client re-reads
// the item) and the stream goes on from the topic's current seq; otherwise the kept events after the cursor are
// replayed in order. Then the topic goes live through the hub. Every message's id is the whole updated cursor.
//
// No change is lost or sent twice across the switch: the stream subscribes to the hub first and buffers, reads
// the catch-up, then hands out the buffered changes with a seq above what the catch-up covered. All database
// reads come before the headers, so a database error is still a plain JSON error answer.

import { Router, type Response } from 'express';

import type { Db } from '../db/db.ts';
import { topicOf, type DomainRegistry } from '../domains/registry.ts';
import { formatCursor, parseCursor, type Cursor } from './cursor.ts';
import type { ChangeEvent, Hub } from './hub.ts';

export type StreamOptions = { heartbeatMs: number };

// How a topic starts: a resync at the topic's current seq, or a replay of the kept events after the cursor.
type Start = { kind: 'resync'; seq: number } | { kind: 'replay'; from: number; events: ChangeEvent[] };

export function streamRoutes(db: Db, registry: DomainRegistry, hub: Hub, options: StreamOptions): Router {
  const known = new Set(registry.domains.flatMap((d) => Object.keys(d.items).map((item) => topicOf(d.name, item))));
  const router = Router();

  router.get('/stream', async (req, res) => {
    const topics = requestedTopics(req.query['topics']);
    if (topics === null) {
      res.status(400).json({ error: 'invalid topics', detail: 'topics must be a comma-separated list of topics' });
      return;
    }
    const query = req.query['cursor'];
    const cursor = parseCursor(req.get('last-event-id') ?? (typeof query === 'string' ? query : undefined));
    const live = topics.filter((topic) => known.has(topic));

    // Properties, not lets: the close handler changes them, which a let's narrowing would not see.
    const connection: { closed: boolean; heartbeat?: ReturnType<typeof setInterval> } = { closed: false };
    let buffered: ChangeEvent[] | null = [];
    let deliver: (e: ChangeEvent) => void = () => undefined;
    const unsubscribe = hub.subscribe(live, (e) => {
      if (buffered === null) deliver(e);
      else buffered.push(e);
    });
    res.on('close', () => {
      connection.closed = true;
      unsubscribe();
      clearInterval(connection.heartbeat);
    });

    let epoch: string;
    const starts = new Map<string, Start>();
    try {
      epoch = await readEpoch(db);
      for (const topic of live) starts.set(topic, await startOf(db, topic, cursor, epoch));
    } catch (error) {
      unsubscribe();
      throw error;
    }
    if (connection.closed) return;

    // writeHead, not res.set: Express would add a charset to the content type.
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    const seqs = new Map<string, number>();
    for (const [topic, start] of starts) if (start.kind === 'replay') seqs.set(topic, start.from);
    const send = (event: string, data: unknown): void => {
      write(res, formatCursor({ epoch, seqs }), event, data);
    };
    const resync = (topic: string, seq: number): void => {
      seqs.set(topic, seq);
      send('resync', { topic });
    };
    // In seq order, each change once; a gap (a change the hub never handed out) is a resync, never a silent skip.
    deliver = (e) => {
      const at = seqs.get(e.topic);
      if (at === undefined || e.seq <= at) return;
      if (e.seq !== at + 1) {
        resync(e.topic, e.seq);
        return;
      }
      seqs.set(e.topic, e.seq);
      send('change', { topic: e.topic, seq: e.seq, payload: e.payload });
    };

    for (const topic of topics) {
      const start = starts.get(topic);
      if (start === undefined) {
        send('resync', { topic }); // unknown: never subscribed, so silent from here on
      } else if (start.kind === 'resync') {
        resync(topic, start.seq);
      } else {
        for (const e of start.events) deliver(e);
      }
    }
    const pending = buffered;
    buffered = null;
    for (const e of pending.sort((a, b) => a.seq - b.seq)) deliver(e);

    connection.heartbeat = setInterval(() => {
      res.write(': hb\n\n');
    }, options.heartbeatMs);
    connection.heartbeat.unref();
  });

  return router;
}

// The topics a stream asks for, in order and without repeats; null when absent, empty or holding an empty name.
function requestedTopics(value: unknown): string[] | null {
  if (typeof value !== 'string' || value === '') return null;
  const topics = value.split(',');
  if (topics.some((topic) => topic === '')) return null;
  return [...new Set(topics)];
}

function write(res: Response, id: string, event: string, data: unknown): void {
  res.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function readEpoch(db: Db): Promise<string> {
  const { rows } = await db.query<{ value: string }>("select value from sot_core.meta where key = 'epoch'");
  const epoch = rows[0]?.value;
  if (epoch === undefined) throw new Error('sot_core.meta holds no epoch');
  return epoch;
}

async function startOf(db: Db, topic: string, cursor: Cursor | null, epoch: string): Promise<Start> {
  const { rows } = await db.query<{ current: unknown; oldest: unknown }>(
    'select coalesce((select seq from sot_core.topics where topic = $1), 0) as current, ' +
      '(select min(seq) from sot_core.events where topic = $1) as oldest',
    [topic],
  );
  const current = Number(rows[0]?.current ?? 0);
  const oldest = rows[0]?.oldest === null || rows[0]?.oldest === undefined ? null : Number(rows[0].oldest);
  const from = cursor?.epoch === epoch ? cursor.seqs.get(topic) : undefined;
  if (from === undefined || from > current) return { kind: 'resync', seq: current };
  if (from === current) return { kind: 'replay', from, events: [] };
  if (oldest === null || from < oldest - 1) return { kind: 'resync', seq: current };
  const replay = await db.query<{ seq: unknown; payload: unknown }>(
    'select seq, payload from sot_core.events where topic = $1 and seq > $2 order by seq',
    [topic, from],
  );
  const events = replay.rows.map((row) => ({ topic, seq: Number(row.seq), payload: row.payload }));
  // The retention trimmed past the cursor between the two reads.
  if (events[0]?.seq !== from + 1) return { kind: 'resync', seq: events.at(-1)?.seq ?? current };
  return { kind: 'replay', from, events };
}
