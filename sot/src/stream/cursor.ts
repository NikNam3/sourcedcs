// The stream's cursor: the database's epoch and, per topic, the last seq the client has. It is the whole SSE event
// id, `<epoch>~<topic>=<seq>,<topic>=<seq>` with the topics sorted, so a reconnect's Last-Event-ID resumes every
// topic at once.

export type Cursor = { epoch: string; seqs: ReadonlyMap<string, number> };

const SEQ = /^(0|[1-9][0-9]*)$/;

// Null for absent or malformed input: the caller then treats every topic as unknown position (resync).
export function parseCursor(id: string | undefined): Cursor | null {
  if (id === undefined) return null;
  const parts = id.split('~');
  if (parts.length !== 2) return null;
  const [epoch = '', list = ''] = parts;
  if (epoch === '') return null;
  const seqs = new Map<string, number>();
  if (list === '') return { epoch, seqs };
  for (const pair of list.split(',')) {
    const pieces = pair.split('=');
    if (pieces.length !== 2) return null;
    const [topic = '', text = ''] = pieces;
    if (topic === '' || seqs.has(topic) || !SEQ.test(text)) return null;
    const seq = Number(text);
    if (!Number.isSafeInteger(seq)) return null;
    seqs.set(topic, seq);
  }
  return { epoch, seqs };
}

export function formatCursor(c: Cursor): string {
  const pairs = [...c.seqs]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([topic, seq]) => `${topic}=${String(seq)}`);
  return `${c.epoch}~${pairs.join(',')}`;
}
