begin;
create schema if not exists dtd_private;
revoke all on schema dtd_private from public, anon, authenticated;

create table if not exists dtd_private.runs (
  id uuid primary key default gen_random_uuid(),
  player uuid not null,
  started_at timestamptz not null default now(),
  points integer check (points >= 0),
  nickname text,
  finished_at timestamptz
);
create index if not exists dtd_runs_player on dtd_private.runs(player, started_at desc);
create index if not exists dtd_runs_finished on dtd_private.runs(finished_at);
alter table dtd_private.runs enable row level security;

create or replace function public.dtd_start() returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from dtd_private.runs where points is null and started_at < now() - interval '2 days';
  insert into dtd_private.runs(player) values (auth.uid()) returning id into new_id;
  return new_id;
end $$;

create or replace function public.dtd_finish(run_id uuid, score integer, nick text) returns void
language plpgsql security definer set search_path = '' as $$
declare r dtd_private.runs;
begin
  select * into r from dtd_private.runs
    where id = run_id and player = auth.uid() for update;
  if not found then raise exception 'Unknown game'; end if;
  if r.points is not null then
    if r.points = score then return; end if;
    raise exception 'Game already recorded';
  end if;
  if score is null or score < 0 or nick is null or char_length(trim(nick)) not between 1 and 20
     or nick ~ '[[:cntrl:]]' then raise exception 'Invalid result'; end if;
  update dtd_private.runs set points = score, nickname = trim(nick), finished_at = now()
    where id = run_id;
end $$;

create or replace function public.dtd_board(period text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with best as (
    select distinct on (player) player, nickname, points, finished_at
    from dtd_private.runs where points is not null and
      (period = 'all' or (period = 'today' and finished_at >=
        (date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv')))
    order by player, points desc, finished_at, id
  ), ranked as (
    select nickname, points, player = auth.uid() as mine,
      row_number() over(order by points desc, finished_at, player) as place from best
  )
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(to_jsonb(r) order by place) from ranked r where place <= 10),'[]'::jsonb),
    'me', (select to_jsonb(r) from ranked r where mine),
    'cutoff', (select points from ranked where place = 10))
$$;

revoke all on function public.dtd_start(), public.dtd_finish(uuid,integer,text), public.dtd_board(text) from public, anon, authenticated;
grant execute on function public.dtd_start(), public.dtd_finish(uuid,integer,text) to authenticated;
grant execute on function public.dtd_board(text) to anon, authenticated;
commit;
