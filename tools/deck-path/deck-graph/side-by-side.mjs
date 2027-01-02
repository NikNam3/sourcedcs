// workers(n)   runs searches of search.mjs side by side on n cores: { tryAll(list of options), close() }
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
if (!isMainThread && workerData?.net) { const { search } = await import('./search.mjs'); parentPort.on('message', ({ i, o }) => parentPort.postMessage({ i, r: search(workerData.net, { ...workerData.always, ...o }) })); }
export function workers(n, net, always) {
  const its = Array.from({ length: n }, () => new Worker(new URL(import.meta.url), { workerData: { net, always }, resourceLimits: { maxOldGenerationSizeMb: 3000 } }));
  return { tryAll: (list) => new Promise((done, fail) => { const out = []; let next = 0, ready = 0; if (!list.length) done(out); const give = (w) => { if (next < list.length) { w.postMessage({ i: next, o: list[next] }); next += 1; } }; for (const w of its) { w.removeAllListeners('message'); w.removeAllListeners('error'); w.on('error', fail); w.on('message', ({ i, r }) => { out[i] = r; ready += 1; if (ready === list.length) done(out); else give(w); }); give(w); } }), close: () => Promise.all(its.map(w => w.terminate())) };
}
