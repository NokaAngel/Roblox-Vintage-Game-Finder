create table if not exists place_cache (
  place_id text primary key,
  name text,
  archived_name text,
  current_name text,
  creator_name text,
  status text,
  visits integer,
  created_year integer,
  checked_at timestamptz not null default now(),
  payload jsonb not null
);

create index if not exists place_cache_visits_idx on place_cache (visits desc);
create index if not exists place_cache_creator_idx on place_cache (creator_name);
create index if not exists place_cache_checked_idx on place_cache (checked_at);
