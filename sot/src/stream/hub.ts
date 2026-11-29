// The in-process hub: the change pipeline publishes each committed change to it, and every open stream that
// subscribed to the change's topic gets it. A subscriber that throws is logged (name and stack frames, never the
// message, error-log.ts) and does not stop the others.

import { describeError } from '../error-log.ts';

export type ChangeEvent = { topic: string; seq: number; payload: unknown };

export type Hub = {
  publish(topic: string, seq: number, payload: unknown): void;
  // Returns the unsubscribe; calling it twice is harmless.
  subscribe(topics: string[], fn: (e: ChangeEvent) => void): () => void;
};

export function createHub(): Hub {
  const byTopic = new Map<string, Set<(e: ChangeEvent) => void>>();
  return {
    publish(topic, seq, payload) {
      const subscribers = byTopic.get(topic);
      if (subscribers === undefined) return;
      const event = { topic, seq, payload };
      // A copy: a subscriber may unsubscribe while the change is being handed out.
      for (const fn of [...subscribers]) {
        try {
          fn(event);
        } catch (error) {
          console.error(`stream subscriber failed on ${topic} seq ${String(seq)}: ${describeError(error)}`);
        }
      }
    },
    subscribe(topics, fn) {
      const unique = [...new Set(topics)];
      for (const topic of unique) {
        let subscribers = byTopic.get(topic);
        if (subscribers === undefined) {
          subscribers = new Set();
          byTopic.set(topic, subscribers);
        }
        subscribers.add(fn);
      }
      return () => {
        for (const topic of unique) {
          const subscribers = byTopic.get(topic);
          subscribers?.delete(fn);
          if (subscribers?.size === 0) byTopic.delete(topic);
        }
      };
    },
  };
}
