-- The SOT's own tables: the database's epoch, per-topic sequence counters, the event log and the audit trail.

create table sot_core.meta (key text primary key, value text not null);
insert into sot_core.meta (key, value) values ('epoch', gen_random_uuid()::text);

create table sot_core.topics (topic text primary key, seq bigint not null default 0);

create table sot_core.events (
  topic text not null,
  seq bigint not null,
  at timestamptz not null default now(),
  payload jsonb not null,
  primary key (topic, seq)
);

create table sot_core.audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  app text not null,
  actor_sub text,
  actor_name text,
  item text not null,
  change jsonb not null
);
