// The SOT client's types. Answer matches sot/src/answer.ts.

export type Answer<T = unknown> = { state: 'OK'; value: T; asOf: string } | { state: 'NONE'; reason: string };

// What `get` returns: the SOT's answer, or the last OK answer marked old while the SOT cannot be reached.
export type Known<T = unknown> = Answer<T> & { old?: true };

// Recorded in the SOT's audit row; never an authorisation.
export type Actor = { sub: string | null; name: string | null };

// result: what the domain hands back to the sender (a new record's id), only when it gives one. A refusal (403, 404,
// 409) is ok false with the SOT's error. detail: the field message of a 400, when the SOT gave one.
// conflict: the record in the way (a booking), when the SOT named one.
export type SendResult =
  | { ok: true; seq: number; result?: unknown }
  | { ok: false; status: number; error: string; detail?: string; conflict?: Record<string, unknown> };

export type Change = { topic: string; seq: number; payload: unknown };

export type StreamState = 'live' | 'reconnecting' | 'refused';

// Where a stream error happened: the handler that threw, the event and its topic/seq (never payload values), or
// `during: 'subscribe'` for a failure of the stream loop itself.
export type StreamErrorContext = {
  handler?: 'onChange' | 'onResync' | 'onState' | 'onError';
  event?: string;
  topic?: string;
  seq?: number;
  state?: StreamState;
  during?: 'subscribe';
};

export type StreamHandlers = {
  onChange?: (change: Change) => void;
  onResync?: (topic: string) => void; // the cue to call `get` again
  onState?: (state: StreamState, status?: number) => void; // status only with 'refused' (400, 401, 403, 503)
  onError?: (error: unknown, context: StreamErrorContext) => void; // default: console.error, no payload values
};

export type Subscription = { close(): void };

export type SotClientOptions = {
  baseUrl: string;
  appKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number; // per get and send, default 3000
  staleAfterMs?: number; // a stream silent this long (no event, no heartbeat) reconnects, default 45000
};

export type SotClient = {
  get<T = unknown>(domain: string, item: string): Promise<Known<T>>;
  send(domain: string, item: string, body: unknown, actor?: Actor): Promise<SendResult>;
  // Throws a TypeError for an empty list or a topic that is not `<domain>.<item>` with both parts names.
  subscribe(topics: readonly string[], handlers?: StreamHandlers): Subscription;
};

export function createSotClient(options: SotClientOptions): SotClient;
