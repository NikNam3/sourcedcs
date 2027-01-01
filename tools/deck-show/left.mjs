import { readFileSync } from 'node:fs';
const last = new Map(readFileSync('results.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.id, r]));
for (const f of ['ship', 'jets', 'machines', 'people', 'words']) for (const x of (await import(`./features/${f}.mjs`)).default) {
  const r = last.get(x.id); if (r?.verdict !== 'y') console.log(x.id, r?.verdict ?? '-', x.status, '|', x.title, '|', (r?.note ?? '').slice(0, 90));
}
process.exit(0);
