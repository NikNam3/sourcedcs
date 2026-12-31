'use strict';

// Somebody leaves what he does to pass the time: the others go on, and one who would talk to nobody has finished too. Pure.
//   left(crew, id, now)   the crew without him in it; he is free

const { KINDS } = require('./kinds.js');

function left(crew, id, now) {
  const { job } = crew.people[id];
  if (job === null) return crew;
  const its = crew.jobs[job], posts = Object.fromEntries(Object.entries(its.posts).filter(([, x]) => x !== id)), isOver = Object.keys(posts).length < (KINDS[its.kind].least ?? 1), free = (m) => ({ ...m, job: null, post: null, idleSince: now });
  const { [job]: _, ...rest } = crew.jobs, gone = isOver ? Object.values(its.posts) : [id];
  return { ...crew, jobs: isOver ? rest : { ...crew.jobs, [job]: { ...its, posts } }, people: { ...crew.people, ...Object.fromEntries(gone.map(x => [x, free(crew.people[x])])) } };
}

module.exports = { left };
